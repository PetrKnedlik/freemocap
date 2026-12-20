import React, {useEffect, useMemo, useRef, useState} from "react";
import {useAppSelector} from "@/store/hooks";
import {selectCalibrationIsRecording} from "@/store/slices/calibration";
import {selectCameras} from "@/store/slices/cameras/cameras-selectors";
import {useCalibration} from "@/hooks/useCalibration";
import {useServer} from "@/services/server/ServerContextProvider";
import {useCameraLabel} from "@/utils/cameraLabel";
import {
    CRITERIA,
    criteriaMet,
    emptyReadiness,
    GUIDED_STEPS,
    isLinked,
    liveReadiness,
    isReady,
    MIN_CRITERIA_PER_CAMERA,
    pairKey,
    TARGET_FRAMES_PER_CAMERA,
    TARGET_FRAMES_PER_PAIR,
    unlinkedCameras,
} from "@/services/server/server-helpers/image-overlay/calibration-readiness";

const GREEN = "#00FF00";
const ORANGE = "#FF9900";
const GREY = "#777777";
const YELLOW = "#FFE066";
const COLUMNS = [...CRITERIA.map((c) => c[0].toUpperCase()), "L"];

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
    const unlinked = unlinkedCameras(r, cameraIds, TARGET_FRAMES_PER_PAIR);
    const blocking = current ? current.step.blocking(r, cameraIds, label) : unlinked.length ? [`not linked: ${unlinked.map(label).join(", ")}`] : [];
    const openPairs = cameraIds
        .flatMap((a, i) => cameraIds.slice(i + 1).map((b) => [a, b, r.pairs[pairKey(a, b)] ?? 0] as const))
        .filter(([, , n]) => n > 0 && n < TARGET_FRAMES_PER_PAIR);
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
                {stepState.map(({step, done, skipped: sk}) => (
                    <div key={step.key} style={{color: done ? GREEN : sk ? GREY : step === current?.step ? ORANGE : "#ccc"}}>
                        {done ? "✓" : sk ? "–" : "○"} {step.title}
                    </div>
                ))}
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
            {openPairs.length > 0 && (
                <div style={{fontSize: 22}}>
                    {openPairs.map(([a, b, n]) => (
                        <div key={`${a}|${b}`} style={{color: ORANGE}}>{label(a)}+{label(b)} {n}/{TARGET_FRAMES_PER_PAIR}</div>
                    ))}
                </div>
            )}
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
                    ].map(([k, v]) => (
                        <tr key={v}><td style={{paddingRight: 10, fontWeight: 700}}>{k}</td><td>{v}</td></tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};
