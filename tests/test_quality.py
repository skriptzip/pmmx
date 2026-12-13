from types import SimpleNamespace as NS

from app.plex.scanner import media_quality


def test_media_quality_takes_best_version():
    media = [NS(videoResolution=r) for r in ("sd", "1080", "4k", None)]
    assert media_quality(media) == 2160
    assert media_quality(media[:2]) == 1080
    assert media_quality(media[3:]) is None
