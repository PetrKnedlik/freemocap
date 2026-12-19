import pytest

from freemocap.api.http.calibration.calibration_router import CalibrateRecordingRequest
from freemocap.api.http.mocap.mocap_router import (
    PosthocMocapPipelineConfig,
    ProcessMocapRecordingRequest,
    StartMocapRecordingRequest,
)


@pytest.mark.parametrize(
    "request_model",
    [
        CalibrateRecordingRequest(calibrationRecordingDirectory="/x/session_1.5"),
        ProcessMocapRecordingRequest(mocapRecordingDirectory="/x/session_1.5"),
        StartMocapRecordingRequest(
            mocapRecordingDirectory="/x/session_1.5",
            mocapTaskConfig=PosthocMocapPipelineConfig(),
        ),
    ],
    ids=lambda m: type(m).__name__,
)
def test_recording_name_keeps_dot_suffix(request_model):
    assert request_model.to_recording_info().recording_name == "session_1.5"
