from __future__ import annotations

import asyncio

import requests
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, has_full_access
from app.auth.jwt import decode_access_token
from app.config import get_settings
from app.db.models import User
from app.plex.scanner import PlexScanner

router = APIRouter()

# Connecting through plex.tv takes seconds, so the scanner (and its server) is kept per account.
# shortcut: never expires, only rebuilt after a failed fetch; fine for one household.
_scanners: dict[int, tuple[tuple[str, str], PlexScanner]] = {}


def _fetch(user: User, plex_key: int, width: int) -> tuple[bytes, str]:
    ident = (user.plex_token, user.server_name)
    for attempt in (0, 1):
        cached = _scanners.get(user.id)
        if not cached or cached[0] != ident:
            cached = _scanners[user.id] = (ident, PlexScanner(*ident))
        try:
            url = cached[1].server.url(
                f"/photo/:/transcode?url=/library/metadata/{plex_key}/thumb"
                f"&width={width}&height={width * 3 // 2}&minSize=1&upscale=1",
                includeToken=True,
            )
            r = requests.get(url, timeout=15)
            r.raise_for_status()
            return r.content, r.headers.get("Content-Type", "image/jpeg")
        except Exception:
            _scanners.pop(user.id, None)
            if attempt:
                raise


# <img> cannot send an Authorization header, so this one route takes the JWT as ?token=.
@router.get("/library/poster/{plex_key}")
async def plex_poster(
    plex_key: int,
    token: str,
    w: int = 342,
    db: AsyncSession = Depends(get_db),
):
    user_id = decode_access_token(token, get_settings().secret_key)
    user = await db.get(User, user_id) if user_id else None
    if not user or not has_full_access(user):
        raise HTTPException(status_code=401, detail="Invalid token")
    try:
        data, ctype = await asyncio.to_thread(_fetch, user, plex_key, min(max(w, 90), 600))
    except Exception:
        raise HTTPException(status_code=404, detail="Poster not available")
    return Response(data, media_type=ctype, headers={"Cache-Control": "private, max-age=86400"})
