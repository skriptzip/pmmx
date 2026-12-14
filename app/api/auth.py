from __future__ import annotations

import asyncio
import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_db,
    has_full_access,
    is_admin,
    require_admin,
    server_access,
    server_owners,
)
from app.auth.jwt import create_access_token
from app.auth.plex_oauth import (
    create_pin,
    get_user_info,
    home_users,
    list_servers,
    poll_pin,
    switch_home_user,
)
from app.config import get_settings
from app.db.models import User

router = APIRouter()
logger = logging.getLogger(__name__)


class ServerSelect(BaseModel):
    server_name: str
    server_client_id: str


class ProfileSelect(BaseModel):
    id: int
    pin: str = Field("", max_length=8)


@router.post("/plex/pin")
async def start_plex_login():
    pin_id, code, client_id, auth_url = await asyncio.to_thread(create_pin)
    return {"pin_id": pin_id, "code": code, "client_id": client_id, "auth_url": auth_url}


@router.get("/plex/poll/{pin_id}")
async def poll_plex_login(
    pin_id: int,
    code: str = Query(..., min_length=1, max_length=64),
    client_id: str = Query(..., min_length=1, max_length=64),
    db: AsyncSession = Depends(get_db),
):
    token = await asyncio.to_thread(poll_pin, pin_id, code, client_id)
    if token is False:
        return {"status": "expired"}
    if not token:
        return {"status": "pending"}

    user_info = await asyncio.to_thread(get_user_info, token)
    settings = get_settings()
    servers = await asyncio.to_thread(list_servers, token)
    access = {s["client_identifier"]: bool(s["owned"]) for s in servers}

    # Upsert user
    result = await db.execute(select(User).where(User.plex_uuid == user_info["plex_uuid"]))
    user = result.scalar_one_or_none()
    if user:
        user.plex_token = token
        user.username = user_info["username"]
        user.email = user_info["email"]
        user.thumb = user_info["thumb"]
    else:
        user = User(
            plex_uuid=user_info["plex_uuid"],
            username=user_info["username"],
            email=user_info["email"],
            thumb=user_info["thumb"],
            plex_token=token,
        )
        db.add(user)
    user.home_profile = False
    user.server_access = json.dumps(access)

    # access to the server of a pmmx user is enough to sign in and request titles
    owners = await server_owners(db)
    if not has_full_access(user):
        servers = [s for s in servers if s["client_identifier"] in owners]
        if not servers:
            raise HTTPException(status_code=403, detail="Dieser Plex-Nutzer ist nicht freigeschaltet")
    await db.commit()
    await db.refresh(user)

    jwt = create_access_token(user.id, settings.secret_key)
    return {"status": "authorized", "jwt": jwt, "servers": servers}


@router.get("/home/users")
async def list_home_users(user: User = Depends(require_admin)):
    return await asyncio.to_thread(home_users, user.plex_token)


@router.post("/home/switch")
async def select_home_user(
    body: ProfileSelect,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        token, title = await asyncio.to_thread(switch_home_user, admin.plex_token, body.id, body.pin)
        info = await asyncio.to_thread(get_user_info, token)
    except Exception:
        logger.warning("Plex Home switch failed", exc_info=True)
        raise HTTPException(status_code=403, detail="Profile switch failed, check the PIN")

    # the owner confirming their own PIN: their row must not be turned into a profile
    if info["plex_uuid"] == admin.plex_uuid:
        return {"jwt": create_access_token(admin.id, get_settings().secret_key)}

    result = await db.execute(select(User).where(User.plex_uuid == info["plex_uuid"]))
    user = result.scalar_one_or_none()
    if not user:
        user = User(
            plex_uuid=info["plex_uuid"],
            username=title,
            thumb=info["thumb"],
            home_profile=True,
        )
        db.add(user)
    user.plex_token = token
    # a profile requests from the server of the account that handed over the device
    user.server_name = admin.server_name
    user.server_client_id = admin.server_client_id
    user.server_access = json.dumps({admin.server_client_id: False})
    await db.commit()
    await db.refresh(user)
    return {"jwt": create_access_token(user.id, get_settings().secret_key)}


@router.patch("/plex/server")
async def select_server(
    body: ServerSelect,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user.server_name = body.server_name
    user.server_client_id = body.server_client_id
    await db.commit()
    return {"message": "Server selected"}


@router.get("/me")
async def get_me(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "thumb": user.thumb,
        "server_name": user.server_name,
        "is_admin": is_admin(user),
        "full_access": has_full_access(user),
        "requests_enabled": user.server_client_id in server_access(user)
        and user.server_client_id in await server_owners(db),
    }
