// charuco-overlay-renderer.ts

import {
    BaseOverlayRenderer,
    DrawStyle,
    Point2D
} from "@/services/server/server-helpers/image-overlay/image-overlay-system";
import {
    ArucoMarker,
    CharucoObservation,
    CharucoPoint
} from "@/services/server/server-helpers/image-overlay/charuco-types";
import {TARGET_FRAMES_PER_CAMERA} from "@/services/server/server-helpers/image-overlay/calibration-readiness";

const STATUS_HOLD_MS = 700;

export class CharucoOverlayRenderer extends BaseOverlayRenderer {
    // Charuco-specific styles
    private readonly charucoStyle: DrawStyle = {
        pointColor: '#00FF00',
        pointStroke: '#009600',
        pointRadius: 5,
        lineColor: '#00FF00',
        lineWidth: 2,
        labelColor: '#00FF00',
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 10,
        showLabels: true,
    };

    private readonly arucoStyle: DrawStyle = {
        pointColor: '#FF6400',
        pointStroke: '#C85000',
        pointRadius: 4,
        lineColor: '#FF6400',
        lineWidth: 3,
        labelColor: this.TEXT_COLOR,
        labelStroke: '#FF6400',
        labelFontSize: 14,
        showLabels: true,
    };

    /**
     * Composite charuco overlay onto frame
     */
    public async compositeFrame(
        sourceBitmap: ImageBitmap,
        observation: CharucoObservation | null,
    ): Promise<ImageBitmap> {
        this.prepareCanvas(
            sourceBitmap,
            observation?.metadata.image_width,
            observation?.metadata.image_height,
        );

        if (observation) {
            this.drawCharucoOverlay(observation);
        }

        return this.createBitmap(sourceBitmap);
    }

    private drawCharucoOverlay(observation: CharucoObservation): void {
        this.ctx.save();

        // Draw ArUco markers first (behind Charuco corners)
        this.drawArucoMarkers(observation.aruco_markers);

        // Draw Charuco corners
        this.drawCharucoCorners(observation.charuco_corners);

        // Draw segments if model info is available
        if (this.modelInfo) {
            this.drawCharucoSegments(observation.charuco_corners);
        }

        this.drawStatusFrame(observation);

        // Draw info overlay
        this.drawCharucoInfo(observation);

        if (observation.badge) {
            this.drawBadge(observation.badge);
        }

        this.ctx.restore();
    }

    private drawBadge(badge: NonNullable<CharucoObservation['badge']>): void {
        const { width, height } = this.offscreenCanvas;
        const size = Math.round(Math.min(width, height) * 0.06);
        if (badge.target) {
            const border = Math.round(Math.min(width, height) * 0.03);
            this.ctx.strokeStyle = '#00E5FF';
            this.ctx.lineWidth = border;
            this.ctx.strokeRect(border * 2.5, border * 2.5, width - border * 5, height - border * 5);
        }
        const text = `${Math.min(badge.frames, TARGET_FRAMES_PER_CAMERA)}/${TARGET_FRAMES_PER_CAMERA} · ${badge.criteria}/4 · L${badge.linked ? '✓' : '✗'}`;
        this.ctx.font = `bold ${size}px sans-serif`;
        this.ctx.textAlign = 'right';
        this.ctx.textBaseline = 'top';
        this.ctx.lineWidth = Math.max(3, size / 6);
        this.ctx.strokeStyle = '#000000';
        this.ctx.fillStyle = badge.done ? '#00FF00' : '#FFFFFF';
        const x = width - size * 1.2;
        const y = size * 1.2;
        this.ctx.strokeText(text, x, y);
        this.ctx.fillText(text, x, y);
    }

    private readonly lastSeen = new Map<string, { good: number; partial: number }>();

    private statusColor(observation: CharucoObservation): string {
        const { n_charuco_detected, n_charuco_total, n_aruco_detected } = observation.metadata;
        const now = performance.now();
        const seen = this.lastSeen.get(observation.camera_id) ?? { good: -Infinity, partial: -Infinity };
        if (n_charuco_detected >= Math.max(1, n_charuco_total - 1)) seen.good = now;
        else if (n_charuco_detected > 0 || n_aruco_detected > 0) seen.partial = now;
        this.lastSeen.set(observation.camera_id, seen);
        if (now - seen.good < STATUS_HOLD_MS) return '#00FF00';
        if (now - seen.partial < STATUS_HOLD_MS) return '#FF9900';
        return '#FF2222';
    }

    private drawStatusFrame(observation: CharucoObservation): void {
        const color = this.statusColor(observation);
        const { width, height } = this.offscreenCanvas;
        const border = Math.round(Math.min(width, height) * 0.04);
        this.ctx.strokeStyle = color;
        this.ctx.lineWidth = border;
        this.ctx.strokeRect(border / 2, border / 2, width - border, height - border);

        const xs: number[] = [];
        const ys: number[] = [];
        for (const c of observation.charuco_corners) {
            xs.push(c.x * this.scaleX);
            ys.push(c.y * this.scaleY);
        }
        for (const m of observation.aruco_markers) {
            for (const [x, y] of m.corners) {
                xs.push(x * this.scaleX);
                ys.push(y * this.scaleY);
            }
        }
        const finite = (v: number) => Number.isFinite(v);
        const fx = xs.filter(finite);
        const fy = ys.filter(finite);
        if (fx.length === 0 || fy.length === 0) return;
        const pad = border;
        const x0 = Math.min(...fx) - pad;
        const y0 = Math.min(...fy) - pad;
        this.ctx.lineWidth = Math.max(4, border / 2);
        this.ctx.strokeRect(x0, y0, Math.max(...fx) + pad - x0, Math.max(...fy) + pad - y0);
    }

    private drawCharucoCorners(corners: CharucoPoint[]): void {
        if (corners.length === 0) return;

        const { scaleX, scaleY } = this;

        // Convert CharucoPoint[] to Point2D[], scaled to bitmap pixel space
        const points: Point2D[] = corners.map(corner => ({
            x: corner.x * scaleX,
            y: corner.y * scaleY,
            id: corner.id,
        }));

        this.drawPoints(points, this.charucoStyle);
    }

    private drawCharucoSegments(corners: CharucoPoint[]): void {
        if (!this.modelInfo || corners.length === 0) return;

        const { scaleX, scaleY } = this;

        // Create a map of corner ID to Point2D, scaled to bitmap pixel space
        const pointMap = new Map<string | number, Point2D>();
        for (const corner of corners) {
            pointMap.set(corner.id.toString(), {
                x: corner.x * scaleX,
                y: corner.y * scaleY,
                id: corner.id,
            });
        }

        // Get segments from model info
        const bodyAspect = this.modelInfo.aspects['body'];
        if (bodyAspect?.segment_connections) {
            this.drawSegments(pointMap, bodyAspect.segment_connections, {
                ...this.charucoStyle,
                lineColor: 'rgba(0, 255, 0, 0.5)',  // Semi-transparent green
                lineWidth: 1,
            });
        }
    }

    private drawArucoMarkers(markers: ArucoMarker[]): void {
        if (markers.length === 0) return;

        const { scaleX, scaleY } = this;

        for (const marker of markers) {
            const scaledCorners = marker.corners.map(
                ([x, y]) => [x * scaleX, y * scaleY] as [number, number]
            );
            this.drawPolygon(
                scaledCorners,
                this.arucoStyle,
                true,
                marker.id.toString()
            );
        }
    }

    private drawCharucoInfo(observation: CharucoObservation): void {
        const { metadata, frame_number } = observation;

        // Build status info
        let statusText = '';
        let statusColor = '';
        if (metadata.n_charuco_detected === 0 && metadata.n_aruco_detected === 0) {
            statusText = '⚠ NO BOARD DETECTED';
            statusColor = '#FF4444';
        } else if (metadata.n_charuco_detected < Math.max(1, metadata.n_charuco_total - 1)) {
            statusText = '⚠ INSUFFICIENT CORNERS';
            statusColor = '#FFAA00';
        } else {
            statusText = '✔ BOARD DETECTED';
            statusColor = '#00FF00';
        }

        const additionalInfo = [
            `Charuco: ${metadata.n_charuco_detected}/${metadata.n_charuco_total} | ` +
            `ArUco: ${metadata.n_aruco_detected}/${metadata.n_aruco_total}` +
            (metadata.has_pose ? ' | POSE ✔' : ''),
            statusText,
        ];

        // Draw background and info
        this.ctx.fillStyle = this.INFO_BG;
        this.ctx.fillRect(5, 5, 500, 85);

        this.drawText(
            `Frame: ${frame_number}`,
            10,
            25,
            14,
            this.TEXT_COLOR,
            this.TEXT_STROKE,
            2
        );

        this.drawText(
            additionalInfo[0],
            10,
            50,
            14,
            this.TEXT_COLOR,
            this.TEXT_STROKE,
            2
        );

        this.drawText(
            additionalInfo[1],
            10,
            75,
            16,
            statusColor,
            this.TEXT_STROKE,
            2
        );
    }
}