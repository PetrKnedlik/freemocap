import csv
from pathlib import Path

import numpy as np

TARGET_FPS = 30.0
TIME_COLUMN = "timestamp.from_recording_start.sec"
BODY_SMOOTHING_HZ = 6.0


def frame_times(recording_path: str | Path) -> np.ndarray | None:
    files = sorted(
        Path(recording_path).glob("synchronized_videos/timestamps/*_timestamps.csv")
    )
    if not files:
        return None
    with open(files[0], newline="") as f:
        return np.array([float(row[TIME_COLUMN]) for row in csv.DictReader(f)])


def even_times(times: np.ndarray, fps: float = TARGET_FPS) -> np.ndarray:
    return times[0] + np.arange(0.0, times[-1] - times[0] + 1e-9, 1.0 / fps)


def resample(data: np.ndarray, times: np.ndarray, new_times: np.ndarray) -> np.ndarray:
    flat = data.reshape(len(times), -1)
    out = np.column_stack([np.interp(new_times, times, c) for c in flat.T])
    return out.reshape((len(new_times), *data.shape[1:]))


def to_even_frame(raw_frame: int, times: np.ndarray, fps: float = TARGET_FPS) -> int:
    raw_frame = min(max(raw_frame, 0), len(times) - 1)
    return min(
        round((times[raw_frame] - times[0]) * fps), len(even_times(times, fps)) - 1
    )


def raw_frame_at(even_frame: int, times: np.ndarray, fps: float = TARGET_FPS) -> int:
    t = times[0] + even_frame / fps
    return int(round(np.interp(t, times, np.arange(len(times)))))


def retime_videos(
    times: np.ndarray, frame_start: int, frame_count: int, objects
) -> int:
    keyed = 0
    materials = {s.material for o in objects for s in o.material_slots if s.material}
    for mat in materials:
        if not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if (
                node.type != "TEX_IMAGE"
                or not node.image
                or node.image.source != "MOVIE"
            ):
                continue
            base = node.image_user.frame_offset
            for e in range(frame_count):
                node.image_user.frame_offset = base + raw_frame_at(e, times) - e
                node.image_user.keyframe_insert("frame_offset", frame=frame_start + e)
            keyed += 1
    return keyed


def resample_handler(handler, times: np.ndarray) -> int:
    new_times = even_times(times)
    data = handler.freemocap_data
    for component in [data.body, data.face, *data.hands.values(), *data.other.values()]:
        if component.data.ndim >= 2 and component.data.shape[0] == len(times):
            component.data = resample(component.data, times, new_times)
    return len(new_times)


def smooth_body(handler, fps: float = TARGET_FPS) -> None:
    from bake_rig_action import gaussian_smooth

    body = handler.body_frame_name_xyz
    if np.isfinite(body).all():
        handler.body_frame_name_xyz = gaussian_smooth(body, BODY_SMOOTHING_HZ, fps)
    else:
        print("smooth_body: NaN in body data, smoothing skipped")


if __name__ == "__main__":
    times = np.cumsum(np.r_[0.0, np.random.default_rng(0).uniform(0.011, 0.096, 300)])
    data = np.stack([np.sin(times), np.cos(times), times], axis=1)[:, None, :]
    new_times = even_times(times)
    out = resample(data, times, new_times)
    assert out.shape == (len(new_times), 1, 3)
    assert (
        raw_frame_at(0, times) == 0
        and raw_frame_at(len(new_times) - 1, times) == len(times) - 1
    )
    assert np.allclose(np.diff(new_times), 1 / TARGET_FPS)
    assert np.allclose(out[:, 0, 2], new_times, atol=1e-9)
    assert np.allclose(out[:, 0, 0], np.sin(new_times), atol=2e-3)
    assert to_even_frame(len(times) - 1, times) == len(new_times) - 1
    print("even_timing self-check OK")
