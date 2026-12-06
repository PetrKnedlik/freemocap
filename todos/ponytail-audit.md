# Ponytail audit — 2026-12-06

What this repo does: FreeMoCap is a desktop motion-capture app. An Electron/React UI starts a local Python FastAPI server. The server runs cameras, 2D pose detection, calibration and 3D triangulation in real time, and processes saved recordings afterwards ("posthoc"). A Docusaurus site with a download page lives in `freemocap-docs/`.

Load assumed: one user on one machine, but several worker processes, 2–8 cameras at 30+ fps, and posthoc recordings of thousands to tens of thousands of frames.

Method: 10 read-only agents, one per area (API, app/system, pipeline, calibration, triangulation/kinematics, blender/ffmpeg, Electron/build, UI services/store, UI components, tests/deps/docs). Top claims spot-checked by hand (CORS, filter order, pyceres keys, `exec` buffer, blender detect loop).

## Must fix

1. **Any website can control the local server** ([cors.py:5-11](../freemocap/api/middleware/cors.py#L5-L11), [websocket_connect.py:10-12](../freemocap/api/websocket/websocket_connect.py#L10-L12))
   - **What this is:** CORS (the browser rule that says which websites may call a server) allows every origin, with credentials. The websocket accepts every connection.
   - **Problem:** A page the user visits can read any `.parquet`/video via `/playback/parquet?path=…`, list folders, POST `/blender/open` with any `blenderExePath` (the server runs that exe), call `/shutdown`, or open the websocket and watch the live cameras.
   - **Fix:** Set `allow_origins` to the real UI origins (Vite dev URL + the packaged app's origin, check which Origin header Electron sends), drop `allow_credentials`, and reject websocket/HTTP requests whose `Origin` header is set and not in that list.
   - **If we skip it:** Any browser tab can read recordings, launch programs and kill a capture.
- [x] 2. One bad websocket message kills the app — bad/non-object JSON is logged and skipped; `frameNumber` coerced to int.
3. **Recoverable realtime errors kill the whole server** ([realtime_aggregator_node.py:481-516](../freemocap/core/pipeline/realtime/realtime_aggregator_node.py#L481-L516), [camera_node.py:276-280,334-337](../freemocap/core/pipeline/realtime/camera_node.py#L276-L280), [realtime_pipeline.py:135-155](../freemocap/core/pipeline/realtime/realtime_pipeline.py#L135-L155))
   - **What this is:** The aggregator joins one frame from every camera.
   - **Problem:** The camera node only warns on a ring-buffer overwrite (a slow camera process), but the aggregator then raises "WRONG FRAME" → `kill_everything()`. An empty `realtime_camera_ids` list gives `next(iter({}))` → StopIteration → same.
   - **Fix:** Aggregator logs and skips a mismatched frame. `RealtimePipeline.create` raises `ValueError` when the camera list is empty.
   - **If we skip it:** A short stall on a busy PC, or one bad request, closes the app.
- [x] 4. Posthoc hang on short video — VideoNode raises when decoded frames != header count.
- [x] 5. Import overwrites recording — 409 when `synchronized_videos` already has files; test added.
6. **The "Accurate" (pyceres) calibration always crashes** ([initialization.py:258-283](../freemocap/core/tasks/calibration/pyceres_calibration/helpers/initialization.py#L258-L283), [transform_math.py:250-265](../freemocap/core/tasks/calibration/shared/transform_math.py#L250-L265))
   - **What this is:** A second calibration solver the UI lets users pick.
   - **Problem:** Edges are keyed by int `(0,1)` but the spanning tree uses camera-name strings → KeyError on any rig. Past that, 4 `CameraModel(...)` calls miss the required `index` field, and the root is assumed to be camera 0.
   - **Fix:** Either fix the keys, pass `index=`, pass `root=camera_names[0]`; or delete the backend (~1700 lines, config already says "untested") and its UI option.
   - **If we skip it:** Every "Accurate" calibration fails.
- [x] 7. Filter ON discards smoothing — gate runs first, One Euro filters the gated points; held points not measured.
8. **Rigidifier draws joints it never saw, and CoM counts them as real** ([skeleton_rigidifier.py:49,126-137](../freemocap/core/tasks/mocap/rigid_body/skeleton_rigidifier.py#L49))
   - **What this is:** Enforces fixed bone lengths in realtime.
   - **Problem:** A missing child joint is placed along its last direction forever, or along `[0,1,0]` if never seen. A seated user with hidden legs gets horizontal legs; center of mass (CoM) uses them and reports "high" confidence.
   - **Fix:** If no observation and no last direction, `continue`; delete `_FALLBACK_DIRECTION`; drop `_last_direction` after N missed frames.
   - **If we skip it:** Wrong skeleton and CoM shown as trustworthy.
- [x] 9. Telemetry opt-out ignored — `track_event` re-reads the opt-in setting.
- [x] 10. Server via `exec` with 100 MB buffer — now `spawn`, no shell, no buffer.
- [x] 11. Stale `.blend` reported as success — non-zero Blender exit raises and logs output at error.
- [x] 12. Blender/ffmpeg detect loop — `hasDetected` flag for Blender; ffmpeg stops on error.
13. **Download page links break** ([downloads.ts:42,64-71](../freemocap-docs/src/components/download/downloads.ts#L42))
    - **What this is:** The docs site builds download links per version.
    - **Problem:** All CUDA files are sent to R2, but alpha.8 and alpha.16–21 keep them on GitHub → 404. When the GitHub API rate-limits (60/h per IP), it falls back to `2.0.0-alpha.6`, which does not exist, and hides the version picker.
    - **Fix:** Store `asset.browser_download_url` in `enrichDownloadsWithAssets` and prefer it. Add `downloads.ts` to bumpver `file_patterns` so `DEFAULT_VERSION` tracks releases.
    - **If we skip it:** Dead downloads for old versions and on shared networks.

## Should fix

14. **Failed or cancelled run deletes the previous annotated video** ([video_node.py:221-244,484-491](../freemocap/core/pipeline/posthoc/video_node.py#L221-L244))
    - **What this is:** The old annotated file is renamed `.prev` and drawn over.
    - **Problem:** `finally` deletes `.prev` even on error. A mocap run that fails at frame 500 leaves only a half video; the calibration overlay is gone.
    - **Fix:** Delete `.prev` only on success; on error, delete the partial file and rename `.prev` back.
    - **If we skip it:** Annotated videos lost after any crash or cancel.
15. **Processes left running after exit** ([app.py:357-365](../freemocap/app/app.py#L357-L365), [pubsub_relay.py:90-94](../freemocap/pubsub/pubsub_relay.py#L90-L94), [check_main_processs_heartbeat.py:10-11](../freemocap/utilities/check_main_processs_heartbeat.py#L10-L11))
    - **What this is:** Shutdown only sets the kill flag; `FreemocapApplication.close()` has no caller. Nothing watches the Electron parent.
    - **Problem:** Running the pip `freemocap` script and pressing Ctrl+C hangs on the non-daemon relay thread. An Electron crash leaves the server holding cameras and port 53117; child workers wait 300 s before exiting.
    - **Fix:** Call `get_freemocap_app().close()` in lifespan shutdown (delete the duplicate `close_pipelines`). Pass `FREEMOCAP_PARENT_PID` and exit when it dies. Lower the heartbeat timeout to ~15 s.
    - **If we skip it:** Locked cameras until the user kills processes by hand.
16. **UI ignores the port the server actually bound** ([python-server.ts:84-88](../freemocap-ui/electron/main/services/python-server.ts#L84-L88), [useServerPanel.ts:186,194,234,239](../freemocap-ui/src/components/control-panels/server-connection/useServerPanel.ts#L186))
    - **What this is:** `start()` parses `FREEMOCAP_PORT=n` and returns it.
    - **Problem:** The renderer drops the value. If 53117 is taken (e.g. by finding 15's orphan), Python binds 53118 and the UI talks to the orphan or fails.
    - **Fix:** `const port = await api.pythonServer.start.mutate(...); updateServerConnection(host, port)` at the 4 call sites.
    - **If we skip it:** Port discovery does nothing.
17. **Recording names with a dot resolve to the wrong folder** ([mocap_router.py:41,85](../freemocap/api/http/mocap/mocap_router.py#L41), [calibration_router.py:60](../freemocap/api/http/calibration/calibration_router.py#L60), [blender_router.py:70](../freemocap/api/http/blender/blender_router.py#L70))
    - **What this is:** The recording name is taken as `Path(dir).stem`.
    - **Problem:** Tag `v1.2` → folder `…_v1.2`, name `…_v1`. Processing fails or targets another folder; export writes `…_v1.blend`.
    - **Fix:** `.stem` → `.name` on those 4 lines.
    - **If we skip it:** Wrong or missing outputs for any dotted name.
18. **Six UI strings show raw key names** (`CameraHeaderActions.tsx:60,89,97`, `DelayRecordingStartControl.tsx:33`, `RecordingControlPanel.tsx:154`, `FramerateStatisticsView.tsx:209`, `FrameRateViewer.tsx:62`, `RecordingBrowser.tsx:373,377`)
    - **What this is:** `t()` calls for `stopRecordingFirst`, `StartAfter`, `connectCamerasToRecord`, `Recent`, `statisticsView`, `hideFilter`.
    - **Problem:** None exist in any locale, English included; users see "stopRecordingFirst" as a tooltip.
    - **Fix:** Add the 6 keys to `en-english.json` (or point at existing keys like `recent`).
    - **If we skip it:** Visible identifiers in the UI, in every language.
19. **CI goes green when no real tests ran** ([e2e-tests.yml:65](../.github/workflows/e2e-tests.yml#L65), [conftest.py:211-224](../freemocap/tests/pipelines/conftest.py#L211-L224))
    - **What this is:** e2e pipeline tests download a sample recording and skip if it fails.
    - **Problem:** A broken sample URL skips every calibration/mocap test and the job passes. Calibration save, CoM with missing segments, pyceres, websocket server and playback router have no test at all.
    - **Fix:** Run `pytest freemocap/tests/pipelines -m "e2e or slow" -k "not sample_data" --fail-on-skip`. Add one test: pyceres on synthetic 2-camera data (would have caught finding 6).
    - **If we skip it:** The only real coverage can silently stop running.
20. **~5,000 lines of dead code and 11 unused dependencies** (lean; all grepped across the whole tree incl. tests, UI, spec)
    - **What this is / problem:** Code with no callers that still has to be read and kept building:
      - UI components (~1,900): `ResizableCameraView`, `PresetPicker`, `CameraConfigTreeSection`, `CameraConfigTreeViewHeader`, `CameraGroupTreeItem`, `CameraSummary`, `CameraConfigFramerate`, `MocapTaskTreeItem`, `RealtimePipelineConnectionStatus`, `RecordingHeaderButton`, `RecordingInfoPanel` (near-copy of `ProcessMocapPanel`), `RecordingSummary`, `mocap-3dreconstruction-settings`, `PipelineProgressBar`, `PipelineProgressPanel`, `ui-components/Header`, `TabbedContent`; 7 unused icons.
      - Electron (~1,000): `dependency-manager.ts`, `system-scanner.ts`, `app-menu.ts`; unreachable update download/install path.
      - `freemocap/utilities` (~530): 14 modules, 3 of which import missing modules; `wait_functions.py` (use skellycam's).
      - Blender/viz (~460): `blender_trajectory_loader.py` (hardcoded `C:\Users\jonma\…`), `get_numpy_path.py`, unused helpers.
      - Calibration (~300): `compare_calibration_results` & co., unread `charuco_observations.json`/`charuco_3d_xyz.npy` writes (plus an extra triangulation pass), anipose copies of shared helpers.
      - Playback router (~250): `/viewer` (404s, file missing), `/parquet?path=`, `/timestamps`, `/videos/{id}/timestamps`, `/tracker-schema`, `/shutdown`; `/bundle` copies 3 helpers.
      - Pipeline/kinematics (~350): `video_group_helper` extras, empty ABC stubs, `StreamingKinematics` whose update is commented out, per-frame `body_proportion_monitor` result discarded, `OneEuroFilter3D`, `utilities/geometry`, duplicate XCoM.
      - Dead test tooling (~110): `noxfile.py`, 7 poe tasks and TESTING.md sections pointing at deleted test files / missing `npm test`.
      - Dependencies: npm `@dnd-kit/core|modifiers|sortable|utilities`, `@monaco-editor/react`, `electron-devtools-installer`; docs `@mermaid-js/layout-elk`; Python `libsass`, `scikit-learn`, `numpydantic`, `tomli-w`. Root `package-lock.json` is an empty accident.
    - **Fix:** Delete. Re-grep after the first pass (deleting may orphan more). Also add the missing `toml` dependency (imported in 3 files, only arrives via skellyforge) and `i18next` (imported, only present as a peer), and move `scipy-stubs` to dev.
    - **If we skip it:** Slower reviews, bigger installers (electron-builder ships unused deps), and three modules that crash on import.

## Left out (smaller, 30)

One line each, for later triage:
- CoM not divided by used mass → biased CoM when a segment is missing ([center_of_mass.py:234-281](../freemocap/core/tasks/mocap/center_of_mass.py#L234-L281)).
- Posthoc completion check `all(...)` per message is O(frames²) ([posthoc_aggregation_node.py:414-421](../freemocap/core/pipeline/posthoc/posthoc_aggregation_node.py#L414-L421)).
- Re-enabling skeleton/detector swap runs inference on all cameras, not the realtime subset ([realtime_pipeline.py:342,369](../freemocap/core/pipeline/realtime/realtime_pipeline.py#L342)).
- 2D keypoint filter settings do nothing in default centralized mode (near-copy of camera_node.py:293-321).
- Posthoc always writes RTMPose tracker schema, even for MediaPipe ([posthoc_mocap_task.py:143](../freemocap/core/tasks/mocap/posthoc_mocap_task.py#L143)).
- `logger.info` per realtime frame in triangulator ([triangulator.py:244](../freemocap/core/tasks/triangulation/triangulator.py#L244)).
- Partially visible points triangulated one by one in Python; group by visibility mask ([triangulator.py:280-300](../freemocap/core/tasks/triangulation/triangulator.py#L280-L300)).
- Blocking cv2/`copy2` inside `async def` import/sync handlers freezes the stream (mocap_router.py:240-387) → make them plain `def`.
- `stream_url` built without URL-encoding → `+`, `#`, `&` in paths break playback (playback_router.py:220,555,948).
- Middleware logs elapsed time from `time.time() - perf_counter()` ([add_middleware.py:83](../freemocap/api/middleware/add_middleware.py#L83)).
- Blender: addon install ignores return code; `None` Blender path → TypeError 500; strict UTF-8 decode of Blender output.
- Blender export refused when both rtmpose and mediapipe outputs exist (recording_status.py:37-40,111-122).
- Playback fps/duration: ns timestamps treated as ms unless > 11 days (playback_router.py:315-319).
- `/shutdown` uses SIGTERM → hard kill on Windows (delete per finding 20).
- Frontend log queue drops newest when full (log_queue_consumer.py:55-58).
- Calibration: post-save steps fail an already-saved calibration on custom board sizes (posthoc_calibration_task.py:323-351).
- Calibration: failed ground-plane alignment not reported to user.
- Calibration: health check slow, runs after save, ignores distortion (compare_calibrations.py:87-163).
- Calibration: isolated camera gives a TypeError instead of a clear message (transform_math.py:255-261).
- Calibration/TOML written in place, not tmp+`os.replace` (toml_mixin.py:46-50).
- `_create_board` drops aruco dictionary → saved TOML records the wrong board metadata.
- Thunk error helper calls `json()` then `text()` on the same body (thunk-helpers.ts:13-23).
- Mocap `isLoading` stuck true after server disconnect (mocap-slice.ts:512-515).
- Websocket client backoff/FAILED state unreachable; `isFailed` always false (websocket-connection.ts).
- Keypoint binary parser misreads floats when a point name is empty (keypoints-binary-parser.ts:104-148).
- Update banner offers any different version, including older ones (api.ts:480-486) → `isUpdateAvailable`.
- CUDA build ships without CUDA libs if `collect_all` fails (freemocap.spec:123-141).
- CI installs full CUDA stack on GPU-less runners (test.yml:62, e2e-tests.yml:62).
- `CameraView` memo ignores `cameraIndex`; canvas worker not terminated on unmount; "Fit camera" averages with all past fits.
- Framerate charts reset zoom on parent re-render (inline `margin` object); playback reaches frame -1 with 0 frames.

## Summary

Verdict: Fix 1–3 first (any web page or one bad message can drive or kill the server), then the data-loss items 4, 5, 14.

Lean: -5,000 lines, -11 dependencies possible.

Not checked:
- skellycam, skellytracker, skellyforge are not installed locally, so these were not verified: ring-buffer size, heartbeat clock, skellycam timestamp units and JPEG header sizes, `Observation.to_keypoints()` NaN handling.
- Nothing was run: no pytest, no app, no `node_modules` (electron-updater fields unverified).
- Read lightly: tutorial, log terminal, most control panels, viewport3d frame loops, pyceres solver/cost functions, most workflow bodies, `freemocap_blender_addon`.
