from unittest.mock import patch

import cv2
import numpy as np
import pytest

from freemocap.utilities.split_stereo_videos import (
    OV580_FRAME_SIZE,
    OV580_LENS_SIZE,
    RAW_FOLDER_NAME,
    split_stereo_videos,
)


def _stereo_take(tmp_path):
    videos = tmp_path / "synchronized_videos"
    timestamps = videos / "timestamps" / "camera_timestamps"
    timestamps.mkdir(parents=True)
    source = videos / "take.id-ps.idx-0.mp4"
    writer = cv2.VideoWriter(
        str(source), cv2.VideoWriter_fourcc(*"mp4v"), 30, OV580_FRAME_SIZE
    )
    for _ in range(5):
        writer.write(np.zeros((OV580_FRAME_SIZE[1], OV580_FRAME_SIZE[0], 3), np.uint8))
    writer.release()
    (timestamps / "take.cameraps.timestamps.csv").write_text("frame,timestamp\n0,0\n")
    return videos, timestamps, source


def _assert_untouched(videos, timestamps, source):
    assert source.exists()
    assert (timestamps / "take.cameraps.timestamps.csv").exists()
    assert not list(videos.glob("*psL*")) and not list(videos.glob("*psR*"))
    assert not list(timestamps.glob("*psL*")) and not list(timestamps.glob("*psR*"))
    assert not (videos / RAW_FOLDER_NAME / source.name).exists()


def test_split_stereo_videos(tmp_path):
    videos, timestamps, source = _stereo_take(tmp_path)

    written = split_stereo_videos(tmp_path)

    assert sorted(p.name for p in written) == [
        "take.id-psL.idx-0.mp4",
        "take.id-psR.idx-1.mp4",
    ]
    for path in written:
        cap = cv2.VideoCapture(str(path))
        size = (
            int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
            int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        )
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        cap.release()
        assert size == OV580_LENS_SIZE
        assert frames == 5
    assert (timestamps / "take.camerapsL.timestamps.csv").exists()
    assert (timestamps / "take.camerapsR.timestamps.csv").exists()
    assert (videos / RAW_FOLDER_NAME / source.name).exists()
    assert (videos / RAW_FOLDER_NAME / "take.cameraps.timestamps.csv").exists()
    assert not source.exists()


def test_short_read_keeps_original(tmp_path):
    videos, timestamps, source = _stereo_take(tmp_path)
    real_read = cv2.VideoCapture.read
    reads = iter(range(10))

    def short_read(cap):
        return real_read(cap) if next(reads) < 3 else (False, None)

    with patch.object(cv2.VideoCapture, "read", short_read):
        assert split_stereo_videos(tmp_path) == []
    _assert_untouched(videos, timestamps, source)


def test_failed_move_rolls_back(tmp_path):
    videos, timestamps, source = _stereo_take(tmp_path)
    real_move = __import__("shutil").move

    def move(src, dst):
        if str(src).endswith(".csv"):
            raise PermissionError("locked")
        return real_move(src, dst)

    with patch("freemocap.utilities.split_stereo_videos.shutil.move", move):
        with pytest.raises(PermissionError):
            split_stereo_videos(tmp_path)
    _assert_untouched(videos, timestamps, source)
