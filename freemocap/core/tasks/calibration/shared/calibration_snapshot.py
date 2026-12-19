import logging
import shutil
from pathlib import Path

import cv2
import numpy as np

from freemocap.core.tasks.calibration.shared.calibration_paths import (
    get_calibrations_folder_path,
)

logger = logging.getLogger(__name__)

SNAPSHOT_FOLDER_NAME = "calibration_snapshot"
LAST_SUCCESSFUL_SNAPSHOT_FOLDER_NAME = "last_successful_calibration_snapshot"
MOVED_THRESHOLD_PX = 4.0
MIN_INLIERS = 25


def last_successful_snapshot_path() -> Path:
    return get_calibrations_folder_path() / LAST_SUCCESSFUL_SNAPSHOT_FOLDER_NAME


def save_snapshot(images: dict[str, np.ndarray], folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for camera_id, image in images.items():
        cv2.imwrite(str(folder / f"{camera_id}.png"), _grey(image))
    logger.info(f"Saved calibration snapshot of {sorted(images)} to {folder}")


def promote_snapshot(recording_folder_path: str | Path) -> None:
    source = Path(recording_folder_path) / SNAPSHOT_FOLDER_NAME
    if not source.is_dir():
        return
    target = last_successful_snapshot_path()
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(source, target)
    logger.info(f"Calibration snapshot promoted to {target}")


def camera_shift_px(
    reference: np.ndarray, current: np.ndarray
) -> tuple[float | None, int]:
    orb = cv2.ORB.create(nfeatures=3000)
    kp_ref, des_ref = orb.detectAndCompute(_grey(reference), None)  # pyright: ignore[reportCallIssue, reportArgumentType]
    kp_cur, des_cur = orb.detectAndCompute(_grey(current), None)  # pyright: ignore[reportCallIssue, reportArgumentType]
    if des_ref is None or des_cur is None:
        return None, 0
    matches = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(des_ref, des_cur)
    if len(matches) < MIN_INLIERS:
        return None, len(matches)
    src = np.array([kp_ref[m.queryIdx].pt for m in matches], dtype=np.float32)
    dst = np.array([kp_cur[m.trainIdx].pt for m in matches], dtype=np.float32)
    transform, inliers = cv2.estimateAffinePartial2D(
        src, dst, method=cv2.RANSAC, ransacReprojThreshold=3.0
    )
    n_inliers = int(inliers.sum()) if inliers is not None else 0
    if transform is None or inliers is None or n_inliers < MIN_INLIERS:
        return None, n_inliers
    moved = (
        src[inliers.ravel() == 1] @ transform[:, :2].T
        + transform[:, 2]
        - src[inliers.ravel() == 1]
    )
    return float(np.median(np.linalg.norm(moved, axis=1))), n_inliers


def check_snapshot(images: dict[str, np.ndarray]) -> dict[str, dict]:
    folder = last_successful_snapshot_path()
    results: dict[str, dict] = {}
    for camera_id, image in images.items():
        reference_path = folder / f"{camera_id}.png"
        if not reference_path.is_file():
            results[camera_id] = {
                "status": "no_snapshot",
                "shift_px": None,
                "inliers": 0,
            }
            continue
        reference = cv2.imread(str(reference_path), cv2.IMREAD_GRAYSCALE)
        if reference is None or reference.shape[:2] != image.shape[:2]:
            results[camera_id] = {"status": "moved", "shift_px": None, "inliers": 0}
            continue
        shift, inliers = camera_shift_px(reference, image)
        if shift is None:
            status = "unknown"
        else:
            status = "moved" if shift > MOVED_THRESHOLD_PX else "ok"
        results[camera_id] = {"status": status, "shift_px": shift, "inliers": inliers}
    return results


def _grey(image: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(image, cv2.COLOR_RGB2GRAY) if image.ndim == 3 else image


if __name__ == "__main__":
    rng = np.random.default_rng(0)
    scene = cv2.GaussianBlur(
        (rng.random((720, 1280)) * 255).astype(np.uint8), (5, 5), 0
    )
    shift_same, _ = camera_shift_px(scene, scene)
    assert shift_same is not None and shift_same < 0.5, shift_same
    shifted = cv2.warpAffine(
        scene, np.array([[1, 0, 12], [0, 1, -7]], dtype=np.float32), (1280, 720)
    )
    shift_moved, _ = camera_shift_px(scene, shifted)
    assert shift_moved is not None and abs(shift_moved - np.hypot(12, 7)) < 1.5, (
        shift_moved
    )
    print(
        f"calibration_snapshot self-check OK (same {shift_same:.2f}px, moved {shift_moved:.2f}px)"
    )
