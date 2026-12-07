import type {CharucoObservation} from './charuco-types';

export const MIN_CORNERS_PER_FRAME = 7;
export const TARGET_FRAMES_PER_CAMERA = 60;
export const TARGET_FRAMES_PER_PAIR = 30;

export interface CalibrationReadiness {
    cameras: Record<string, number>;
    pairs: Record<string, number>;
    lastFrame: Record<string, number>;
}

export const emptyReadiness = (): CalibrationReadiness => ({cameras: {}, pairs: {}, lastFrame: {}});

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function addObservations(r: CalibrationReadiness, overlays: Record<string, CharucoObservation>): void {
    const goodByFrame = new Map<number, string[]>();
    for (const obs of Object.values(overlays)) {
        if (r.lastFrame[obs.camera_id] === obs.frame_number) continue;
        r.lastFrame[obs.camera_id] = obs.frame_number;
        r.cameras[obs.camera_id] ??= 0;
        if (obs.metadata.n_charuco_detected < MIN_CORNERS_PER_FRAME) continue;
        r.cameras[obs.camera_id] += 1;
        const ids = goodByFrame.get(obs.frame_number) ?? [];
        ids.push(obs.camera_id);
        goodByFrame.set(obs.frame_number, ids);
    }
    for (const ids of goodByFrame.values()) {
        for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
                const k = pairKey(ids[i], ids[j]);
                r.pairs[k] = (r.pairs[k] ?? 0) + 1;
            }
        }
    }
}

export function isReady(r: CalibrationReadiness, cameraIds: string[]): boolean {
    if (cameraIds.length === 0) return false;
    if (cameraIds.some((id) => (r.cameras[id] ?? 0) < TARGET_FRAMES_PER_CAMERA)) return false;
    if (cameraIds.length === 1) return true;
    const linked = new Set([cameraIds[0]]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const a of cameraIds) {
            for (const b of cameraIds) {
                if (linked.has(a) && !linked.has(b) && (r.pairs[pairKey(a, b)] ?? 0) >= TARGET_FRAMES_PER_PAIR) {
                    linked.add(b);
                    grew = true;
                }
            }
        }
    }
    return linked.size === cameraIds.length;
}

export function isCameraDone(r: CalibrationReadiness, cameraId: string): boolean {
    if ((r.cameras[cameraId] ?? 0) < TARGET_FRAMES_PER_CAMERA) return false;
    return Object.entries(r.pairs).some(([k, n]) => n >= TARGET_FRAMES_PER_PAIR && k.split('|').includes(cameraId));
}

export const liveReadiness = {active: false, state: emptyReadiness()};

export function trackLiveReadiness(overlays: Record<string, CharucoObservation>): Record<string, CharucoObservation> {
    if (!liveReadiness.active) return overlays;
    addObservations(liveReadiness.state, overlays);
    const marked: Record<string, CharucoObservation> = {};
    for (const [k, obs] of Object.entries(overlays)) {
        marked[k] = {...obs, done: isCameraDone(liveReadiness.state, obs.camera_id)};
    }
    return marked;
}
