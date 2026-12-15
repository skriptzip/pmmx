"""Movie and series requests. Users ask, the admin approves or declines."""
from __future__ import annotations

import asyncio
import logging
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db, is_admin, require_admin, server_access, server_owners
from app.config import get_settings
from app.db.models import LibraryMovie, LibraryShow, MediaRequest, User
from app.notifications.notifier import notifier_for
from app.tmdb.cache import get_cached_providers, set_cached_providers
from app.tmdb.client import TMDbClient

logger = logging.getLogger(__name__)
router = APIRouter()

_MAX_PENDING = 20  # per user, so one account can't flood the admin with messages
_LANG = Query("de-DE", pattern=r"^[a-z]{2}-[A-Z]{2}$")


async def require_requester(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    sid = user.server_client_id
    if sid not in server_access(user) or sid not in await server_owners(db):
        raise HTTPException(status_code=403, detail="Requests are not available for this server")
    return user


async def _tmdb(method: str, *args):
    client = TMDbClient(get_settings().tmdb.api_key)
    try:
        return await asyncio.to_thread(getattr(client, method), *args)
    except Exception:
        logger.exception("TMDb %s failed", method)
        raise HTTPException(status_code=502, detail="TMDb request failed")


async def _available(db: AsyncSession, server_id: str) -> set[tuple[str, int]]:
    """(media_type, tmdb_id) of everything the owner's last scan found on the server."""
    owner = (await server_owners(db))[server_id]
    found: set[tuple[str, int]] = set()
    for media_type, model in (("movie", LibraryMovie), ("tv", LibraryShow)):
        ids = await db.execute(
            select(model.tmdb_id).where(model.user_id == owner.id, model.plex_key.is_not(None))
        )
        found.update((media_type, i) for i in ids.scalars())
    return found


async def _add_providers(db: AsyncSession, items: list[dict], region: str) -> None:
    """Where each still open request can be streamed, rented or bought. Skipped on TMDb errors."""
    client = TMDbClient(get_settings().tmdb.api_key)
    try:
        # shortcut: sequential, first load waits for every uncached title; parallelise if that gets slow
        for item in items:
            if item["status"] not in ("pending", "approved"):
                continue
            key = (item["tmdb_id"], item["media_type"])
            data = await get_cached_providers(db, *key)
            if data is None:
                data = await asyncio.to_thread(client.get_watch_providers, *key)
                await set_cached_providers(db, *key, data)
            item["streaming_services"] = data.get(region, [])
        await db.commit()
    except Exception:
        # the list itself matters more than the logos
        logger.exception("Could not load watch providers")
        await db.rollback()
    finally:
        client.close()


def _item(r: MediaRequest, username: str, available: set, user_id: int) -> dict:
    return {
        "id": r.id,
        "tmdb_id": r.tmdb_id,
        "media_type": r.media_type,
        "title": r.title,
        "year": r.year,
        "poster_path": r.poster_path,
        "status": "available" if (r.media_type, r.tmdb_id) in available else r.status,
        "username": username,
        "mine": r.user_id == user_id,
    }


@router.get("/search")
async def search(
    q: str = Query(..., min_length=2, max_length=100),
    lang: str = _LANG,
    user: User = Depends(require_requester),
    db: AsyncSession = Depends(get_db),
):
    results = await _tmdb("search", q, lang)
    available = await _available(db, user.server_client_id)
    rows = await db.execute(
        select(MediaRequest.media_type, MediaRequest.tmdb_id, MediaRequest.status)
        .where(MediaRequest.server_id == user.server_client_id)
    )
    requested = {(m, i): status for m, i, status in rows}
    for r in results:
        key = (r["media_type"], r["tmdb_id"])
        r["status"] = "available" if key in available else requested.get(key)
    return results


@router.get("")
async def list_requests(user: User = Depends(require_requester), db: AsyncSession = Depends(get_db)):
    q = select(MediaRequest, User.username).join(User, User.id == MediaRequest.user_id)
    q = q.where(MediaRequest.server_id == user.server_client_id)
    if not is_admin(user):
        q = q.where(MediaRequest.user_id == user.id)
    rows = await db.execute(q.order_by(MediaRequest.created_at.desc()))
    available = await _available(db, user.server_client_id)
    items = [_item(r, name, available, user.id) for r, name in rows]
    if is_admin(user):
        await _add_providers(db, items, user.streaming_region or "DE")
    return items


class NewRequest(BaseModel):
    tmdb_id: int = Field(gt=0)
    media_type: Literal["movie", "tv"]


@router.post("")
async def create_request(
    body: NewRequest,
    background_tasks: BackgroundTasks,
    lang: str = _LANG,
    user: User = Depends(require_requester),
    db: AsyncSession = Depends(get_db),
):
    if (body.media_type, body.tmdb_id) in await _available(db, user.server_client_id):
        raise HTTPException(status_code=409, detail="Already in Plex")
    same = select(MediaRequest.id).where(
        MediaRequest.server_id == user.server_client_id,
        MediaRequest.tmdb_id == body.tmdb_id, MediaRequest.media_type == body.media_type
    )
    if (await db.execute(same)).first():
        raise HTTPException(status_code=409, detail="Already requested")
    pending = await db.scalar(select(func.count()).select_from(MediaRequest).where(
        MediaRequest.user_id == user.id, MediaRequest.status == "pending"
    ))
    if pending >= _MAX_PENDING and not is_admin(user):
        raise HTTPException(status_code=429, detail="Too many open requests")

    # title and poster come from TMDb, never from the client
    info = await _tmdb("get_summary", body.tmdb_id, body.media_type, lang)
    db.add(MediaRequest(user_id=user.id, server_id=user.server_client_id, **info))
    try:
        await db.commit()
    except IntegrityError:
        raise HTTPException(status_code=409, detail="Already requested")

    admin = (await server_owners(db))[user.server_client_id]
    if admin.id != user.id:
        kind = "Film" if body.media_type == "movie" else "Serie"
        background_tasks.add_task(
            notifier_for(admin.notification_config).send,
            "Neue Anfrage",
            f"{user.username} wünscht sich: {info['title']} ({kind}, {info['year'] or '?'})",
        )
    return {"message": "Requested"}


class Decision(BaseModel):
    status: Literal["pending", "approved", "declined"]


@router.patch("/{request_id}")
async def decide(
    request_id: int,
    body: Decision,
    user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(MediaRequest, request_id)
    if not row or row.server_id != user.server_client_id:
        raise HTTPException(status_code=404, detail="Request not found")
    row.status = body.status
    await db.commit()
    return {"message": "Updated"}


@router.delete("/{request_id}")
async def withdraw(
    request_id: int,
    user: User = Depends(require_requester),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(MediaRequest, request_id)
    if not row or row.user_id != user.id or row.server_id != user.server_client_id:
        raise HTTPException(status_code=404, detail="Request not found")
    # a declined request stays, otherwise it could be sent again and again
    if row.status == "declined":
        raise HTTPException(status_code=409, detail="Request was declined")
    await db.delete(row)
    await db.commit()
    return {"message": "Withdrawn"}
