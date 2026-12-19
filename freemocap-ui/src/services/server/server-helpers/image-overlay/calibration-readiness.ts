import type {CharucoObservation} from './charuco-types';

export const MIN_CORNERS_PER_FRAME = 7;
export const TARGET_FRAMES_PER_CAMERA = 60;
export const TARGET_FRAMES_PER_PAIR = 30;

export const NOVEL_MOVE = 0.03;
export const NOVEL_SCALE = 0.1;
export const NOVEL_TILT_DEG = 5;
export const NOVEL_ROLL_DEG = 10;

export const TARGET_SCALE_RATIO = 1.5;
export const TARGET_VERTICAL_SPREAD = 0.3;
export const TARGET_TILT_DEG = 25;
export const TARGET_CELLS = 6;
export const MIN_CRITERIA_PER_CAMERA = 3;
export const CENTER_STEP_FRAMES_PER_CAMERA = 15;
export const CENTER_STEP_FRAMES_PER_PAIR = 10;

export interface FrameFeatures {
    cx: number;
    cy: number;
    scale: number;
    tilt: number;
    roll: number;
    cells: number;
}

export interface CameraStats {
    count: number;
    cells: number;
    minScale: number;
    maxScale: number;
    minY: number;
    maxY: number;
    maxTilt: number;
    last: FrameFeatures | null;
}

export interface CalibrationReadiness {
    cameras: Record<string, CameraStats>;
    pairs: Record<string, number>;
    lastFrame: Record<string, number>;
}

export type Criterion = 'scale' | 'vertical' | 'tilt' | 'edges';
export const CRITERIA: Criterion[] = ['scale', 'vertical', 'tilt', 'edges'];

export const emptyReadiness = (): CalibrationReadiness => ({cameras: {}, pairs: {}, lastFrame: {}});

const emptyStats = (): CameraStats => ({
    count: 0, cells: 0, minScale: Infinity, maxScale: 0, minY: Infinity, maxY: -Infinity, maxTilt: 0, last: null,
});

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const DEG = 180 / Math.PI;

export function frameFeatures(obs: CharucoObservation, boardColumns: number): FrameFeatures | null {
    const {image_width: w, image_height: h} = obs.metadata;
    const pts = obs.charuco_corners;
    if (pts.length < 3 || !w || !h) return null;
    let cells = 0;
    let sx = 0, sy = 0, su = 0, sv = 0;
    for (const p of pts) {
        const col = Math.min(2, Math.max(0, Math.floor((p.x / w) * 3)));
        const row = Math.min(2, Math.max(0, Math.floor((p.y / h) * 3)));
        cells |= 1 << (row * 3 + col);
        sx += p.x; sy += p.y;
        su += p.id % boardColumns; sv += Math.floor(p.id / boardColumns);
    }
    const n = pts.length;
    const mx = sx / n, my = sy / n, mu = su / n, mv = sv / n;
    let suu = 0, suv = 0, svv = 0, sux = 0, svx = 0, suy = 0, svy = 0;
    for (const p of pts) {
        const u = (p.id % boardColumns) - mu, v = Math.floor(p.id / boardColumns) - mv;
        const x = p.x - mx, y = p.y - my;
        suu += u * u; suv += u * v; svv += v * v;
        sux += u * x; svx += v * x; suy += u * y; svy += v * y;
    }
    const det = suu * svv - suv * suv;
    if (Math.abs(det) < 1e-9) return null;
    const ax = (svv * sux - suv * svx) / det, bx = (suu * svx - suv * sux) / det;
    const ay = (svv * suy - suv * svy) / det, by = (suu * svy - suv * suy) / det;
    const e = (ax * ax + ay * ay + bx * bx + by * by) / 2;
    const d = Math.abs(ax * by - ay * bx);
    const disc = Math.sqrt(Math.max(0, e * e - d * d));
    const sMax = Math.sqrt(e + disc), sMin = Math.sqrt(Math.max(0, e - disc));
    if (sMax <= 0) return null;
    return {
        cx: mx / w,
        cy: my / h,
        scale: Math.sqrt(d) / Math.hypot(w, h),
        tilt: Math.acos(Math.min(1, sMin / sMax)) * DEG,
        roll: Math.atan2(ay, ax) * DEG,
        cells,
    };
}

function isNovel(f: FrameFeatures, last: FrameFeatures | null): boolean {
    if (!last) return true;
    const roll = Math.abs(((f.roll - last.roll + 540) % 360) - 180);
    return Math.hypot(f.cx - last.cx, f.cy - last.cy) >= NOVEL_MOVE
        || Math.abs(f.scale / last.scale - 1) >= NOVEL_SCALE
        || Math.abs(f.tilt - last.tilt) >= NOVEL_TILT_DEG
        || roll >= NOVEL_ROLL_DEG;
}

export function addObservations(r: CalibrationReadiness, overlays: Record<string, CharucoObservation>, boardColumns = 4): void {
    const goodByFrame = new Map<number, {ids: string[]; novel: boolean}>();
    for (const obs of Object.values(overlays)) {
        if (r.lastFrame[obs.camera_id] === obs.frame_number) continue;
        r.lastFrame[obs.camera_id] = obs.frame_number;
        const s = (r.cameras[obs.camera_id] ??= emptyStats());
        if (obs.metadata.n_charuco_detected < MIN_CORNERS_PER_FRAME) continue;
        const f = frameFeatures(obs, boardColumns);
        if (!f) continue;
        const novel = isNovel(f, s.last);
        if (novel) {
            s.count += 1;
            s.last = f;
            s.cells |= f.cells;
            s.minScale = Math.min(s.minScale, f.scale);
            s.maxScale = Math.max(s.maxScale, f.scale);
            s.minY = Math.min(s.minY, f.cy);
            s.maxY = Math.max(s.maxY, f.cy);
            s.maxTilt = Math.max(s.maxTilt, f.tilt);
        }
        const g = goodByFrame.get(obs.frame_number) ?? {ids: [], novel: false};
        g.ids.push(obs.camera_id);
        g.novel ||= novel;
        goodByFrame.set(obs.frame_number, g);
    }
    for (const {ids, novel} of goodByFrame.values()) {
        if (!novel) continue;
        for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
                const k = pairKey(ids[i], ids[j]);
                r.pairs[k] = (r.pairs[k] ?? 0) + 1;
            }
        }
    }
}

const countBits = (n: number): number => {
    let c = 0;
    for (; n; n &= n - 1) c++;
    return c;
};

export function criteriaMet(s: CameraStats | undefined): Record<Criterion, boolean> {
    if (!s || s.count === 0) return {scale: false, vertical: false, tilt: false, edges: false};
    return {
        scale: s.maxScale / s.minScale >= TARGET_SCALE_RATIO,
        vertical: s.maxY - s.minY >= TARGET_VERTICAL_SPREAD,
        tilt: s.maxTilt >= TARGET_TILT_DEG,
        edges: countBits(s.cells) >= TARGET_CELLS,
    };
}

export function isDiverse(s: CameraStats | undefined): boolean {
    return Object.values(criteriaMet(s)).filter(Boolean).length >= MIN_CRITERIA_PER_CAMERA;
}

export function isConnected(r: CalibrationReadiness, cameraIds: string[], minPair: number): boolean {
    if (cameraIds.length <= 1) return true;
    const linked = new Set([cameraIds[0]]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const a of cameraIds) {
            for (const b of cameraIds) {
                if (linked.has(a) && !linked.has(b) && (r.pairs[pairKey(a, b)] ?? 0) >= minPair) {
                    linked.add(b);
                    grew = true;
                }
            }
        }
    }
    return linked.size === cameraIds.length;
}

export function isReady(r: CalibrationReadiness, cameraIds: string[]): boolean {
    if (cameraIds.length === 0) return false;
    if (cameraIds.some((id) => (r.cameras[id]?.count ?? 0) < TARGET_FRAMES_PER_CAMERA || !isDiverse(r.cameras[id]))) return false;
    return isConnected(r, cameraIds, TARGET_FRAMES_PER_PAIR);
}

export function isCameraDone(r: CalibrationReadiness, cameraId: string): boolean {
    if ((r.cameras[cameraId]?.count ?? 0) < TARGET_FRAMES_PER_CAMERA || !isDiverse(r.cameras[cameraId])) return false;
    return Object.entries(r.pairs).some(([k, n]) => n >= TARGET_FRAMES_PER_PAIR && k.split('|').includes(cameraId));
}

export interface GuidedStep {
    key: 'center' | Criterion;
    title: string;
    hint: string;
    done: (r: CalibrationReadiness, cameraIds: string[]) => boolean;
}

const allMeet = (c: Criterion) => (r: CalibrationReadiness, ids: string[]) => ids.every((id) => criteriaMet(r.cameras[id])[c]);

export const GUIDED_STEPS: GuidedStep[] = [
    {
        key: 'center', title: 'Center: turn to each camera',
        hint: 'Stand in the middle, slowly turn the board toward every camera',
        done: (r, ids) => ids.every((id) => (r.cameras[id]?.count ?? 0) >= CENTER_STEP_FRAMES_PER_CAMERA)
            && isConnected(r, ids, CENTER_STEP_FRAMES_PER_PAIR),
    },
    {key: 'scale', title: 'Far and close', hint: 'Walk back, then come close (board still fully visible)', done: allMeet('scale')},
    {key: 'vertical', title: 'High and low', hint: 'Raise the board overhead, then lower it near the floor', done: allMeet('vertical')},
    {key: 'tilt', title: 'Tilt', hint: 'Tilt the board ~30-45° left/right and up/down', done: allMeet('tilt')},
    {key: 'edges', title: 'Image edges', hint: 'Move to the sides so the board reaches each camera’s edges and corners', done: allMeet('edges')},
];

export const liveReadiness = {active: false, boardColumns: 4, state: emptyReadiness()};

export function trackLiveReadiness(overlays: Record<string, CharucoObservation>): Record<string, CharucoObservation> {
    if (!liveReadiness.active) return overlays;
    addObservations(liveReadiness.state, overlays, liveReadiness.boardColumns);
    const marked: Record<string, CharucoObservation> = {};
    for (const [k, obs] of Object.entries(overlays)) {
        marked[k] = {...obs, done: isCameraDone(liveReadiness.state, obs.camera_id)};
    }
    return marked;
}
