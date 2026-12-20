import React, {useEffect, useMemo, useRef, useState} from "react";
import {useAppSelector} from "@/store/hooks";
import {selectCalibrationIsRecording} from "@/store/slices/calibration";
import {selectCameras} from "@/store/slices/cameras/cameras-selectors";
import {useCalibration} from "@/hooks/useCalibration";
import {useServer} from "@/services/server/ServerContextProvider";
import {useCameraLabel} from "@/utils/cameraLabel";
import {
    CENTER_STEP_FRAMES_PER_CAMERA,
    CRITERIA,
    CalibrationReadiness,
    Criterion,
    criteriaMet,
    emptyReadiness,
    GUIDED_STEPS,
    GuidedStep,
    isDiverse,
    isLinked,
    isOptionalNow,
    liveReadiness,
    isReady,
    linkBridges,
    MIN_CRITERIA_PER_CAMERA,
    TARGET_FRAMES_PER_CAMERA,
    TARGET_FRAMES_PER_PAIR,
} from "@/services/server/server-helpers/image-overlay/calibration-readiness";

const GREEN = "#00FF00";
const ORANGE = "#FF9900";
const GREY = "#777777";
const YELLOW = "#FFE066";
const DIM_GREEN = "#5f9f5f";
const COLUMNS = [...CRITERIA.map((c) => c[0].toUpperCase()), "L"];
const isCriterion = (k: string): k is Criterion => (CRITERIA as string[]).includes(k);

function stepTargets(step: GuidedStep | undefined, r: CalibrationReadiness, ids: string[]): string[] {
    if (!step) return [];
    if (step.key === "link") {
        const first = linkBridges(r, ids)[0];
        return first ? [first.camera, first.partner] : [];
    }
    if (step.key === "center") return ids.filter((id) => (r.cameras[id]?.count ?? 0) < CENTER_STEP_FRAMES_PER_CAMERA);
    const c = step.key;
    return ids.filter((id) => !criteriaMet(r.cameras[id])[c] && !isDiverse(r.cameras[id]));
}

function remainingActions(r: CalibrationReadiness, ids: string[], label: (id: string) => string): string[] {
    const lines: string[] = [];
    for (const id of ids) {
        const n = r.cameras[id]?.count ?? 0;
        if (n < TARGET_FRAMES_PER_CAMERA) lines.push(`${label(id)}: ${n}/${TARGET_FRAMES_PER_CAMERA}, keep the board moving in its view`);
        if (!isDiverse(r.cameras[id])) {
            const met = criteriaMet(r.cameras[id]);
            const need = MIN_CRITERIA_PER_CAMERA - CRITERIA.filter((c) => met[c]).length;
            const open = CRITERIA.filter((c) => !met[c]).map((c) => c[0].toUpperCase()).join(" / ");
            lines.push(`${label(id)}: needs ${need} more of ${open}`);
        }
    }
    for (const b of linkBridges(r, ids)) {
        lines.push(`${label(b.camera)}: hold board where ${label(b.camera)} AND ${label(b.partner)} both see it (${b.shared}/${TARGET_FRAMES_PER_PAIR})`);
    }
    return lines;
}

export const CalibrationReadinessPanel: React.FC = () => {
    const isRecording = useAppSelector(selectCalibrationIsRecording);
    const cameras = useAppSelector(selectCameras);
    const {connectedCameraIds} = useServer();
    const [, setTick] = useState(0);
    const [skipped, setSkipped] = useState<Set<string>>(new Set());
    const {config, dispatchStopCalibrationRecording} = useCalibration();
    const autoStopped = useRef(false);
    const label = useCameraLabel();

    const cameraIds = useMemo(() => {
        const index = new Map(cameras.map((c) => [c.id, c.index]));
        return [...connectedCameraIds].sort((a, b) => (index.get(a) ?? Infinity) - (index.get(b) ?? Infinity));
    }, [connectedCameraIds, cameras]);

    useEffect(() => {
        if (!isRecording) return;
        liveReadiness.state = emptyReadiness();
        liveReadiness.boardColumns = Math.max(1, config.charucoBoard.squares_x - 1);
        liveReadiness.active = true;
        autoStopped.current = false;
        setSkipped(new Set());
        const timer = window.setInterval(() => setTick((t) => t + 1), 250);
        return () => {
            liveReadiness.active = false;
            window.clearInterval(timer);
        };
    }, [isRecording, config.charucoBoard.squares_x]);

    const r = liveReadiness.state;
    liveReadiness.cameraIds = cameraIds;
    const ready = isRecording && isReady(r, cameraIds);

    useEffect(() => {
        if (!ready || !config.autoStopOnMinViewCount || autoStopped.current) return;
        autoStopped.current = true;
        void dispatchStopCalibrationRecording(true);
    }, [ready, config.autoStopOnMinViewCount, dispatchStopCalibrationRecording]);

    if (!isRecording) return null;

    const stepState = GUIDED_STEPS.map((s) => ({step: s, done: s.done(r, cameraIds), skipped: skipped.has(s.key)}));
    const current = stepState.find((s) => !s.done && !s.skipped);
    const noData = Object.keys(r.lastFrame).length === 0;
    const blocking = current ? current.step.blocking(r, cameraIds, label) : remainingActions(r, cameraIds, label);
    liveReadiness.targets = new Set(ready ? [] : stepTargets(current?.step, r, cameraIds));
    const title = ready ? "READY: stop & calibrate"
        : noData ? "NO LIVE BOARD DATA: click Live"
        : current ? current.step.title.toUpperCase()
        : `KEEP MOVING: ${TARGET_FRAMES_PER_CAMERA} FRAMES + ${MIN_CRITERIA_PER_CAMERA} OF ${CRITERIA.map((c) => c[0].toUpperCase()).join(" / ")} + L`;

    return (
        <div
            className="h-full overflow-y br-2"
            style={{
                background: "#000", border: `4px solid ${ready ? GREEN : ORANGE}`, padding: "16px 20px",
                fontWeight: 700, lineHeight: 1.3, display: "flex", flexDirection: "column", gap: 14,
            }}
        >
            <div style={{fontSize: 44, color: ready ? GREEN : ORANGE}}>{title}</div>
            {!ready && !noData && current && (
                <div style={{fontSize: 28, color: "#fff"}}>
                    {current.step.hint}
                    <button
                        onClick={() => setSkipped((prev) => new Set(prev).add(current.step.key))}
                        style={{marginLeft: 16, fontSize: 22, padding: "4px 16px", cursor: "pointer"}}
                    >
                        Skip
                    </button>
                </div>
            )}
            {!ready && !noData && blocking.length > 0 && (
                <div style={{fontSize: 32, color: YELLOW}}>
                    {blocking.map((b) => <div key={b}>{b}</div>)}
                </div>
            )}
            <div style={{fontSize: 24}}>
                {stepState.map(({step, done, skipped: sk}) => {
                    const optional = done && isCriterion(step.key) && isOptionalNow(step.key, r, cameraIds);
                    return (
                        <div key={step.key} style={{color: optional ? DIM_GREEN : done ? GREEN : sk ? GREY : step === current?.step ? ORANGE : "#ccc"}}>
                            {done ? "✓" : sk ? "–" : "○"} {step.title}{optional ? " (optional)" : ""}
                        </div>
                    );
                })}
            </div>
            <table style={{fontSize: 30, borderCollapse: "collapse", textAlign: "center"}}>
                <thead>
                    <tr style={{color: "#aaa", fontSize: 22}}>
                        <th style={{textAlign: "left", padding: "2px 12px 2px 0"}}>Camera</th>
                        <th style={{padding: "2px 12px"}}>Frames</th>
                        {COLUMNS.map((c) => <th key={c} style={{padding: "2px 8px"}}>{c}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {cameraIds.map((id) => {
                        const n = r.cameras[id]?.count ?? 0;
                        const met = criteriaMet(r.cameras[id]);
                        const marks = [...CRITERIA.map((c) => met[c]), isLinked(r, cameraIds, id)];
                        return (
                            <tr key={id} style={{borderTop: "1px solid #333"}}>
                                <td style={{color: "#fff", textAlign: "left", padding: "2px 12px 2px 0"}}>{label(id)}</td>
                                <td style={{color: n >= TARGET_FRAMES_PER_CAMERA ? GREEN : ORANGE, padding: "2px 12px"}}>
                                    {Math.min(n, TARGET_FRAMES_PER_CAMERA)}/{TARGET_FRAMES_PER_CAMERA}
                                </td>
                                {marks.map((ok, i) => (
                                    <td key={COLUMNS[i]} style={{color: ok ? GREEN : GREY, padding: "2px 8px"}}>{ok ? "✓" : "✗"}</td>
                                ))}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <table style={{fontSize: 16, color: "#aaa", fontWeight: 400, marginTop: "auto"}}>
                <tbody>
                    {[
                        ["Frames", `${TARGET_FRAMES_PER_CAMERA} counted frames per camera`],
                        ["S", "far and close"],
                        ["V", "high and low"],
                        ["T", "board tilted 25°+"],
                        ["E", "board reached the image edges"],
                        ["", `need ${MIN_CRITERIA_PER_CAMERA} of S V T E`],
                        ["L", `linked to the others (${TARGET_FRAMES_PER_PAIR} shared frames)`],
                        ["Tile", "cyan border = work with this camera now"],
                    ].map(([k, v]) => (
                        <tr key={v}><td style={{paddingRight: 10, fontWeight: 700}}>{k}</td><td>{v}</td></tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};
