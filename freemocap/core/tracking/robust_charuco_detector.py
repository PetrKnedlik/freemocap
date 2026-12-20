from __future__ import annotations

from typing import cast

import cv2
import numpy as np
from skellytracker.core.detectors.detector_base_classes import (
    KEYPOINT_DETECTOR_REGISTRY,
)
from skellytracker.core.detectors.keypoint_detectors.charuco.charuco_detector import (
    CharucoDetector,
)
from skellytracker.core.detectors.keypoint_detectors.charuco.charuco_detector_config import (
    CharucoDetectorConfig,  # noqa: TC002
)
from skellytracker.core.sessions.session import Session  # noqa: TC002

MIN_CORNERS = 7
DARKEN_GAMMAS = (3.0, 2.0)


def tuned_cv2_detector(board: cv2.aruco.CharucoBoard) -> cv2.aruco.CharucoDetector:
    charuco_params = cv2.aruco.CharucoParameters()
    charuco_params.tryRefineMarkers = True
    params = cv2.aruco.DetectorParameters()
    params.adaptiveThreshWinSizeMax = 53
    params.adaptiveThreshWinSizeStep = 4
    params.minMarkerPerimeterRate = 0.01
    params.polygonalApproxAccuracyRate = 0.05
    params.perspectiveRemovePixelPerCell = 8
    params.perspectiveRemoveIgnoredMarginPerCell = 0.2
    params.errorCorrectionRate = 0.8
    return cv2.aruco.CharucoDetector(board, charuco_params, params)


RETRY_RECENT_FRAMES = 20
RETRY_EVERY = 10
ROI_PAD = 1.0
ROI_MIN_SIZE = 160
IDLE_AFTER = 30
IDLE_EVERY = 5
EMPTY_RESULT: tuple = (None, None, (), None)


def _n_corners(result: tuple) -> int:
    return 0 if result[1] is None else len(result[1])


def _n_markers(result: tuple) -> int:
    return 0 if result[3] is None else len(result[3])


def _roi(result: tuple, shape: tuple[int, ...]) -> tuple[int, int, int, int]:
    pts = [result[0].reshape(-1, 2)]
    if result[2] is not None and len(result[2]):
        pts.append(np.concatenate([c.reshape(-1, 2) for c in result[2]]))
    p = np.concatenate(pts)
    (x0, y0), (x1, y1) = p.min(axis=0), p.max(axis=0)
    hw = max(x1 - x0, ROI_MIN_SIZE) * (0.5 + ROI_PAD)
    hh = max(y1 - y0, ROI_MIN_SIZE) * (0.5 + ROI_PAD)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return (
        int(max(0, cx - hw)),
        int(max(0, cy - hh)),
        int(min(shape[1], cx + hw)),
        int(min(shape[0], cy + hh)),
    )


def _shift(result: tuple, x0: int, y0: int) -> tuple:
    off = np.array([x0, y0], dtype=np.float32)
    corners, ids, marker_corners, marker_ids = result
    return (
        None if corners is None else corners + off,
        ids,
        () if marker_corners is None else tuple(m + off for m in marker_corners),
        marker_ids,
    )


class DarkeningRetryDetector:
    def __init__(
        self, detector: cv2.aruco.CharucoDetector, skip_when_idle: bool = False
    ):
        self.detector = detector
        self.skip_when_idle = skip_when_idle
        self.luts = [
            np.array([255 * (i / 255) ** g for i in range(256)], np.uint8)
            for g in DARKEN_GAMMAS
        ]
        self.frames_since_seen = IDLE_AFTER
        self.calls = 0
        self.previous: tuple | None = None

    def _with_retries(self, grey: np.ndarray, best: tuple) -> tuple:
        for lut in self.luts:
            if _n_corners(best) >= MIN_CORNERS:
                break
            retry = self.detector.detectBoard(cv2.LUT(grey, lut))
            if _n_corners(retry) > _n_corners(best):
                best = retry
        return best

    def _in_roi(self, grey: np.ndarray) -> tuple | None:
        if self.previous is None or _n_corners(self.previous) < MIN_CORNERS:
            return None
        x0, y0, x1, y1 = _roi(self.previous, grey.shape)
        crop = np.ascontiguousarray(grey[y0:y1, x0:x1])
        result = self._with_retries(crop, self.detector.detectBoard(crop))
        n = _n_corners(result)
        if n < MIN_CORNERS or n < _n_corners(self.previous) - 1:
            return None
        return _shift(result, x0, y0)

    def _full(self, grey: np.ndarray) -> tuple:
        first = self.detector.detectBoard(grey)
        if _n_corners(first) >= MIN_CORNERS:
            return first
        if (
            not self.skip_when_idle
            or _n_markers(first)
            or self.frames_since_seen < RETRY_RECENT_FRAMES
            or self.calls % RETRY_EVERY == 0
        ):
            return self._with_retries(grey, first)
        return first

    def detectBoard(self, grey: np.ndarray) -> tuple:
        self.calls += 1
        if (
            self.skip_when_idle
            and self.frames_since_seen >= IDLE_AFTER
            and self.calls % IDLE_EVERY
        ):
            self.frames_since_seen += 1
            return EMPTY_RESULT
        result = self._in_roi(grey)
        if result is None:
            result = self._full(grey)
        self.previous = result
        self.frames_since_seen = 0 if _n_corners(result) else self.frames_since_seen + 1
        return result


class RobustCharucoDetector(CharucoDetector):
    @classmethod
    def create(
        cls, config: CharucoDetectorConfig, session: Session
    ) -> RobustCharucoDetector:
        detector = cast("RobustCharucoDetector", super().create(config, session))
        detector._cv2_detector = DarkeningRetryDetector(  # pyright: ignore[reportAttributeAccessIssue]
            tuned_cv2_detector(detector._board)
        )
        return detector


KEYPOINT_DETECTOR_REGISTRY["charuco"] = RobustCharucoDetector
