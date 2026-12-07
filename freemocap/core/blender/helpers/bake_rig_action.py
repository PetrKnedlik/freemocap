import math

import numpy as np

MAX_REFINE_PASSES = 6
FINGER_SKIP = {
    "all": (),
    "three": ("f_ring", "f_pinky", "palm.03", "palm.04"),
    "none": ("thumb", "palm", "f_"),
}
SIGMA_PER_CUTOFF = math.sqrt(math.log(math.sqrt(2)) / (2 * math.pi**2))


def gaussian_smooth(x: np.ndarray, cutoff_hz: float, fps: float) -> np.ndarray:
    if cutoff_hz <= 0:
        return x
    sigma = SIGMA_PER_CUTOFF * fps / cutoff_hz
    radius = min(int(math.ceil(3 * sigma)), len(x) - 1)
    if radius < 1:
        return x
    t = np.arange(-radius, radius + 1)
    kernel = np.exp(-0.5 * (t / sigma) ** 2)
    kernel /= kernel.sum()
    padded = np.pad(x, [(radius, radius)] + [(0, 0)] * (x.ndim - 1), mode="reflect")
    return np.apply_along_axis(
        lambda c: np.convolve(c, kernel, mode="valid"), 0, padded
    )


def reduce_keys(x: np.ndarray, scale: np.ndarray, tolerance: float) -> np.ndarray:
    n = len(x)
    if tolerance <= 0 or n <= 2:
        return np.arange(n)
    keep = {0, n - 1}
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        t = (np.arange(i + 1, j) - i)[:, None] / (j - i)
        lerp = x[i] + (x[j] - x[i]) * t
        err = (np.abs(x[i + 1 : j] - lerp) * scale).max(axis=1)
        k = int(err.argmax())
        if err[k] > tolerance:
            m = i + 1 + k
            keep.add(m)
            stack += [(i, m), (m, j)]
    return np.array(sorted(keep))


def bake_rig_action(
    smoothing_hz: float = 0.0,
    key_tolerance: float = 2.0,
    fingers: str = "three",
    clips: list[dict] | None = None,
) -> None:
    import bpy

    rigs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not rigs:
        print("bake_rig_action: no armature, skipping")
        return
    rig = max(rigs, key=lambda o: sum(len(pb.constraints) for pb in o.pose.bones))
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    frames = list(range(scene.frame_start, scene.frame_end))
    bones = list(rig.pose.bones)

    loc = np.zeros((len(frames), len(bones), 3))
    rot = np.zeros((len(frames), len(bones), 4))
    for fi, f in enumerate(frames):
        scene.frame_set(f)
        for bi, pb in enumerate(bones):
            basis = rig.convert_space(
                pose_bone=pb, matrix=pb.matrix, from_space="POSE", to_space="LOCAL"
            )
            loc[fi, bi] = basis.to_translation()
            rot[fi, bi] = basis.to_quaternion()

    for bi in range(len(bones)):
        for fi in range(1, len(frames)):
            if np.dot(rot[fi, bi], rot[fi - 1, bi]) < 0:
                rot[fi, bi] *= -1
    loc = gaussian_smooth(loc, smoothing_hz, fps)
    rot = gaussian_smooth(rot, smoothing_hz, fps)
    rot /= np.linalg.norm(rot, axis=2, keepdims=True)

    for pb in bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis.identity()

    if rig.animation_data is None:
        rig.animation_data_create()

    skip = FINGER_SKIP[fingers]
    keyed = [(bi, pb) for bi, pb in enumerate(bones) if not pb.name.startswith(skip)]

    def write_keys(action, pb, channels, kept, frame_arr):
        for prop, values, _ in channels:
            for idx in range(values.shape[1]):
                fc = action.fcurve_ensure_for_datablock(
                    rig,
                    f'pose.bones["{pb.name}"].{prop}',
                    index=idx,
                    group_name=pb.name,
                )
                fc.keyframe_points.clear()
                fc.keyframe_points.add(len(kept))
                fc.keyframe_points.foreach_set(
                    "co", np.column_stack([frame_arr[kept], values[kept, idx]]).ravel()
                )
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
                fc.update()
                yield fc, values[:, idx]

    def write_action(name: str, lo: int, hi: int, first_frame: int):
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        rig.animation_data.action = action
        frame_arr = np.arange(hi - lo, dtype=float) + first_frame
        total = 0
        worst = 0.0
        for bi, pb in keyed:
            channels = [("rotation_quaternion", rot[lo:hi, bi], 2 * math.degrees(1))]
            if np.ptp(loc[:, bi], axis=0).max() > 1e-5:
                channels.append(("location", loc[lo:hi, bi], 100.0))
            x = np.concatenate([c[1] for c in channels], axis=1)
            scale = np.concatenate([np.full(c[1].shape[1], c[2]) for c in channels])
            kept = reduce_keys(x, scale, key_tolerance)
            for _ in range(MAX_REFINE_PASSES):
                curves = list(write_keys(action, pb, channels, kept, frame_arr))
                if key_tolerance <= 0:
                    break
                err = np.zeros(len(frame_arr))
                for (fc, target), sc in zip(curves, scale):
                    err = np.maximum(
                        err,
                        np.abs(np.array([fc.evaluate(f) for f in frame_arr]) - target)
                        * sc,
                    )
                extra = [
                    int(seg_lo + err[seg_lo:seg_hi].argmax())
                    for seg_lo, seg_hi in zip(kept[:-1], kept[1:])
                    if err[seg_lo:seg_hi].max() > key_tolerance
                ]
                if not extra:
                    break
                kept = np.union1d(kept, extra)
            else:
                list(write_keys(action, pb, channels, kept, frame_arr))
            worst = max(worst, float(err.max()) if key_tolerance > 0 else 0.0)
            total += len(kept)
        print(
            f"bake_rig_action: {name}: {hi - lo} frames, {len(keyed)} keyed bones -> "
            f"{total / max(1, len(keyed)):.0f} keys per bone avg, max error {worst:.2f}"
        )
        return action

    written = []
    for clip in clips or []:
        lo = max(0, clip["start"] - frames[0])
        hi = min(len(frames), clip["end"] - frames[0] + 1)
        if hi - lo < 2:
            print(
                f"bake_rig_action: clip {clip['name']!r} {clip['start']}-{clip['end']} is outside the take, skipped"
            )
            continue
        written.append(write_action(clip["name"], lo, hi, 0))
    if written:
        rig.animation_data.action = written[0]
    else:
        write_action(rig.name, 0, len(frames), frames[0])
    scene.frame_set(frames[0])
    print(
        f"bake_rig_action: {rig.name}, {len(bones)} bones, smoothing {smoothing_hz} Hz, tolerance {key_tolerance}, fingers {fingers}"
    )


if __name__ == "__main__":
    t = np.linspace(0, 1, 101)[:, None]
    line = np.hstack([t, 2 * t])
    assert list(reduce_keys(line, np.ones(2), 0.01)) == [0, 100]
    bump = np.hstack([t, np.where(np.arange(101)[:, None] == 50, 1.0, 0.0)])
    assert 50 in reduce_keys(bump, np.ones(2), 0.1)
    assert len(reduce_keys(bump, np.ones(2), 0)) == 101
    noisy = np.sin(np.linspace(0, 6, 300))[:, None] + np.random.default_rng(0).normal(
        0, 0.05, (300, 1)
    )
    assert (
        np.abs(np.diff(gaussian_smooth(noisy, 2.0, 60.0), axis=0)).mean()
        < np.abs(np.diff(noisy, axis=0)).mean() / 3
    )
    print("bake_rig_action self-check OK")
