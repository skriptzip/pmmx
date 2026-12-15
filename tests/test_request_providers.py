import asyncio

from app.api import requests
from app.config import get_settings


class Db:
    async def commit(self): ...
    async def rollback(self): ...


def test_providers_only_for_open_requests_in_the_admins_region(monkeypatch):
    async def cached(db, tmdb_id, media_type):
        return {"DE": [{"name": "Netflix"}], "US": [{"name": "Hulu"}]}

    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    monkeypatch.setattr(requests, "get_cached_providers", cached)
    get_settings.cache_clear()
    items = [{"tmdb_id": 1, "media_type": "movie", "status": s} for s in ("pending", "available")]

    asyncio.run(requests._add_providers(Db(), items, "DE"))
    get_settings.cache_clear()

    assert items[0]["streaming_services"] == [{"name": "Netflix"}]
    assert "streaming_services" not in items[1]
