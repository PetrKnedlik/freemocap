import numpy as np

ARM_MARKERS = [
    f"{side}_{part}"
    for side in ("left", "right")
    for part in ("shoulder", "elbow", "wrist", "pinky", "index", "thumb")
]
MAX_CORRECTION_DEG = 25.0


def _unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def shoulder_correction(
    left_hip: np.ndarray,
    right_hip: np.ndarray,
    left_shoulder: np.ndarray,
    right_shoulder: np.ndarray,
    head: np.ndarray,
) -> tuple[float, np.ndarray, np.ndarray]:
    hips = (left_hip + right_hip) / 2
    axis = _unit(left_hip - right_hip)
    shoulders = (left_shoulder + right_shoulder) / 2 - hips
    target = head - hips
    shoulders = shoulders - (shoulders * axis).sum(1, keepdims=True) * axis
    target = target - (target * axis).sum(1, keepdims=True) * axis
    signed = np.arctan2(
        (np.cross(shoulders, target) * axis).sum(1), (shoulders * target).sum(1)
    )
    signed = signed[np.isfinite(signed)]
    if not len(signed):
        print(
            "upright_shoulders: no frames with hips, shoulders and head, skipping shoulder correction"
        )
        return 0.0, hips, axis
    angle = float(np.median(signed))
    limit = np.radians(MAX_CORRECTION_DEG)
    return float(np.clip(angle, -limit, limit)), hips, axis


def rotate_about(
    points: np.ndarray, pivot: np.ndarray, axis: np.ndarray, angle: float
) -> np.ndarray:
    v = points - pivot[:, None]
    k = axis[:, None]
    cos, sin = np.cos(angle), np.sin(angle)
    rotated = (
        v * cos + np.cross(k, v) * sin + k * (k * v).sum(-1, keepdims=True) * (1 - cos)
    )
    return rotated + pivot[:, None]


def upright_shoulders(handler) -> float:
    g = handler.get_trajectory
    angle, hips, axis = shoulder_correction(
        g("left_hip"),
        g("right_hip"),
        g("left_shoulder"),
        g("right_shoulder"),
        (g("left_ear") + g("right_ear")) / 2,
    )
    if angle == 0.0:
        return angle
    ok = np.isfinite(hips).all(1) & np.isfinite(axis).all(1)
    data = handler.freemocap_data
    body = data.body.data
    arm_ids = [
        handler.body_names.index(n) for n in ARM_MARKERS if n in handler.body_names
    ]
    body[np.ix_(ok, arm_ids)] = rotate_about(
        body[np.ix_(ok, arm_ids)], hips[ok], axis[ok], angle
    )
    names = handler.body_names
    shoulders = (
        body[:, names.index("left_shoulder")] + body[:, names.index("right_shoulder")]
    ) / 2
    if "neck_center" in names:
        body[ok, names.index("neck_center")] = shoulders[ok]
    if "trunk_center" in names:
        body[ok, names.index("trunk_center")] = (shoulders[ok] + hips[ok]) / 2
    for hand in data.hands.values():
        hand.data[ok] = rotate_about(hand.data[ok], hips[ok], axis[ok], angle)
    print(
        f"upright_shoulders: rotated shoulders, arms and hands {np.degrees(angle):+.1f} deg about the hips"
    )
    return angle


if __name__ == "__main__":
    from types import SimpleNamespace

    n = 50
    rng = np.random.default_rng(0)
    yaw = rng.uniform(-np.pi, np.pi, n)
    left = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(n)], 1)
    fwd = np.stack([np.sin(yaw), -np.cos(yaw), np.zeros(n)], 1)
    up = np.array([0, 0, 1.0])
    hips = np.array([0, 0, 900.0])
    lean = np.radians(-10)
    sh_mid = hips + 500 * (np.cos(lean) * up + np.sin(lean) * fwd)
    head = np.tile(hips + 700 * up, (n, 1))
    angle, pivot, axis = shoulder_correction(
        hips + 100 * left,
        hips - 100 * left,
        sh_mid + 150 * left,
        sh_mid - 150 * left,
        head,
    )
    assert np.isclose(np.degrees(angle), 10, atol=1e-6), np.degrees(angle)
    fixed = rotate_about(sh_mid[:, None], pivot, axis, angle)[:, 0]
    assert np.allclose(_unit(fixed - pivot), up, atol=1e-9)
    fixed_names = [
        "left_hip",
        "right_hip",
        "left_shoulder",
        "right_shoulder",
        "left_ear",
        "right_ear",
        "neck_center",
        "trunk_center",
    ]
    names = fixed_names + [m for m in ARM_MARKERS if m not in fixed_names]
    body = np.repeat(sh_mid[:, None], len(names), axis=1)
    body[:, names.index("left_hip")] = hips + 100 * left
    body[:, names.index("right_hip")] = hips - 100 * left
    body[:, names.index("left_shoulder")] = sh_mid + 150 * left
    body[:, names.index("right_shoulder")] = sh_mid - 150 * left
    body[:, names.index("left_ear")] = head + 80 * left
    body[:, names.index("right_ear")] = head - 80 * left
    body[:, names.index("neck_center")] = sh_mid
    body[:, names.index("trunk_center")] = (sh_mid + hips) / 2
    handler = SimpleNamespace(
        body_names=names,
        freemocap_data=SimpleNamespace(body=SimpleNamespace(data=body), hands={}),
        get_trajectory=lambda k: body[:, names.index(k)],
    )
    body[0, names.index("left_hip")] = np.nan
    arm_ids = [names.index(m) for m in ARM_MARKERS]
    frame0_arms = body[0, arm_ids].copy()
    angle2 = upright_shoulders(handler)
    assert np.isclose(np.degrees(angle2), 10, atol=1e-6)
    assert np.array_equal(body[0, arm_ids], frame0_arms)
    assert np.isfinite(body[0, arm_ids]).all()
    neck = body[1:, names.index("neck_center")]
    assert np.allclose(_unit(neck - hips), up, atol=1e-9)
    assert np.allclose(body[1:, names.index("trunk_center")], (neck + hips) / 2)
    nan_angle, _, _ = shoulder_correction(
        hips + 100 * left,
        hips - 100 * left,
        sh_mid + 150 * left,
        sh_mid - 150 * left,
        np.full_like(head, np.nan),
    )
    assert nan_angle == 0.0
    print("upright_shoulders self-check OK")
