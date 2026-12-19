# Ponytail audit — 2026-12-19

What this repo does: FreeMoCap is a desktop motion-capture app. An Electron/React window starts a local Python FastAPI server. The server runs cameras, 2D pose detection, calibration and 3D triangulation live, and processes saved recordings afterwards. Newer features: Blender export with clips, recording notes and a choice of which video to keep in the .blend.

Load assumed: one user on one PC, 2–8 cameras at 30+ fps, several worker processes, recordings of thousands to tens of thousands of frames.

Method: I re-checked every open item from [ponytail-audit.md](ponytail-audit.md) (Dec 6) against the code. I read everything new since then: notes, clips, reference video, the request guard, import and sync. I ran the fast test suite: 132 passed (`PYTHONUTF8=1`, not e2e, not slow). Fixed since Dec 6: the pyceres "Accurate" calibration crash (old #6). The 6 unused utility modules named in old #20 are deleted, and `noxfile.py` is gone.

## Must fix

1. **One late camera frame closes the whole app** ([realtime_aggregator_node.py:542-548,930](../freemocap/core/pipeline/realtime/realtime_aggregator_node.py#L542-L548))
   - **What this is:** The aggregator joins one frame from every camera into one 3D frame.
   - **Problem:** If a camera process falls behind, its ring buffer (a fixed-size frame queue) overwrites old frames, and the camera node only logs a warning. The aggregator then gets the wrong frame number and raises "WRONG FRAME", and the `except` calls `ipc.kill_everything()`.
   - **Fix:** Log the mismatch, drop that output (`continue`), and wait for the right frame. Do not raise.
   - **If we skip it:** A short CPU stall during a live session closes the server and every camera.
2. **A failed or cancelled processing run deletes the old annotated video** ([video_node.py:256-260,528-529](../freemocap/core/pipeline/posthoc/video_node.py#L256-L260))
   - **What this is:** Before drawing new overlays, the old annotated video is renamed to `.prev` and used as the background.
   - **Problem:** The `finally` block deletes `.prev` even when the run failed. If a mocap run crashes at frame 500, you are left with half a video and the calibration overlay is gone for good.
   - **Fix:** Delete `.prev` only on success. On error, delete the partial file and rename `.prev` back.
   - **If we skip it:** Any crash or cancel loses earlier annotated videos.
3. **Skeleton shows joints it never saw, and center of mass trusts them** ([skeleton_rigidifier.py:52,137-138](../freemocap/core/tasks/mocap/rigid_body/skeleton_rigidifier.py#L137-L138))
   - **What this is:** The rigidifier keeps bone lengths fixed in realtime.
   - **Problem:** A joint with no observation is placed along its last direction forever, or straight along `[0,1,0]` if it was never seen. A seated user with hidden legs gets fake legs, and center of mass (CoM) uses them at full confidence.
   - **Fix:** If there is no observation and no last direction, `continue`. Delete `_FALLBACK_DIRECTION`. Forget the last direction after about 15 missed frames.
   - **If we skip it:** A wrong skeleton and wrong CoM, shown as trustworthy.
4. **Server and workers keep running after the app closes** ([app.py:391-397](../freemocap/app/app.py#L391-L397), [check_main_processs_heartbeat.py:11](../freemocap/utilities/check_main_processs_heartbeat.py#L11))
   - **What this is:** At shutdown the server only sets a kill flag. `FreemocapApplication.close()` is never called, and nothing watches whether Electron is still alive.
   - **Problem:** If Electron crashes, the server keeps the cameras and port 53117. Workers wait 300 s before they notice.
   - **Fix:** Call `get_freemocap_app().close()` in the lifespan shutdown. Electron passes its PID, and the server exits when that process dies. Lower the heartbeat timeout to about 15 s.
   - **If we skip it:** Cameras stay locked until the user kills the processes by hand. This also triggers #5.

## Should fix

- [x] 5. UI ignores bound port — `useServerPanel.ts` passes the port from `pythonServer.start` to `updateServerConnection`.
- [x] 6. Dot in recording name — `.stem` → `.name` in mocap_router (2) and calibration_router.
- [x] 7. Failed import blocks retry — `import_videos` rmtrees `synchronized_videos` on failure; test added.
- [x] 8. Blocking copies — `check_video_sync`, `synchronize_videos`, `import_videos` are plain `def`.
- [x] 9. Missing i18n keys — 6 keys added to `en-english.json`.
10. **No CI, and the newest risky code has no test** (there is no `.github/` folder; `freemocap/core/tasks/calibration/pyceres_calibration/`)
    - **What this is:** CI (automatic test runs on each push) is gone from this fork. The 132 fast tests only run when someone runs them by hand.
    - **Problem:** The pyceres "Accurate" calibration crashed on every rig until recently, and it still has no test. Nothing would catch it breaking again.
    - **Fix:** Add one test: pyceres on synthetic 2-camera data, then check the reprojection error. Run the fast suite before each commit, for example as a pre-commit hook (there is already a `.pre-commit-config.yaml`).
    - **If we skip it:** Regressions are found by users.
11. **Download page default version does not exist** ([downloads.ts:42](../freemocap-docs/src/components/download/downloads.ts#L42))
    - **What this is:** The fallback used when the GitHub API rate-limits (60 calls per hour per IP).
    - **Problem:** It falls back to `2.0.0-alpha.6`, which was never released, so the links are dead. Some old CUDA files are on GitHub, not R2 (the cloud storage the page builds links for).
    - **Fix:** Set it to the current version and add it to bumpver `file_patterns`. Prefer `asset.browser_download_url` (the type already has this field).
    - **If we skip it:** Dead download links on shared networks.
12. **Dead code and unused dependencies (lean)**
    - **What this is:** Code and packages with no users. I grepped the whole tree for each one.
    - **Problem:**
      - UI components with no import outside their own file (10): `ResizableCameraView`, `PresetPicker`, `CameraConfigTreeSection`, `CameraConfigTreeViewHeader`, `CameraGroupTreeItem`, `CameraSummary`, `CameraConfigFramerate`, `MocapTaskTreeItem`, `PipelineProgressPanel`, `TabbedContent`.
      - Utilities with no caller (4): `get_process_name`, `kill_event_exception`, `remove_empty_directories`, `save_dictionary_to_json`.
      - Unused packages: npm `@dnd-kit/*` (4), `@monaco-editor/react`, `electron-devtools-installer`; Python `libsass`, `scikit-learn`, `numpydantic`, `tomli-w` (0 imports).
      - The root `package-lock.json` (94 bytes) is an accident.
    - **Fix:** Delete them, then grep again, because deleting can orphan more code.
    - **If we skip it:** A bigger installer, and more code to read.

## Nice to have

- [x] 13. Per-frame log — outlier-rejection log is `logger.debug`.
- [x] 14. Clip save race — `save_clips` writes under a module `_save_lock`.

Left out: 28 smaller items. They are the "Left out" list in [ponytail-audit.md](ponytail-audit.md) (CoM mass weighting, O(frames²) completion check, URL-encoding of `stream_url`, and others), still open as written there.

## Summary

Verdict: Fix 1 and 2 first: one stalls the whole live session, the other destroys data. Then 4 and 5 together, since an orphan server plus an ignored port is how users get "stuck" sessions.

Lean: about -2,000 lines and -10 dependencies possible.

Not checked:
- skellycam, skellytracker, skellyforge and skelly_synchronize internals: ring-buffer size, and whether sync output names always start with `synced_`.
- The e2e/slow tests, the app itself and the UI build (`node_modules` is not installed).
- Read lightly: viewport3d, the tutorial, most control panels, the pyceres solver math, and the `freemocap_blender_addon` and `bake_rig_action` internals.
