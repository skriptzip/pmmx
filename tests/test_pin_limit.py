import pytest
from fastapi import HTTPException

from app.api import auth


def test_pin_locks_after_too_many_tries(monkeypatch):
    monkeypatch.setattr(auth, "_pin_tries", {})
    now = [1000.0]
    monkeypatch.setattr(auth.time, "monotonic", lambda: now[0])
    for _ in range(auth._MAX_PIN_TRIES):
        auth._claim_pin_try((1, 7))
    with pytest.raises(HTTPException) as locked:
        auth._claim_pin_try((1, 7))
    assert locked.value.status_code == 429
    auth._claim_pin_try((1, 8))  # other profiles are not affected
    now[0] += auth._PIN_LOCK_SECONDS
    auth._claim_pin_try((1, 7))
