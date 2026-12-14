from __future__ import annotations

import json
from typing import AsyncGenerator

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.jwt import decode_access_token, decode_home_owner
from app.config import get_settings
from app.db.database import get_db as _get_db
from app.db.models import User

_bearer = HTTPBearer()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async for session in _get_db():
        yield session


async def get_current_user(
    creds: HTTPAuthorizationCredentials = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    settings = get_settings()
    user_id = decode_access_token(creds.credentials, settings.secret_key)
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


def has_full_access(user: User) -> bool:
    """Everyone without ALLOWED_USERS, else only those listed. All others may only request."""
    # a Plex Home title is free text and must never match an account name
    if user.home_profile:
        return False
    allowed = {u.lower() for u in get_settings().auth.allowed_users}
    return not allowed or bool({user.username.lower(), (user.email or "").lower()} & allowed)


def server_access(user: User) -> dict[str, bool]:
    return json.loads(user.server_access or "{}")


def is_admin(user: User) -> bool:
    """The owner of the selected server decides about its requests."""
    return server_access(user).get(user.server_client_id) is True


async def server_owners(db: AsyncSession) -> dict[str, User]:
    """server_client_id -> pmmx account that owns it."""
    users = await db.scalars(select(User))
    return {u.server_client_id: u for u in users if is_admin(u) and has_full_access(u)}


async def require_full_access(user: User = Depends(get_current_user)) -> User:
    if not has_full_access(user):
        raise HTTPException(status_code=403, detail="Only requests are allowed for this account")
    return user


async def get_home_context(
    creds: HTTPAuthorizationCredentials = Depends(_bearer),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> tuple[User | None, bool]:
    """(owner whose Plex Home may be switched, whether this session is a switched profile)."""
    owner_id = decode_home_owner(creds.credentials, get_settings().secret_key)
    owner = await db.get(User, owner_id) if owner_id else user
    if not owner or not (is_admin(owner) and has_full_access(owner)):
        owner = None
    return owner, owner_id is not None


async def require_admin(user: User = Depends(get_current_user)) -> User:
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admin only")
    return user
