import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path

DEFAULT_FREEMOCAP_BASE_FOLDER_NAME = "freemocap_data"

# The Electron shell passes the user-chosen data folder to the Python server via this
# environment variable. When the server runs standalone (dev/tests) it is unset and we
# fall back to `~/freemocap_data`. This is the single point where the base folder is resolved.
FREEMOCAP_BASE_FOLDER_ENV_VAR = "FREEMOCAP_BASE_FOLDER"
SYNCHRONIZED_VIDEOS_FOLDER_NAME = "synchronized_videos"
ANNOTATED_VIDEOS_FOLDER_NAME = "annotated_videos"
LOGS_INFO_AND_SETTINGS_FOLDER_NAME = "logs_info_and_settings"
LOG_FILE_FOLDER_NAME = "logs"
TIMESTAMPS_FOLDER_NAME = "timestamps"

# Emoji strings
RED_X_EMOJI_STRING = "\U0000274c"
DIZZY_EMOJI_STRING = "\U0001f4ab"
SPARKLES_EMOJI_STRING = "\U00002728"
MAGNIFYING_GLASS_EMOJI_STRING = "\U0001f50d"
CAMERA_WITH_FLASH_EMOJI_STRING = "\U0001f4f8"
HAMMER_AND_WRENCH_EMOJI_STRING = "\U0001f6e0"
CLOCKWISE_VERTICAL_ARROWS_EMOJI_STRING = "\U0001f503"

SESSION_START_TIME_FORMAT_STRING = "ISO6201 format timestamp with GMT offset in hours"

FREEMOCAP_SVG_PATH = str(
    Path(__file__).parent.parent.parent
    / "shared"
    / "freemocap-logo"
    / "freemocap-logo.svg"
)
FREEMOCAP_FAVICON_ICO_PATH = str(
    Path(__file__).parent.parent.parent
    / "shared"
    / "freemocap-logo"
    / "freemocap-favicon.ico"
)


def os_independent_home_dir() -> str:
    return str(Path.home())


def electron_config_base_folder() -> str | None:
    if sys.platform == "win32":
        config_dir = Path(
            os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")
        )
    elif sys.platform == "darwin":
        config_dir = Path.home() / "Library" / "Application Support"
    else:
        config_dir = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    config_path = config_dir / "freemocap" / "freemocap-config.json"
    try:
        stored = json.loads(config_path.read_text(encoding="utf-8")).get(
            "baseDataFolder"
        )
    except (OSError, ValueError, AttributeError):
        return None
    return stored if isinstance(stored, str) and stored.strip() else None


def get_default_freemocap_base_folder_path() -> str:
    override = (
        os.environ.get(FREEMOCAP_BASE_FOLDER_ENV_VAR) or electron_config_base_folder()
    )
    if override:
        return str(Path(override))
    return str(Path(os_independent_home_dir()) / DEFAULT_FREEMOCAP_BASE_FOLDER_NAME)


def get_default_freemocap_recordings_path() -> str:
    return str(Path(get_default_freemocap_base_folder_path()) / "recordings")


def get_legacy_blend_export_path(recording_folder: str | Path) -> Path:
    return (
        Path(get_default_freemocap_base_folder_path())
        / "exports"
        / f"{Path(recording_folder).name}.blend"
    )


def blend_file_stem(recording_folder: str | Path) -> str:
    from freemocap.system.recording_status.recording_notes import load_notes

    notes = load_notes(recording_folder)
    raw = notes.blend_name or notes.label or Path(recording_folder).name
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", raw).strip(" .")
    if stem.lower().endswith(".blend"):
        stem = stem[: -len(".blend")]
    return stem or Path(recording_folder).name


def get_blend_export_path(recording_folder: str | Path) -> Path:
    return (
        Path(get_default_freemocap_base_folder_path())
        / "exports"
        / f"{blend_file_stem(recording_folder)}.blend"
    )


FREEMOCAP_TEST_DATA_PATH = str(
    Path(get_default_freemocap_recordings_path()) / "freemocap_test_data"
)


def get_default_recording_folder_path(tag: str = "") -> str:
    return str(
        Path(get_default_freemocap_base_folder_path())
        / "recordings"
        / default_recording_name(string_tag=tag)
    )


def get_log_file_path() -> str:
    log_folder_path = (
        Path(get_default_freemocap_base_folder_path())
        / LOGS_INFO_AND_SETTINGS_FOLDER_NAME
        / LOG_FILE_FOLDER_NAME
    )
    log_folder_path.mkdir(exist_ok=True, parents=True)
    log_file_path = log_folder_path / create_log_file_name()
    return str(log_file_path)


def get_gmt_offset_string() -> str:
    # from - https://stackoverflow.com/a/53860920/14662833
    gmt_offset_int = int(time.localtime().tm_gmtoff / 60 / 60)
    return f"{gmt_offset_int:+}"


def create_log_file_name() -> str:
    return "log_" + get_iso6201_time_string() + ".log"


def get_iso6201_time_string(
    timespec: str = "milliseconds", make_filename_friendly: bool = True
) -> str:
    iso6201_timestamp = datetime.now().isoformat(timespec=timespec)
    gmt_offset_string = f"_gmt{get_gmt_offset_string()}"
    iso6201_timestamp_w_gmt = iso6201_timestamp + gmt_offset_string
    if make_filename_friendly:
        iso6201_timestamp_w_gmt = iso6201_timestamp_w_gmt.replace(":", "_")
        iso6201_timestamp_w_gmt = iso6201_timestamp_w_gmt.replace(".", "ms")
    return iso6201_timestamp_w_gmt


def default_recording_name(string_tag: str = "") -> str:
    if len(string_tag) > 0:
        string_tag = f"_{string_tag}"
    else:
        string_tag = ""

    return time.strftime(get_iso6201_time_string(timespec="seconds") + string_tag)
