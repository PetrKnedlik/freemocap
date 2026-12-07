import numpy as np
from skellyforge.skellymodels.models.tracking_model_info import (
    MediapipeModelInfo,
    RTMPoseModelInfo,
)

from freemocap.core.tasks.mocap.mocap_helpers.rtmpose_to_mediapipe import (
    rtmpose_to_mediapipe,
)


def test_rtmpose_to_mediapipe_layout():
    rtm = RTMPoseModelInfo()
    rtm_names = rtm.aspects["body"].tracked_points_names
    mp_names = MediapipeModelInfo().aspects["body"].tracked_points_names
    data = np.arange(133, dtype=float)[None, :, None].repeat(3, axis=2)
    out = rtmpose_to_mediapipe(data)
    assert out.shape == (1, 211, 3)
    for side in ("left", "right"):
        for name in (
            "shoulder",
            "elbow",
            "wrist",
            "hip",
            "knee",
            "ankle",
            "heel",
            "eye",
            "ear",
        ):
            assert out[0, mp_names.index(f"{side}_{name}"), 0] == rtm_names.index(
                f"{side}_{name}"
            )
        big, small = (
            rtm_names.index(f"{side}_big_toe"),
            rtm_names.index(f"{side}_small_toe"),
        )
        assert out[0, mp_names.index(f"{side}_foot_index"), 0] == (big + small) / 2
        hand = rtm.tracked_point_slices[f"{side}_hand"].start
        hand_names = rtm.aspects[f"{side}_hand"].tracked_points_names
        assert out[0, mp_names.index(f"{side}_thumb"), 0] == hand + hand_names.index(
            "thumb2"
        )
        assert out[0, mp_names.index(f"{side}_index"), 0] == hand + hand_names.index(
            "forefinger1"
        )
        assert out[0, mp_names.index(f"{side}_pinky"), 0] == hand + hand_names.index(
            "pinky_finger1"
        )
    assert np.array_equal(out[0, 33:54, 0], np.arange(23, 44))
    assert np.array_equal(out[0, 54:75, 0], np.arange(44, 65))
    assert np.array_equal(out[0, 75:143, 0], np.arange(65, 133))
    assert np.isnan(out[0, 143:]).all()
    assert rtmpose_to_mediapipe(data[..., 0]).shape == (1, 211)
