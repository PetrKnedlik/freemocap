import {useCallback} from "react";
import {useAppSelector} from "@/store/hooks";
import {selectCameras} from "@/store/slices/cameras/cameras-selectors";
import type {RootState} from "@/store/types";
import type {Camera} from "@/store/slices/cameras/cameras-types";

const STEREO_ID = /^[0-9a-f]{4}([LR])$/;
const GENERIC_WORDS = new Set(["usb", "hd", "fhd", "uhd", "webcam", "camera", "cam", "video", "web"]);

const titleCase = (w: string): string => (/^[A-Za-z]+$/.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);

function baseNickname(camera: Camera): string {
    const side = STEREO_ID.exec(camera.id)?.[1];
    if (side) return `PS${side}`;
    const words = camera.name.split(/[\s\-_]+/).filter((w) => w && !GENERIC_WORDS.has(w.toLowerCase()));
    const word = [...words].sort((a, b) => b.length - a.length)[0];
    return word ? titleCase(word) : `Cam ${camera.index}`;
}

export function defaultNickname(camera: Camera, cameras: Camera[]): string {
    const base = baseNickname(camera);
    const same = cameras.filter((c) => baseNickname(c) === base).sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
    return same.length > 1 ? `${base}${same.findIndex((c) => c.id === camera.id) + 1}` : base;
}

export function cameraLabel(id: string, cameras: Camera[], nicknames: Record<string, string> = {}): string {
    if (nicknames[id]) return nicknames[id];
    const camera = cameras.find((c) => c.id === id);
    return camera ? defaultNickname(camera, cameras) : id;
}

const selectNicknames = (state: RootState) => state.cameras.nicknames;

export function useCameraLabel(): (id: string) => string {
    const cameras = useAppSelector(selectCameras);
    const nicknames = useAppSelector(selectNicknames);
    return useCallback((id: string) => cameraLabel(id, cameras, nicknames), [cameras, nicknames]);
}
