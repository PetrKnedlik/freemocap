import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from freemocap.api.http.playback.playback_router import playback_router


@pytest.fixture
def client():
    test_app = FastAPI()
    test_app.include_router(playback_router)
    return TestClient(test_app)


def _make_recording(parent, name, with_video=True):
    folder = parent / name
    folder.mkdir()
    if with_video:
        (folder / "cam0.mp4").write_bytes(b"")
    time.sleep(0.02)
    return folder


def test_limit_returns_newest_recordings_and_skips_empty_folders(client, tmp_path):
    _make_recording(tmp_path, "z_oldest")
    _make_recording(tmp_path, "a_middle")
    _make_recording(tmp_path, "empty", with_video=False)
    _make_recording(tmp_path, "m_newest")

    response = client.get(
        "/playback/recordings",
        params={"recording_parent_directory": str(tmp_path), "limit": 2},
    )

    assert response.status_code == 200
    assert [r["name"] for r in response.json()] == ["m_newest", "a_middle"]


def test_no_limit_returns_all_recordings(client, tmp_path):
    for name in ("one", "two", "three"):
        _make_recording(tmp_path, name)

    response = client.get(
        "/playback/recordings", params={"recording_parent_directory": str(tmp_path)}
    )

    assert [r["name"] for r in response.json()] == ["three", "two", "one"]
