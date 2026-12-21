# Ponytail audit — 2026-12-21 (trim the fork)

What this repo does: FreeMoCap desktop app (Electron/React UI + local FastAPI server). This fork's job: calibrate live with ChArUco, record, track posthoc with RTMPose on CUDA, export an editable rig to Blender.

Load assumed: one user, one PC, 2–8 cameras. Question asked: what to cut from upstream so the app is leaner and faster.

## Must fix

- [x] 1. Updater — removed (electron-updater, publish block, handler, banner, menu item, update procedures).
- [x] 2. Telemetry — removed backend client/router, Electron config + toggles, tour events; skellypings stays installed only as a skellycam dependency.

## Should fix

3. **Runtime type checks on every function call** (`freemocap/__init__.py:15-17`)
   - **What this is:** `beartype_this_package()` wraps every function in the package with a type check (beartype = runtime type checker).
   - **Problem:** It runs in every worker process, including per-frame code in camera nodes, aggregator and triangulation. It costs time on each call and on each import in spawned processes. Not measured here.
   - **Fix:** Delete the two lines. Turn it on only in tests (`conftest.py`), where it catches wrong types.
   - **If we skip it:** Every frame pays for checks that only help during development.
4. **Video import and audio/flash sync** (`api/http/mocap/mocap_router.py:263-433`, `core/pipeline/posthoc/sync_job*.py`, `core/ffmpeg/`, `api/http/ffmpeg/`, `ImportVideosModal.tsx`)
   - **What this is:** Imports outside videos and syncs them by sound or a light flash.
   - **Problem:** You record with skellycam, which saves frames already synced. This is the only user of `skelly_synchronize`, `librosa`, `numba` and `llvmlite` (about 115 MB of the bundle) and of ffmpeg.
   - **Fix:** Delete the 3 routes, sync job + manager, ffmpeg check + router, the import modal and its UI entry points. Drop `skelly_synchronize` and the direct `numba` dep.
   - **If we skip it:** A bigger installer and slower startup for a feature you don't use.
5. **pyceres calibration solver** (`core/tasks/calibration/pyceres_calibration/`, ~1,720 lines)
   - **What this is:** A second calibration solver. Default is anipose; the config itself calls pyceres "untested".
   - **Problem:** You calibrate with anipose. pyceres has no test and crashed on every rig until recently.
   - **Fix:** Delete the folder, the `solver_method` field, the `pyceres` dependency group and the UI choice.
   - **If we skip it:** 1,700 lines to keep working, and a menu option that can break a calibration.
6. **Live 3D extras after triangulation** (`core/tasks/mocap/rigid_body/`, `realtime_filtering/`, `center_of_mass.py`, `core/kinematics/`, `realtime_keypoint_filter.py`; ~2,200 lines + ~650 test lines)
   - **What this is:** Live smoothing, fixed bone lengths, center of mass and inertia, run each frame in the aggregator.
   - **Problem:** Your output is the posthoc Blender rig; live skeleton stays off after calibration. None of this reaches the .blend. The rigidifier still has the "fake legs" bug (`skeleton_rigidifier.py:52,138`).
   - **Fix:** Keep live charuco + triangulation for a quick look. Delete the rest and their branches in `realtime_aggregator_node.py`.
   - **If we skip it:** Largest block of unused code, plus an open bug in it.
7. **Tutorial tour and Welcome screen** (`freemocap-ui/src/components/tutorial/` 952 lines, `WelcomeModal.tsx` 204, `languages/`)
   - **What this is:** Guided tour for new users, mounted in `AppContent.tsx:15,43-52`.
   - **Problem:** Onboarding is already off in this fork; the tour code still loads and wraps the whole app.
   - **Fix:** Delete `tutorial/`, `WelcomeModal`, the provider in `AppContent.tsx` and the `useTutorial` uses in `BasePanelLayout.tsx`.
   - **If we skip it:** ~1,200 lines that only show in edge cases.
8. **MediaPipe detector** (only if you never use it)
   - **What this is:** Second 2D detector (CPU, 14 fps vs RTMW 92+ fps on CUDA).
   - **Problem:** RTMPose already writes the MediaPipe-layout files the Blender addon reads, so the addon does not need the MediaPipe detector.
   - **Fix:** Remove the detector option and the `mediapipe` override; keep `rtmpose_to_mediapipe.py` and the layout definitions.
   - **If we skip it:** 27 MB of bundle and a slow path someone can pick by mistake.
9. **Build-only deps installed at runtime** (`pyproject.toml:8-14`)
   - **What this is:** `pyinstaller`, `scipy-stubs`, `requests` are runtime deps.
   - **Problem:** pyinstaller is a build tool, scipy-stubs only type hints, `requests` only used in `tests/pipelines/conftest.py:23`.
   - **Fix:** Move all three to the `dev` group.
   - **If we skip it:** Heavier install, more to resolve on each `uv sync`.
- [x] 10. Dead Blender loader — deleted `core/viz/blender/` and its pyright ignore entry.
11. **Docs website in the app repo** (`freemocap-docs/`, ~28,000 lines)
    - **What this is:** Upstream's Docusaurus site.
    - **Problem:** The fork does not publish it. It also carries the dead-download-link issue from the 12-19 audit (#11).
    - **Fix:** Delete the folder and its bumpver comment.
    - **If we skip it:** A large folder to grep through and keep in sync.

## Nice to have

- [x] 12. Languages — English only: deleted 40 locales, LanguageSwitcher + flags, locale slice, language menu; dropped country-flag-icons and i18next-browser-languagedetector.

## Summary

Verdict: Remove the updater (1) and telemetry (2) first. Then cut 4–6, which also closes open bugs from the 12-19 audit (#3, #10). Must-fix 1, 2 and 4 from the 12-19 audit are still open.

Lean: about -7,500 lines of code (+ -28,000 docs lines), -8 dependencies possible (skellypings, electron-updater, skelly_synchronize→librosa/numba/llvmlite, pyceres, mediapipe, country-flag-icons) and 3 moved to dev.

Not checked: speed gain from removing beartype (not measured); skellycam/skellytracker internals; the PyInstaller spec's exclude list; the UI build.
