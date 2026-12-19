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
        raise ValueError(
            "No frames with hips, shoulders and head to level the shoulders"
        )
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
    data = handler.freemocap_data
    body = data.body.data
    arm_ids = [
        handler.body_names.index(n) for n in ARM_MARKERS if n in handler.body_names
    ]
    body[:, arm_ids] = rotate_about(body[:, arm_ids], hips, axis, angle)
    names = handler.body_names
    shoulders = (
        body[:, names.index("left_shoulder")] + body[:, names.index("right_shoulder")]
    ) / 2
    if "neck_center" in names:
        body[:, names.index("neck_center")] = shoulders
    if "trunk_center" in names:
        body[:, names.index("trunk_center")] = (shoulders + hips) / 2
    for hand in data.hands.values():
        hand.data = rotate_about(hand.data, hips, axis, angle)
    print(
        f"upright_shoulders: rotated shoulders, arms and hands {np.degrees(angle):+.1f} deg about the hips"
    )
    return angle


if __name__ == "__main__":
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
    print("upright_shoulders self-check OK")
