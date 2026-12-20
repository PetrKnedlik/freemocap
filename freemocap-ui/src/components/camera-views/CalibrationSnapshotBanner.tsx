import React, {useEffect, useState} from "react";
import {serverUrls} from "@/services";
import {useAppSelector} from "@/store/hooks";
import {selectCalibrationIsRecording} from "@/store/slices/calibration";
import {useCameraLabel} from "@/utils/cameraLabel";

interface CameraCheck {
    status: "ok" | "moved" | "unknown" | "no_snapshot";
    shift_px: number | null;
}

interface SnapshotCheck {
    valid: boolean;
    cameras: Record<string, CameraCheck>;
}

const CHECK_DELAY_MS = 3000;
const OK_VISIBLE_MS = 8000;

const describe = (name: string, c: CameraCheck): string => {
    if (c.status === "moved") return c.shift_px === null ? `${name} changed` : `${name} moved ${c.shift_px.toFixed(0)} px`;
    if (c.status === "unknown") return `${name} can't be matched`;
    return `${name} has no snapshot`;
};

export const CalibrationSnapshotBanner: React.FC<{ cameraIds: string[] }> = ({cameraIds}) => {
    const isCalibrating = useAppSelector(selectCalibrationIsRecording);
    const label = useCameraLabel();
    const [result, setResult] = useState<SnapshotCheck | null>(null);
    const [visible, setVisible] = useState(false);
    const cameraKey = [...cameraIds].sort().join("|");

    useEffect(() => {
        setVisible(false);
        if (!cameraKey) return;
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            try {
                const response = await fetch(serverUrls.endpoints.calibrationSnapshotCheck, {signal: controller.signal});
                if (!response.ok) return;
                setResult(await response.json());
                setVisible(true);
            } catch {
                return;
            }
        }, CHECK_DELAY_MS);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [cameraKey]);

    useEffect(() => {
        if (!visible || !result?.valid) return;
        const timer = window.setTimeout(() => setVisible(false), OK_VISIBLE_MS);
        return () => window.clearTimeout(timer);
    }, [visible, result]);

    if (!visible || !result || isCalibrating) return null;

    const color = result.valid ? "#00FF00" : "#FF2222";
    const problems = Object.entries(result.cameras).filter(([, c]) => c.status !== "ok");

    return (
        <div
            onClick={() => setVisible(false)}
            style={{
                position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 21,
                background: "rgba(0,0,0,0.85)", borderRadius: 8, padding: "8px 18px", cursor: "pointer",
                border: `4px solid ${color}`, color, fontWeight: 700, textAlign: "center", lineHeight: 1.3,
                width: "max-content", maxWidth: "95%",
            }}
            title="Click to dismiss"
        >
            <div style={{fontSize: 28}}>
                {result.valid ? "CALIBRATION STILL VALID" : "CAMERAS MOVED: RECALIBRATE"}
            </div>
            {problems.length > 0 && (
                <div style={{fontSize: 18}}>{problems.map(([id, c]) => describe(label(id), c)).join(" · ")}</div>
            )}
        </div>
    );
};
