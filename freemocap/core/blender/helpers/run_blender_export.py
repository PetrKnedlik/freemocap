import json
import sys
import traceback


def open_action_editor_below_view() -> None:
    import bpy

    windows = bpy.data.window_managers[0].windows
    if not windows:
        return
    window = windows[0]
    screen = window.screen
    views = [a for a in screen.areas if a.type == "VIEW_3D"]
    if not views:
        return
    main = max(views, key=lambda a: a.width * a.height)
    before = set(screen.areas[:])
    with bpy.context.temp_override(window=window, screen=screen, area=main):
        bpy.ops.screen.area_split(direction="HORIZONTAL", factor=0.5)
    new = next(a for a in screen.areas if a not in before)
    new.type = "DOPESHEET_EDITOR"
    new.spaces.active.mode = "ACTION"


def run_blender_export(
    site_packages_path: str,
    recording_path_input: str,
    blender_file_save_path_input: str,
    blender_export_config_input: dict | None = None,
):
    # Inject the freemocap venv's site-packages so freemocap_blender_addon is importable
    # without needing to install the addon into Blender
    if site_packages_path not in sys.path:
        sys.path.insert(0, site_packages_path)

    # Blender's addons directory may contain a stale/broken `freemocap_blender_addon`
    # that Blender preloads as a namespace package, hijacking the name and causing
    # `from freemocap_blender_addon.main import ...` to fail silently. Evict any
    # preloaded copy and strip the addons path so our venv copy wins the import.
    for mod_name in [
        m
        for m in list(sys.modules)
        if m == "freemocap_blender_addon" or m.startswith("freemocap_blender_addon.")
    ]:
        print(f"Evicting preloaded module from sys.modules: {mod_name}")
        del sys.modules[mod_name]
    sys.path[:] = [
        p
        for p in sys.path
        if "Blender Foundation" not in p or "addons" not in p.replace("\\", "/")
    ]

    print(f"sys.path[0:3] = {sys.path[0:3]}")
    from freemocap_blender_addon.main import ajc27_run_as_main_function

    print(
        f"Imported ajc27_run_as_main_function from: {ajc27_run_as_main_function.__module__}"
    )

    import freemocap_blender_addon.data_models.parameter_models.load_parameters_config as addon_config
    import freemocap_blender_addon.core_functions.main_controller as addon_main_controller
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).parent))
    from level_skeleton import put_skeleton_on_ground_robust
    from upright_shoulders import upright_shoulders
    from even_timing import (
        TARGET_FPS,
        frame_times,
        resample_handler,
        retime_videos,
        smooth_body,
        to_even_frame,
    )

    addon_main_controller.put_skeleton_on_ground = put_skeleton_on_ground_robust
    addon_main_controller.MainController.attach_rigid_body_mesh_to_rig = lambda self: (
        None
    )

    times = frame_times(recording_path_input)
    load_original = addon_main_controller.MainController.load_freemocap_data
    resampled = []

    def load_on_even_timing(self):
        load_original(self)
        handler = self.freemocap_data_handler
        if times is None or len(times) != handler.number_of_frames:
            print(
                f"No frame timestamps matching {handler.number_of_frames} frames; keeping the raw frame timing"
            )
        else:
            frame_count = resample_handler(handler, times)
            resampled.append(frame_count)
            addon_main_controller.set_start_end_frame(number_of_frames=frame_count)
            addon_main_controller.set_scene_framerate(TARGET_FPS)
            self.config.reduce_shakiness.recording_fps = TARGET_FPS
            for clip in rig_action_input.get("clips", []):
                clip["start"] = to_even_frame(clip["start"], times)
                clip["end"] = to_even_frame(clip["end"], times)
            print(
                f"Resampled {len(times)} captured frames to {frame_count} frames at {TARGET_FPS} fps"
            )
        fps = self.config.reduce_shakiness.recording_fps
        smooth_body(handler, fps)
        upright_shoulders(handler)
        handler.mark_processing_stage("original_from_file")

    addon_main_controller.MainController.load_freemocap_data = load_on_even_timing

    blender_export_config_input = dict(blender_export_config_input or {})
    rig_action_input = blender_export_config_input.pop("rig_action", {})
    reference_video = blender_export_config_input.pop("reference_video", "")
    config = addon_config.load_parameters_config_from_dict(blender_export_config_input)

    ajc27_run_as_main_function(
        recording_path=str(recording_path_input),
        blend_file_path=str(blender_file_save_path_input),
        config=config,
    )

    import bpy

    scene = bpy.context.scene
    videos_parent = bpy.data.objects.get("videos_parent")
    videos = sorted(
        videos_parent.children if videos_parent else [],
        key=lambda o: (o.name.rsplit("idx-", 1)[-1], o.name),
    )
    kept = next((v for v in videos if f".id-{reference_video}." in v.name), None)
    if reference_video and kept is None:
        print(f"No video for camera {reference_video!r}, keeping the first one")
    kept = kept or (videos[0] if videos else None)
    kept_name = kept.name if kept is not None else None
    if kept is not None:
        print(f"Keeping reference video {kept_name}")
    if resampled and kept is not None:
        retimed = retime_videos(
            times, scene.frame_start, resampled[0], [kept, *kept.children_recursive]
        )
        print(f"Retimed {retimed} reference videos to the even {TARGET_FPS} fps timing")

    if bpy.app.version < (4, 4, 0):
        raise RuntimeError(
            f"Baking the rig action needs Blender 4.4 or newer, got {bpy.app.version_string}. "
            f"The un-baked .blend was saved to {blender_file_save_path_input}; set a newer Blender path."
        )
    from bake_rig_action import bake_rig_action

    bake_rig_action(**rig_action_input)
    for name in [
        "rigid_body_meshes_parent",
        "empties_parent",
        "center_of_mass",
        "ground_plane",
        *(v.name for v in videos if v.name != kept_name),
    ]:
        obj = bpy.data.objects.get(name)
        if obj is not None:
            for child in obj.children_recursive:
                bpy.data.objects.remove(child)
            bpy.data.objects.remove(obj)
    open_action_editor_below_view()
    bpy.ops.wm.save_as_mainfile(filepath=str(blender_file_save_path_input))


if __name__ == "__main__":
    try:
        print(f"\nRunning {__file__} as a subprocess...\n", flush=True)
        argv = sys.argv
        print(f"Received command line arguments: {argv}", flush=True)
        argv = argv[argv.index("--") + 1 :]
        site_packages_path_input = str(argv[0])
        recording_path_input = str(argv[1])
        blender_file_save_path_input = str(argv[2])
        blender_export_config_input = json.loads(argv[3]) if len(argv) > 3 else None
        run_blender_export(
            site_packages_path=site_packages_path_input,
            recording_path_input=recording_path_input,
            blender_file_save_path_input=blender_file_save_path_input,
            blender_export_config_input=blender_export_config_input,
        )

        print("\nDone!\n", flush=True)
    except Exception:
        print("\n!!! Blender export script FAILED with exception:\n", flush=True)
        traceback.print_exc()
        sys.stderr.flush()
        sys.exit(1)
