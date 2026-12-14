import pytest

from app.api.deps import has_full_access, is_admin
from app.config import get_settings
from app.db.models import User


@pytest.fixture
def allow(monkeypatch):
    def setup(users):
        monkeypatch.setenv("SECRET_KEY", "x" * 32)
        monkeypatch.setenv("AUTH__ALLOWED_USERS", users)
        get_settings.cache_clear()
    yield setup
    get_settings.cache_clear()


def user(name, server="abc", access='{"abc": false}', **kw):
    return User(username=name, email="", server_client_id=server, server_access=access, **kw)


def test_only_listed_accounts_get_more_than_requests(allow):
    allow("Boss")
    assert has_full_access(user("boss"))
    assert not has_full_access(user("friend"))
    # a Plex Home title is free text and must not grant anything
    assert not has_full_access(user("boss", home_profile=True))


def test_admin_is_whoever_owns_the_selected_server(allow):
    allow("")
    assert is_admin(user("boss", access='{"abc": true}'))
    assert not is_admin(user("friend"))
    assert not is_admin(user("boss", server="other", access='{"abc": true}'))
