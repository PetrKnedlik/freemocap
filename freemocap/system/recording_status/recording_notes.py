import json
import logging
import threading
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict

logger = logging.getLogger(__name__)
_lock = threading.Lock()

NOTES_FILE_NAME = "recording_notes.json"


class RecordingNotes(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = ""
    processed: bool = False
    reference_video: str = ""
    blend_name: str = ""


def load_notes(recording_folder_path: str | Path) -> RecordingNotes:
    path = Path(recording_folder_path) / NOTES_FILE_NAME
    if not path.is_file():
        return RecordingNotes()
    try:
        return RecordingNotes.model_validate_json(path.read_text(encoding="utf-8"))
    except ValueError as e:
        logger.warning(f"Ignoring invalid {path}: {e}")
        return RecordingNotes()


def update_notes(
    recording_folder_path: str | Path, changes: dict[str, Any]
) -> RecordingNotes:
    with _lock:
        notes = load_notes(recording_folder_path).model_copy(update=changes)
        notes.label = notes.label.strip()
        notes.blend_name = notes.blend_name.strip()
        path = Path(recording_folder_path) / NOTES_FILE_NAME
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(notes.model_dump(), indent=2), encoding="utf-8")
        tmp.replace(path)
        return notes
