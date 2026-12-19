import React, {useEffect, useRef, useState} from "react";
import {useAppSelector} from "@/store/hooks";
import {selectCalibrationIsRecording} from "@/store/slices/calibration";
import {useCalibration} from "@/hooks/useCalibration";
import {
    CRITERIA,
    criteriaMet,
    emptyReadiness,
    GUIDED_STEPS,
    liveReadiness,
    isReady,
    MIN_CRITERIA_PER_CAMERA,
    pairKey,
    TARGET_FRAMES_PER_CAMERA,
    TARGET_FRAMES_PER_PAIR,
} from "@/services/server/server-helpers/image-overlay/calibration-readiness";

const GREEN = "#00FF00";
const ORANGE = "#FF9900";
const GREY = "#888888";

export const CalibrationReadinessBanner: React.FC<{ cameraIds: string[] }> = ({cameraIds}) => {
    const isRecording = useAppSelector(selectCalibrationIsRecording);
    const [, setTick] = useState(0);
    const [skipped, setSkipped] = useState<Set<string>>(new Set());
    const {config, dispatchStopCalibrationRecording} = useCalibration();
    const autoStopped = useRef(false);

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
    const pairs = cameraIds.flatMap((a, i) => cameraIds.slice(i + 1).map((b) => [a, b] as const));
    const chip = (label: string, n: number, target: number) => (
        <span key={label} style={{color: n >= target ? GREEN : ORANGE, marginRight: 24, whiteSpace: "nowrap"}}>
            {label} {Math.min(n, target)}/{target}
        </span>
    );
    const cameraChip = (id: string) => {
        const s = r.cameras[id];
        const met = criteriaMet(s);
        const n = s?.count ?? 0;
        return (
            <span key={id} style={{marginRight: 24, whiteSpace: "nowrap"}}>
                <span style={{color: n >= TARGET_FRAMES_PER_CAMERA ? GREEN : ORANGE, marginRight: 8}}>
                    {id} {Math.min(n, TARGET_FRAMES_PER_CAMERA)}/{TARGET_FRAMES_PER_CAMERA}
                </span>
                {CRITERIA.map((c) => (
                    <span key={c} style={{color: met[c] ? GREEN : GREY, marginLeft: 2}}>{c[0].toUpperCase()}</span>
                ))}
            </span>
        );
    };

    const stepState = GUIDED_STEPS.map((s) => ({step: s, done: s.done(r, cameraIds), skipped: skipped.has(s.key)}));
    const current = stepState.find((s) => !s.done && !s.skipped);
    const noData = Object.keys(r.lastFrame).length === 0;

    return (
        <div
            style={{
                position: "absolute", bottom: 8, left: "50%", transform: "translateX(-50%)", zIndex: 20,
                pointerEvents: "none", background: "rgba(0,0,0,0.85)", borderRadius: 8, padding: "10px 20px",
                border: `4px solid ${ready ? GREEN : ORANGE}`, textAlign: "center", fontWeight: 700,
                lineHeight: 1.3, width: "max-content", maxWidth: "95%",
            }}
        >
            <div style={{fontSize: 36, color: ready ? GREEN : ORANGE}}>
                {ready ? "READY: stop & calibrate" : noData ? "NO LIVE BOARD DATA: click Live" : current ? current.step.title.toUpperCase()
                        : `KEEP MOVING: ${TARGET_FRAMES_PER_CAMERA} FRAMES + ${MIN_CRITERIA_PER_CAMERA} OF ${CRITERIA.map((c) => c[0].toUpperCase()).join(" / ")} PER CAMERA`}
            </div>
            {!ready && !noData && current && (
                <div style={{fontSize: 20, color: "#fff", marginTop: 2}}>
                    {current.step.hint}
                    <button
                        onClick={() => setSkipped((prev) => new Set(prev).add(current.step.key))}
                        style={{pointerEvents: "auto", marginLeft: 16, fontSize: 16, padding: "2px 10px", cursor: "pointer"}}
                    >
                        Skip
                    </button>
                </div>
            )}
            <div style={{fontSize: 16, marginTop: 4}}>
                {stepState.map(({step, done, skipped: sk}) => (
                    <span key={step.key} style={{color: done ? GREEN : sk ? GREY : step === current?.step ? ORANGE : "#ccc", marginRight: 16, whiteSpace: "nowrap"}}>
                        {done ? "✓" : sk ? "–" : "○"} {step.title}
                    </span>
                ))}
            </div>
            <div style={{fontSize: 22, marginTop: 4}}>
                {cameraIds.map(cameraChip)}
            </div>
            {pairs.length > 0 && (
                <div style={{fontSize: 18, marginTop: 2}}>
                    {pairs.map(([a, b]) => chip(`${a}+${b}`, r.pairs[pairKey(a, b)] ?? 0, TARGET_FRAMES_PER_PAIR))}
                </div>
            )}
        </div>
    );
};
