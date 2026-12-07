import type {CharucoObservation} from './charuco-types';
import {
    addObservations, emptyReadiness, isReady, pairKey,
    TARGET_FRAMES_PER_CAMERA, TARGET_FRAMES_PER_PAIR,
} from './calibration-readiness';

function check(cond: boolean, message: string): void {
    if (!cond) throw new Error(`FAIL: ${message}`);
}

const obs = (camera_id: string, frame_number: number, corners: number): CharucoObservation => ({
    camera_id, frame_number, charuco_corners: [], aruco_markers: [],
    metadata: {n_charuco_detected: corners, n_charuco_total: 8, n_aruco_detected: 0, n_aruco_total: 7, has_pose: false, image_width: 1280, image_height: 720},
} as unknown as CharucoObservation);

const r = emptyReadiness();
addObservations(r, {a: obs('a', 1, 8), b: obs('b', 1, 7), c: obs('c', 1, 3)});
addObservations(r, {a: obs('a', 1, 8), b: obs('b', 1, 7)});
check(r.cameras.a === 1 && r.cameras.b === 1 && r.cameras.c === 0, 'repeated frame counted once, weak frame not counted');
check(r.pairs[pairKey('a', 'b')] === 1 && !r.pairs[pairKey('a', 'c')], 'pair only when both good in the same frame');

for (let f = 2; f < 2 + TARGET_FRAMES_PER_CAMERA; f++) {
    addObservations(r, {a: obs('a', f, 8), b: obs('b', f, 8), c: obs('c', f, f < 2 + TARGET_FRAMES_PER_PAIR ? 1 : 8)});
}
check(r.pairs[pairKey('b', 'c')] === TARGET_FRAMES_PER_CAMERA - TARGET_FRAMES_PER_PAIR, 'b|c shared frames');
check(!isReady(r, ['a', 'b', 'c']), 'c below per-camera target');
for (let f = 100; f < 100 + TARGET_FRAMES_PER_PAIR; f++) addObservations(r, {b: obs('b', f, 8), c: obs('c', f, 8)});
check(isReady(r, ['a', 'b', 'c']), 'a-b and b-c links connect all cameras');
check(!isReady(r, ['a', 'b', 'd']), 'unseen camera blocks ready');
console.log('calibration-readiness OK');
