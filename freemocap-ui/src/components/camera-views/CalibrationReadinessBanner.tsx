import React, {useEffect, useRef, useState} from "react";
import {useAppSelector} from "@/store/hooks";
import {selectCalibrationIsRecording} from "@/store/slices/calibration";
import {useCalibration} from "@/hooks/useCalibration";
import {
    emptyReadiness,
    liveReadiness,
    isReady,
    pairKey,
    TARGET_FRAMES_PER_CAMERA,
    TARGET_FRAMES_PER_PAIR,
} from "@/services/server/server-helpers/image-overlay/calibration-readiness";

const GREEN = "#00FF00";
const ORANGE = "#FF9900";

export const CalibrationReadinessBanner: React.FC<{ cameraIds: string[] }> = ({cameraIds}) => {
    const isRecording = useAppSelector(selectCalibrationIsRecording);
    const [, setTick] = useState(0);
    const {config, dispatchStopCalibrationRecording} = useCalibration();
    const autoStopped = useRef(false);

    useEffect(() => {
        if (!isRecording) return;
        liveReadiness.state = emptyReadiness();
        liveReadiness.active = true;
        autoStopped.current = false;
        const timer = window.setInterval(() => setTick((t) => t + 1), 250);
        return () => {
            liveReadiness.active = false;
            window.clearInterval(timer);
        };
    }, [isRecording]);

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
                {ready ? "READY: stop & calibrate" : Object.keys(r.lastFrame).length === 0 ? "NO LIVE BOARD DATA: click Live" : "KEEP MOVING THE BOARD"}
            </div>
            <div style={{fontSize: 22, marginTop: 4}}>
                {cameraIds.map((id) => chip(id, r.cameras[id] ?? 0, TARGET_FRAMES_PER_CAMERA))}
            </div>
            {pairs.length > 0 && (
                <div style={{fontSize: 18, marginTop: 2}}>
                    {pairs.map(([a, b]) => chip(`${a}+${b}`, r.pairs[pairKey(a, b)] ?? 0, TARGET_FRAMES_PER_PAIR))}
                </div>
            )}
        </div>
    );
};
