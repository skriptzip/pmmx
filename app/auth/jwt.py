from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt
from jwt import PyJWTError

_ALGORITHM = "HS256"
_EXPIRE_DAYS = 30


def create_access_token(user_id: int, secret_key: str, home_owner: int | None = None) -> str:
    """home_owner: account whose Plex Home this session was switched from, so it can switch again."""
    expire = datetime.now(timezone.utc) + timedelta(days=_EXPIRE_DAYS)
    claims = {"sub": str(user_id), "exp": expire}
    if home_owner:
        claims["home"] = home_owner
    return jwt.encode(claims, secret_key, algorithm=_ALGORITHM)


def _decode(token: str, secret_key: str) -> dict:
    try:
        return jwt.decode(token, secret_key, algorithms=[_ALGORITHM], options={"require": ["exp", "sub"]})
    except PyJWTError:
        return {}


def decode_access_token(token: str, secret_key: str) -> int | None:
    try:
        return int(_decode(token, secret_key)["sub"])
    except (KeyError, ValueError):
        return None


def decode_home_owner(token: str, secret_key: str) -> int | None:
    return _decode(token, secret_key).get("home")
