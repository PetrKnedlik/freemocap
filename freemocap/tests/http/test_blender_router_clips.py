import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from freemocap.api.http.blender.blender_router import blender_router
from freemocap.core.blender.animation_clips import CLIPS_FILE_NAME


@pytest.fixture
def client():
    test_app = FastAPI()
    test_app.include_router(blender_router)
    return TestClient(test_app)


def _put(client, folder, clips):
    return client.put(
        "/blender/clips", json={"recordingFolderPath": str(folder), "clips": clips}
    )


def _get(client, folder):
    return client.get("/blender/clips", params={"recordingFolderPath": str(folder)})


def test_put_then_get_round_trip(client, tmp_path):
    clips = [
        {"name": "Idle", "start": 0, "end": 10},
        {"name": "Walk", "start": 11, "end": 20},
    ]
    assert _put(client, tmp_path, clips).status_code == 200
    response = _get(client, tmp_path)
    assert response.status_code == 200
    assert response.json() == {"clips": clips}


def test_duplicate_names_rejected_and_file_kept(client, tmp_path):
    _put(client, tmp_path, [{"name": "Idle", "start": 0, "end": 10}])
    before = (tmp_path / CLIPS_FILE_NAME).read_text(encoding="utf-8")
    duplicate = [
        {"name": "Idle", "start": 0, "end": 10},
        {"name": "Idle", "start": 11, "end": 20},
    ]
    assert _put(client, tmp_path, duplicate).status_code == 422
    assert (tmp_path / CLIPS_FILE_NAME).read_text(encoding="utf-8") == before


def test_broken_clips_file_returns_422(client, tmp_path):
    (tmp_path / CLIPS_FILE_NAME).write_text(
        '{"clips": [{"name": "Idle", "start": 5, "end": 2}]}', encoding="utf-8"
    )
    assert _get(client, tmp_path).status_code == 422


def test_missing_folder_returns_404(client, tmp_path):
    assert _get(client, tmp_path / "missing").status_code == 404
