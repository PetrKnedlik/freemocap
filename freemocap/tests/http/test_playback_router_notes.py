import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from freemocap.api.http.playback.playback_router import playback_router
from freemocap.system.recording_status.recording_notes import (
    NOTES_FILE_NAME,
    load_notes,
)


@pytest.fixture
def client():
    test_app = FastAPI()
    test_app.include_router(playback_router)
    return TestClient(test_app)


def test_put_notes_saves_file(client, tmp_path):
    response = client.put(
        "/playback/notes",
        json={
            "recordingFolderPath": str(tmp_path),
            "label": "  axe hits ",
            "processed": True,
        },
    )
    assert response.status_code == 200
    assert response.json() == {
        "label": "axe hits",
        "processed": True,
        "reference_video": "",
        "blend_name": "",
    }
    assert load_notes(tmp_path).model_dump() == {
        "label": "axe hits",
        "processed": True,
        "reference_video": "",
        "blend_name": "",
    }


def test_put_one_field_keeps_the_other(client, tmp_path):
    folder = str(tmp_path)
    client.put("/playback/notes", json={"recordingFolderPath": folder, "label": "axe"})
    response = client.put(
        "/playback/notes", json={"recordingFolderPath": folder, "processed": True}
    )
    assert response.json() == {
        "label": "axe",
        "processed": True,
        "reference_video": "",
        "blend_name": "",
    }
    assert load_notes(tmp_path).model_dump() == {
        "label": "axe",
        "processed": True,
        "reference_video": "",
        "blend_name": "",
    }


def test_put_notes_missing_folder_returns_404(client, tmp_path):
    response = client.put(
        "/playback/notes",
        json={
            "recordingFolderPath": str(tmp_path / "missing"),
            "label": "x",
            "processed": False,
        },
    )
    assert response.status_code == 404


def test_broken_notes_file_loads_defaults(tmp_path):
    (tmp_path / NOTES_FILE_NAME).write_text("{not json", encoding="utf-8")
    assert load_notes(tmp_path).model_dump() == {
        "label": "",
        "processed": False,
        "reference_video": "",
        "blend_name": "",
    }
