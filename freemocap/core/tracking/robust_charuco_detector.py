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


def _n_corners(result: tuple) -> int:
    return 0 if result[1] is None else len(result[1])


class DarkeningRetryDetector:
    def __init__(self, detector: cv2.aruco.CharucoDetector):
        self.detector = detector
        self.luts = [
            np.array([255 * (i / 255) ** g for i in range(256)], np.uint8)
            for g in DARKEN_GAMMAS
        ]

    def detectBoard(self, grey: np.ndarray) -> tuple:
        best = self.detector.detectBoard(grey)
        for lut in self.luts:
            if _n_corners(best) >= MIN_CORNERS:
                break
            retry = self.detector.detectBoard(cv2.LUT(grey, lut))
            if _n_corners(retry) > _n_corners(best):
                best = retry
        return best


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
