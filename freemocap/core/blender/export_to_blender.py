import inspect
import json
import logging
import subprocess
from pathlib import Path
from typing import List

import freemocap_blender_addon

from freemocap.core.blender.animation_clips import CLIPS_FILE_NAME, load_clips
from freemocap.core.blender.helpers import (
    run_blender_export as run_blender_export_module,
)
from freemocap.core.blender.helpers.run_blender_export import run_blender_export
from freemocap.core.blender.helpers.get_best_guess_of_blender_path import (
    get_best_guess_of_blender_path,
)
from freemocap.system.recording_status.recording_status import (
    raise_if_not_blender_ready,
    detect_blender_input_detector,
)
from freemocap.system.default_paths import get_blend_export_path
from freemocap.system.recording_status.recording_notes import load_notes
from freemocap.utilities.open_file import open_file

logger = logging.getLogger(__name__)


def run_subprocess(command_list: List[str]):
    logger.debug(f"Running subprocess with command list: {command_list}")
    process = subprocess.Popen(
        command_list, shell=False, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
    )
    return process


ADDON_CONFIG = {
    "export_3d_model": {"formats": []},
    "add_rig": {"rest_pose": "tpose"},
    "motion_cleanup": {
        "apply_foot_locking": True,
        "limit_hand_markers_range_of_motion": False,
    },
}


def export_to_blender(
    recording_folder_path: str | Path,
    detector: str,
    blend_file_path: str | Path | None = None,
    blender_exe_path: str | Path | None = None,
    open_file_on_completion: bool = True,
):
    if detector != "mediapipe":
        message = (
            f"Blender export skipped: recording was processed with '{detector}', but the "
            "freemocap_blender_addon only supports MediaPipe output so far. Re-process with "
            "MediaPipe to export to Blender."
        )
        logger.warning(message)
        raise ValueError(message)

    raise_if_not_blender_ready(recording_folder_path, detector=detector)

    blender_exe_path = blender_exe_path or get_best_guess_of_blender_path()
    if blender_exe_path is None or not Path(blender_exe_path).is_file():
        raise RuntimeError(f"Blender executable not found (got {blender_exe_path})")
    if blend_file_path is None:
        blend_file_path = get_blend_export_path(recording_folder_path)
    Path(blend_file_path).parent.mkdir(parents=True, exist_ok=True)

    # Resolve the site-packages directory containing freemocap_blender_addon
    # so we can inject it into Blender's sys.path (no addon installation needed)
    addon_package_path = Path(inspect.getfile(freemocap_blender_addon))
    site_packages_path = str(addon_package_path.parent.parent)
    logger.debug(
        f"Will inject site-packages path into Blender's sys.path: {site_packages_path}"
    )

    # Use the module's __file__ directly — inspect.getfile() on a @beartype-wrapped
    # function returns repr() of the wrapper, not the source file path.
    simple_run_script = run_blender_export_module.__file__

    addon_config_payload = dict(ADDON_CONFIG)
    clips = load_clips(recording_folder_path).model_dump()["clips"]
    if clips:
        addon_config_payload["rig_action"] = {"clips": clips}
        logger.info(
            f"Exporting {len(clips)} clip(s) from {CLIPS_FILE_NAME}: {[c['name'] for c in clips]}"
        )
    reference_video = load_notes(recording_folder_path).reference_video
    if reference_video:
        addon_config_payload["reference_video"] = reference_video

    command_list = [
        str(blender_exe_path),
        "--background",
        "--python",
        simple_run_script,
        "--",
        site_packages_path,
        str(recording_folder_path),
        str(blend_file_path),
        json.dumps(addon_config_payload),
    ]

    logger.info(f"Starting `blender` sub-process with this command: \n {command_list}")

    blender_process = run_subprocess(command_list=command_list)

    stdout, _ = blender_process.communicate()
    output = stdout.decode(errors="replace") if stdout else ""
    if blender_process.returncode != 0:
        logger.error(output)
        raise RuntimeError(
            f"Blender subprocess exited with non-zero return code: {blender_process.returncode}"
        )
    for line in output.splitlines():
        logger.debug(line)

    if not Path(blend_file_path).is_file():
        raise RuntimeError(f"Blender output file not found at: {blend_file_path}")
    elif Path(blend_file_path).stat().st_size == 0:
        raise RuntimeError(
            f"Blender file was created but is empty at: {blend_file_path}"
        )

    if open_file_on_completion:
        logger.info(f"Opening {blend_file_path} with {blender_exe_path}")
        open_file(
            str(blend_file_path),
        )

    logger.debug("Done with blender add on")
