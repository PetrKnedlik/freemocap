import React, {useCallback, useEffect, useRef, useState} from "react";
import ButtonSm from "@/components/ui-components/ButtonSm";
import IconButton from "@/components/ui-components/IconButton";
import {serverUrls} from "@/services";
import {useBlender} from "@/hooks/useBlender";
import {useAppDispatch} from "@/store";
import {RecordingListEntry, saveRecordingNotes} from "@/store/slices/recording-status/recording-status-thunks";
import {usePlaybackContext} from "@/components/playback/PlaybackContext";
import {useCameraLabel} from "@/utils/cameraLabel";

export interface AnimationClip {
    name: string;
    start: number;
    end: number;
}

export interface ClipBand {
    start: number;
    end: number;
    color: string;
}

export const clipColor = (i: number, alpha = 0.35) => `hsla(${(i * 67) % 360}, 75%, 55%, ${alpha})`;

async function errorText(response: Response): Promise<string> {
    try {
        const data = await response.json();
        return typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail ?? data);
    } catch {
        return `HTTP ${response.status}`;
    }
}

function validate(clips: AnimationClip[], clip: AnimationClip, ignoreIndex = -1): string | null {
    if (!clip.name.trim()) return "Name is required";
    if (clip.end <= clip.start) return "Out must be after In";
    if (clips.some((c, i) => i !== ignoreIndex && c.name === clip.name)) return `Clip "${clip.name}" already exists`;
    return null;
}

export function useClips(recordingPath: string | null | undefined, currentFrame: number) {
    const [clips, setClips] = useState<AnimationClip[]>([]);
    const [markIn, setMarkIn] = useState<number | null>(null);
    const [markOut, setMarkOut] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const frameRef = useRef(currentFrame);
    frameRef.current = currentFrame;

    useEffect(() => {
        setClips([]);
        setMarkIn(null);
        setMarkOut(null);
        setError(null);
        if (!recordingPath) return;
        let cancelled = false;
        fetch(`${serverUrls.endpoints.blenderClips}?recordingFolderPath=${encodeURIComponent(recordingPath)}`)
            .then(async (r) => {
                if (cancelled) return;
                if (!r.ok) {
                    setError(`Could not load clips: ${await errorText(r)}`);
                    return;
                }
                const data: { clips: AnimationClip[] } = await r.json();
                if (!cancelled) setClips(data.clips);
            })
            .catch((e: unknown) => !cancelled && setError(`Could not load clips: ${e instanceof Error ? e.message : String(e)}`));
        return () => {
            cancelled = true;
        };
    }, [recordingPath]);

    const save = useCallback(async (next: AnimationClip[]) => {
        if (!recordingPath) return;
        setClips(next);
        try {
            const r = await fetch(serverUrls.endpoints.blenderClips, {
                method: "PUT",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({recordingFolderPath: recordingPath, clips: next}),
            });
            setError(r.ok ? null : `Save failed: ${await errorText(r)}`);
        } catch (e) {
            setError(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
        }
    }, [recordingPath]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target;
            if ((t instanceof HTMLInputElement && t.type !== "range") || t instanceof HTMLTextAreaElement
                || (t instanceof HTMLElement && t.isContentEditable)) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === "i" || e.key === "I") setMarkIn(frameRef.current);
            else if (e.key === "o" || e.key === "O") setMarkOut(frameRef.current);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const bands: ClipBand[] = clips.map((c, i) => ({start: c.start, end: c.end, color: clipColor(i)}));
    if (markIn !== null || markOut !== null) {
        const a = markIn ?? markOut ?? 0;
        const b = markOut ?? markIn ?? 0;
        bands.push({start: Math.min(a, b), end: Math.max(a, b), color: "rgba(255, 255, 255, 0.3)"});
    }

    return {clips, markIn, markOut, setMarkIn, setMarkOut, error, setError, save, bands};
}

export type ClipsState = ReturnType<typeof useClips>;

interface ClipPanelProps {
    state: ClipsState;
    recordingPath: string | null | undefined;
    rec: RecordingListEntry | undefined;
    currentFrame: number;
    onSeek: (frame: number) => void;
}

export const ClipPanel: React.FC<ClipPanelProps> = ({state, recordingPath, rec, currentFrame, onSeek}) => {
    const {clips, markIn, markOut, setMarkIn, setMarkOut, error, setError, save} = state;
    const label = useCameraLabel();
    const [name, setName] = useState("");
    const [renameKey, setRenameKey] = useState(0);
    const blendNameRef = useRef<HTMLInputElement>(null);
    const {triggerBlenderExport, isExporting, effectiveBlenderExePath, error: blenderError, lastBlendFilePath} = useBlender();
    const dispatch = useAppDispatch();
    const cameraIds = [...new Set((usePlaybackContext()?.loadedVideos ?? [])
        .map((v) => /\.id-([^.]+)\./.exec(v.filename)?.[1])
        .filter((id): id is string => !!id))].sort();

    const addClip = (): boolean => {
        const clip = {name: name.trim(), start: markIn ?? -1, end: markOut ?? -1};
        if (markIn === null || markOut === null) {
            setError("Set both In and Out first");
            return false;
        }
        const problem = validate(clips, clip);
        if (problem) {
            setError(problem);
            return false;
        }
        void save([...clips, clip].sort((a, b) => a.start - b.start));
        setName("");
        setMarkIn(null);
        setMarkOut(null);
        return true;
    };

    const saveBlendName = async (): Promise<boolean> => {
        const value = blendNameRef.current?.value.trim() ?? "";
        if (!rec || value === rec.notes.blend_name) return true;
        try {
            await dispatch(saveRecordingNotes({path: rec.path, notes: {blend_name: value}})).unwrap();
            return true;
        } catch (err) {
            setError(`Could not save: ${String(err)}`);
            return false;
        }
    };

    const exportBlend = async () => {
        if (recordingPath && await saveBlendName()) void triggerBlenderExport(recordingPath);
    };

    const rename = (index: number, value: string) => {
        const clip = {...clips[index], name: value.trim()};
        if (clip.name === clips[index].name) return;
        const problem = validate(clips, clip, index);
        if (problem) {
            setError(problem);
            setRenameKey((k) => k + 1);
            return;
        }
        void save(clips.map((c, i) => (i === index ? clip : c)));
    };

    return (
        <div className="playback-clip-panel bg-dark br-2 flex flex-col gap-1 p-2 m-1 mt-0">
            <div className="flex flex-row items-center gap-1 flex-wrap">
                <ButtonSm text={`Mark In (I)${markIn !== null ? `: ${markIn}` : ""}`} onClick={() => setMarkIn(currentFrame)}/>
                <ButtonSm text={`Mark Out (O)${markOut !== null ? `: ${markOut}` : ""}`} onClick={() => setMarkOut(currentFrame)}/>
                <input
                    className="input-field text md bg-middark br-1 p-1"
                    placeholder="Clip name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && addClip()) e.currentTarget.blur();
                        else if (e.key === "Escape") e.currentTarget.blur();
                    }}
                />
                <ButtonSm text="Add clip" onClick={addClip} disabled={!recordingPath}/>
                <div className="flex-1"/>
                <span className="text sm text-gray">{clips.length > 0 ? "Only the clips are exported" : "Whole take is exported"}</span>
                {rec && cameraIds.length > 1 && (
                    <select
                        className="input-field text md bg-middark br-1 p-1"
                        title="Video kept in the .blend"
                        value={rec.notes.reference_video}
                        onChange={(e) => void dispatch(saveRecordingNotes({path: rec.path, notes: {reference_video: e.target.value}}))
                            .unwrap().catch((err: unknown) => setError(`Could not save: ${String(err)}`))}
                    >
                        <option value="">Video: first</option>
                        {cameraIds.map((id) => <option key={id} value={id}>Video: {label(id)}</option>)}
                    </select>
                )}
                {rec && (
                    <input
                        key={rec.path}
                        ref={blendNameRef}
                        className="input-field text md bg-middark br-1 p-1"
                        title=".blend file name"
                        placeholder={rec.notes.label || rec.name}
                        defaultValue={rec.notes.blend_name}
                        onBlur={() => void saveBlendName()}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            else if (e.key === "Escape") {
                                e.currentTarget.value = rec.notes.blend_name;
                                e.currentTarget.blur();
                            }
                        }}
                    />
                )}
                <ButtonSm
                    text={isExporting ? "Exporting…" : "Export to Blender"}
                    onClick={() => void exportBlend()}
                    disabled={!recordingPath || !effectiveBlenderExePath || isExporting}
                    className="quaternary"
                />
            </div>
            {error && <p className="text sm" style={{color: "var(--color-danger)"}}>{error}</p>}
            {blenderError && <p className="text sm" style={{color: "var(--color-danger)", whiteSpace: "pre-wrap"}}>{blenderError}</p>}
            {lastBlendFilePath && !isExporting && <p className="text sm text-gray">Last export: {lastBlendFilePath}</p>}
            {clips.map((c, i) => (
                <div key={`${renameKey}-${c.name}-${i}`} className="flex flex-row items-center gap-1">
                    <span style={{width: 10, height: 10, borderRadius: 2, background: clipColor(i, 0.9)}}/>
                    <input
                        className="input-field text md bg-middark br-1 p-1"
                        defaultValue={c.name}
                        onBlur={(e) => rename(i, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    />
                    <button className="button sm br-1 text-gray text md" onClick={() => onSeek(c.start)} title="Seek to start">
                        {c.start}–{c.end}
                    </button>
                    <IconButton
                        icon="close-icon"
                        onClick={() => void save(clips.filter((_, j) => j !== i))}
                        title="Delete clip"
                        className="icon-size-20"
                    />
                </div>
            ))}
        </div>
    );
};
