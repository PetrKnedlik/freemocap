import numpy as np

FEET = ["right_heel", "left_heel", "right_foot_index", "left_foot_index"]


def _unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)


def leveling_transform(
    feet: np.ndarray, head: np.ndarray, left_hip: np.ndarray, right_hip: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    feet_center = feet.mean(axis=1)
    moving = np.r_[True, np.linalg.norm(np.diff(feet_center, axis=0), axis=1) > 1e-6]
    valid = moving & np.isfinite(feet_center).all(1) & np.isfinite(head).all(1)
    valid &= np.isfinite(left_hip).all(1) & np.isfinite(right_hip).all(1)
    if not valid.any():
        raise ValueError("No frames with feet, head and hips to level the skeleton")

    ups = head[valid] - feet_center[valid]
    z_hat = _unit(np.median(ups / np.linalg.norm(ups, axis=1, keepdims=True), axis=0))
    left = np.median(left_hip[valid] - right_hip[valid], axis=0)
    x_hat = _unit(left - (left @ z_hat) * z_hat)
    y_hat = np.cross(z_hat, x_hat)
    return np.median(feet_center[valid], axis=0), np.array([x_hat, y_hat, z_hat])


def put_skeleton_on_ground_robust(handler) -> None:
    feet = np.stack(
        list(handler.get_trajectories(trajectory_names=FEET).values()), axis=1
    )
    center, rotation = leveling_transform(
        feet,
        handler.get_trajectory("head_center"),
        handler.get_trajectory("left_hip"),
        handler.get_trajectory("right_hip"),
    )
    handler.translate(translation=-center)
    handler.mark_processing_stage(
        "translated_to_origin", metadata={"original_origin_reference": center.tolist()}
    )
    handler.rotate(rotation=rotation)
    handler.mark_processing_stage(
        name="rotated_to_inertial_reference_frame",
        metadata={"rotation_matrix": rotation.tolist()},
    )
    print(
        f"Leveled skeleton over all frames: origin {center}, rotation {rotation.tolist()}"
    )


if __name__ == "__main__":
    rng = np.random.default_rng(0)
    n = 200
    tilt = np.array(
        [[1, 0, 0], [0, np.cos(0.4), -np.sin(0.4)], [0, np.sin(0.4), np.cos(0.4)]]
    )
    feet = rng.normal(0, 20, (n, 4, 3)) @ tilt.T
    head = np.tile(tilt @ [0, 0, 1700.0], (n, 1)) + rng.normal(0, 20, (n, 3))
    left_hip = np.tile(tilt @ [100, 0, 900.0], (n, 1))
    right_hip = np.tile(tilt @ [-100, 0, 900.0], (n, 1))
    feet[:60] = feet[0]
    head[:60] = [5000, -3000, -800]
    _, rotation = leveling_transform(feet, head, left_hip, right_hip)
    up = rotation @ (head[100] - feet[100].mean(0))
    assert up[2] > 0.99 * np.linalg.norm(up), up
    assert np.allclose(rotation @ rotation.T, np.eye(3)) and np.isclose(
        np.linalg.det(rotation), 1
    )
    print("level_skeleton self-check OK")
