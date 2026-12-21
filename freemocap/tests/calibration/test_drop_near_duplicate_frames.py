import numpy as np

from freemocap.core.tasks.calibration.anipose_calibration.helpers.bundle_adjust import (
    drop_near_duplicate_frames,
)


def row(framenum: int, ids: list[int], shift: float = 0.0) -> dict:
    pts = np.array([[10.0 * i, 5.0 * i] for i in ids]) + shift
    return {
        "framenum": framenum,
        "ids": np.array(ids)[:, None],
        "corners": pts[:, None, :],
    }


def test_keeps_motion_and_new_ids_drops_static_repeats():
    cam_a = [
        row(0, [0, 1, 2, 3]),
        row(1, [0, 1, 2, 3]),
        row(2, [0, 1, 2, 3], 10.0),
        row(3, [0, 1, 2, 3], 10.0),
    ]
    cam_b = [
        row(0, [0, 1, 2, 3]),
        row(1, [0, 1, 2, 3], 1.0),
        row(2, [0, 1, 2, 3]),
        row(3, [0, 1, 2, 3, 4]),
    ]
    kept = drop_near_duplicate_frames([cam_a, cam_b])
    assert [[r["framenum"] for r in rows] for rows in kept] == [[0, 2, 3], [0, 2, 3]]


def test_nan_corners_do_not_count():
    rows = [row(0, [0, 1, 2, 3]), row(1, [0, 1, 2, 3, 4], 0.0)]
    rows[1]["corners"][4] = np.nan
    assert [r["framenum"] for r in drop_near_duplicate_frames([rows])[0]] == [0]
