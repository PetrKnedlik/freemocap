import numpy as np

RTMPOSE_NUM_POINTS = 133
MEDIAPIPE_BODY_FROM_RTMPOSE: tuple[tuple[int, ...], ...] = (
    (0,),
    (107,),
    (1,),
    (110,),
    (104,),
    (2,),
    (101,),
    (3,),
    (4,),
    (119,),
    (113,),
    (5,),
    (6,),
    (7,),
    (8,),
    (9,),
    (10,),
    (61,),
    (40,),
    (49,),
    (28,),
    (46,),
    (25,),
    (11,),
    (12,),
    (13,),
    (14,),
    (15,),
    (16,),
    (19,),
    (22,),
    (17, 18),
    (20, 21),
)
MEDIAPIPE_FACE_COUNT = 136


def rtmpose_to_mediapipe(data: np.ndarray) -> np.ndarray:
    if data.shape[1] != RTMPOSE_NUM_POINTS:
        raise ValueError(
            f"Expected {RTMPOSE_NUM_POINTS} RTMPose points on axis 1, got {data.shape}"
        )
    body = np.stack(
        [
            data[:, list(sources)].mean(axis=1)
            for sources in MEDIAPIPE_BODY_FROM_RTMPOSE
        ],
        axis=1,
    )
    face_padding = np.full(
        (data.shape[0], MEDIAPIPE_FACE_COUNT - 68, *data.shape[2:]),
        np.nan,
        dtype=data.dtype,
    )
    return np.concatenate(
        [body, data[:, 23:44], data[:, 44:65], data[:, 65:133], face_padding], axis=1
    )
