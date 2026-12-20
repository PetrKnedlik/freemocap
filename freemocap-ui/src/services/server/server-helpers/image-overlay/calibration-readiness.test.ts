import type {CharucoObservation} from './charuco-types';
import {
    addObservations, cameraBadge, criteriaMet, emptyReadiness, frameFeatures, GUIDED_STEPS, isCameraDone, isReady, linkBridges, pairKey,
    TARGET_FRAMES_PER_CAMERA, TARGET_FRAMES_PER_PAIR, unlinkedCameras,
} from './calibration-readiness';

function check(cond: boolean, message: string): void {
    if (!cond) throw new Error(`FAIL: ${message}`);
}

const W = 1280, H = 720, COLS = 4, ROWS = 2;

interface Pose { x: number; y: number; sq: number; tiltDeg?: number; n?: number }

const obs = (camera_id: string, frame_number: number, p: Pose): CharucoObservation => {
    const fx = Math.cos(((p.tiltDeg ?? 0) * Math.PI) / 180);
    const corners = [];
    for (let id = 0; id < COLS * ROWS; id++) {
        corners.push({id, x: p.x + (id % COLS) * p.sq * fx, y: p.y + Math.floor(id / COLS) * p.sq});
    }
    const n = p.n ?? corners.length;
    return {
        camera_id, frame_number, charuco_corners: corners.slice(0, n), aruco_markers: [],
        metadata: {n_charuco_detected: n, n_charuco_total: 8, n_aruco_detected: 0, n_aruco_total: 7, has_pose: false, image_width: W, image_height: H},
    } as unknown as CharucoObservation;
};

const f = frameFeatures(obs('a', 1, {x: 100, y: 100, sq: 50, tiltDeg: 40}), COLS)!;
check(Math.abs(f.tilt - 40) < 0.5, `tilt estimate ${f.tilt}`);
check(Math.abs(frameFeatures(obs('a', 1, {x: 100, y: 100, sq: 50}), COLS)!.tilt) < 0.5, 'flat board has no tilt');

const still = emptyReadiness();
for (let fr = 1; fr <= 200; fr++) addObservations(still, {a: obs('a', fr, {x: 500, y: 300, sq: 40}), b: obs('b', fr, {x: 500, y: 300, sq: 40})}, COLS);
check(still.cameras.a.count === 1 && still.pairs[pairKey('a', 'b')] === 1, 'stationary board counted once');
check(!isReady(still, ['a', 'b']), 'stationary board never ready');

const r = emptyReadiness();
addObservations(r, {a: obs('a', 1, {x: 100, y: 100, sq: 50}), c: obs('c', 1, {x: 100, y: 100, sq: 50, n: 3})}, COLS);
check(r.cameras.a.count === 1 && r.cameras.c.count === 0, 'weak frame not counted');
addObservations(r, {a: obs('a', 1, {x: 300, y: 100, sq: 50})}, COLS);
check(r.cameras.a.count === 1, 'repeated frame number counted once');

const sweep = (fr: number, withTilt: boolean): Pose => {
    const t = fr / 80;
    const sq = 25 + 40 * (fr % 2 === 0 ? t : 1 - t);
    return {x: 20 + (W - 4 * sq - 40) * ((fr * 7) % 11) / 10, y: 20 + (H - 2 * sq - 40) * ((fr * 3) % 7) / 6, sq, tiltDeg: withTilt ? (fr % 3) * 20 : 0};
};
for (let fr = 2; fr < 82; fr++) addObservations(r, {a: obs('a', fr, sweep(fr, true)), b: obs('b', fr, sweep(fr + 1, false))}, COLS);
const ma = criteriaMet(r.cameras.a), mb = criteriaMet(r.cameras.b);
check(ma.scale && ma.vertical && ma.tilt && ma.edges, `camera a all criteria ${JSON.stringify(ma)}`);
check(!mb.tilt && mb.scale && mb.vertical && mb.edges, `camera b missing tilt only ${JSON.stringify(mb)}`);
check(r.cameras.a.count >= TARGET_FRAMES_PER_CAMERA && r.pairs[pairKey('a', 'b')] >= TARGET_FRAMES_PER_PAIR, 'moving board counts');
check(isReady(r, ['a', 'b']), 'ready with one criterion missing on one camera');
check(!isReady(r, ['a', 'b', 'c']), 'unseen camera blocks ready');
const tiltStep = GUIDED_STEPS.find((s) => s.key === 'tilt')!;
check(tiltStep.done(r, ['a', 'b']), 'tilt optional once b has 3 of 4');
check(tiltStep.blocking(r, ['a', 'b', 'c']).join() === 'still needed: c', 'tilt step names the undiverse camera');
const center = GUIDED_STEPS[0];
check(center.blocking(r, ['a', 'b']).length === 0, 'center step clear');
const cb = center.blocking(r, ['a', 'b', 'c']).join(' | ');
check(cb === 'few frames: c 0/15', `center blocker ${cb}`);
const link = GUIDED_STEPS.find((s) => s.key === 'link')!;
check(link.done(r, ['a', 'b']), 'link done when a and b share 30');
check(link.blocking(r, ['a', 'b', 'c']).join() === 'c + a 0/30', `link blocker ${link.blocking(r, ['a', 'b', 'c']).join()}`);
check(isCameraDone(r, ['a', 'b'], 'a') && !isCameraDone(r, ['a', 'b', 'c'], 'c'), 'done needs link');
const island = emptyReadiness();
island.pairs[pairKey('l', 'r')] = 40;
island.pairs[pairKey('x', 'y')] = 50;
island.pairs[pairKey('y', 'z')] = 50;
island.pairs[pairKey('l', 'z')] = 8;
check(!cameraBadge(island, ['l', 'r', 'x', 'y', 'z'], 'l', new Set()).linked, 'pair island is not linked');
const br = linkBridges(island, ['l', 'r', 'x', 'y', 'z']);
check(br.map((b) => `${b.camera}>${b.partner}:${b.shared}`).join() === 'l>z:8,r>x:0', `bridges ${JSON.stringify(br)}`);
check(unlinkedCameras(r, ['a', 'b', 'c'], 10).join() === 'c', 'largest group kept');
check(unlinkedCameras(emptyReadiness(), ['a', 'b'], 10).join() === 'a,b', 'nothing linked lists every camera');
console.log('calibration-readiness OK');
