import json
import threading
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, model_validator

CLIPS_FILE_NAME = "clips.json"
_save_lock = threading.Lock()


class AnimationClip(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(
        min_length=1, description="Blender action name for this section of the take."
    )
    start: int = Field(
        ge=0, description="First frame of the section (playback frame = Blender frame)."
    )
    end: int = Field(
        ge=0,
        description="Last frame of the section, inclusive. The action starts at frame 0.",
    )

    @model_validator(mode="after")
    def _end_after_start(self) -> "AnimationClip":
        if self.end <= self.start:
            raise ValueError(
                f"Clip '{self.name}': end ({self.end}) must be after start ({self.start})"
            )
        return self


class AnimationClips(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clips: list[AnimationClip] = Field(default_factory=list)

    @model_validator(mode="after")
    def _unique_names(self) -> "AnimationClips":
        names = [c.name for c in self.clips]
        duplicates = sorted({n for n in names if names.count(n) > 1})
        if duplicates:
            raise ValueError(f"Clip names must be unique, duplicated: {duplicates}")
        return self


def clips_path(recording_folder_path: str | Path) -> Path:
    return Path(recording_folder_path) / CLIPS_FILE_NAME


def load_clips(recording_folder_path: str | Path) -> AnimationClips:
    path = clips_path(recording_folder_path)
    if not path.is_file():
        return AnimationClips()
    return AnimationClips.model_validate_json(path.read_text(encoding="utf-8"))


def save_clips(recording_folder_path: str | Path, clips: AnimationClips) -> Path:
    path = clips_path(recording_folder_path)
    tmp = path.with_suffix(".json.tmp")
    with _save_lock:
        tmp.write_text(json.dumps(clips.model_dump(), indent=2), encoding="utf-8")
        tmp.replace(path)
    return path
