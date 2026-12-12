import logging
import shutil
from pathlib import Path

import cv2

from skellycam.core.recorders.videos.parse_video_filename import (
    ParsedVideoFilename,
    VIDEO_EXTENSIONS,
)

logger = logging.getLogger(__name__)

OV580_FRAME_SIZE = (3448, 808)
OV580_LENS_SIZE = (1280, 800)
OV580_LENS_X = {"L": 48, "R": 1328}
RAW_FOLDER_NAME = "stereo_raw"


def split_stereo_videos(recording_path: str | Path) -> list[Path]:
    recording_path = Path(recording_path)
    videos_folder = recording_path / "synchronized_videos"
    timestamps_folder = videos_folder / "timestamps" / "camera_timestamps"
    videos = sorted(
        p
        for p in videos_folder.glob("*")
        if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS
    )
    next_index = 1 + max(
        (ParsedVideoFilename.from_path(p).camera_index for p in videos), default=-1
    )
    written: list[Path] = []
    for video in videos:
        cap = cv2.VideoCapture(str(video))
        size = (
            int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
            int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        )
        if size != OV580_FRAME_SIZE:
            cap.release()
            continue
        parsed = ParsedVideoFilename.from_path(video)
        fps = cap.get(cv2.CAP_PROP_FPS)
        fourcc = int(cap.get(cv2.CAP_PROP_FOURCC))
        outputs = {}
        for side, index in (("L", parsed.camera_index), ("R", next_index)):
            out_path = (
                videos_folder
                / f"{parsed.recording_name}.id-{parsed.camera_id}{side}.idx-{index}{video.suffix}"
            )
            outputs[side] = (
                out_path,
                cv2.VideoWriter(str(out_path), fourcc, fps, OV580_LENS_SIZE),
            )
        next_index += 1
        if not all(writer.isOpened() for _, writer in outputs.values()):
            cap.release()
            for _, writer in outputs.values():
                writer.release()
            logger.error(f"Can't write split videos for {video.name}, left as is")
            continue
        w, h = OV580_LENS_SIZE
        expected = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        out_paths = [p for p, _ in outputs.values()]
        raw_folder = videos_folder / RAW_FOLDER_NAME
        csv = (
            timestamps_folder
            / f"{parsed.recording_name}.camera{parsed.camera_id}.timestamps.csv"
        )
        side_csvs = [
            timestamps_folder
            / f"{parsed.recording_name}.camera{parsed.camera_id}{side}.timestamps.csv"
            for side in outputs
        ]
        frames = 0
        try:
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                for side, (_, writer) in outputs.items():
                    x = OV580_LENS_X[side]
                    writer.write(frame[:h, x : x + w])
                frames += 1
            cap.release()
            for _, writer in outputs.values():
                writer.release()
            if frames != expected:
                for path in out_paths:
                    path.unlink(missing_ok=True)
                logger.error(
                    f"Read {frames} of {expected} frames from {video.name}, left as is"
                )
                continue
            raw_folder.mkdir(exist_ok=True)
            shutil.move(str(video), raw_folder / video.name)
            if csv.exists():
                for side_csv in side_csvs:
                    shutil.copy2(csv, side_csv)
                shutil.move(str(csv), raw_folder / csv.name)
        except Exception:
            cap.release()
            for _, writer in outputs.values():
                writer.release()
            for path in out_paths + side_csvs:
                path.unlink(missing_ok=True)
            if not video.exists() and (raw_folder / video.name).exists():
                shutil.move(str(raw_folder / video.name), video)
            raise
        written += out_paths
        logger.info(
            f"Split stereo video {video.name} ({frames} frames) into {[p.name for p in out_paths]}"
        )
    return written


if __name__ == "__main__":
    import sys

    for p in split_stereo_videos(sys.argv[1]):
        print(p)
