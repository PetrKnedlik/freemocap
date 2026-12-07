from pathlib import Path

import skellytracker.core.detectors.keypoint_detectors.mediapipe.mediapipe_model_manager as mediapipe_model_manager
import skellytracker.core.sessions.model_registry as model_registry
import skellytracker.core.sessions.ort_session_utils as ort_session_utils

from freemocap.system.default_paths import get_default_freemocap_base_folder_path

MODELS_DIR = Path(get_default_freemocap_base_folder_path()) / "models"

model_registry.DEFAULT_CACHE_DIR = MODELS_DIR / "skellytracker"
mediapipe_model_manager.CACHE_DIR = MODELS_DIR / "mediapipe"
ort_session_utils._default_engine_cache_dir = lambda: MODELS_DIR / "trt_engines"
