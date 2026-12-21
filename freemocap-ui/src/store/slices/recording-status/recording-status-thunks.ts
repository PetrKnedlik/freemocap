import {createAsyncThunk} from '@reduxjs/toolkit';
import {RootState} from '@/store/types';
import {serverUrls} from '@/services';
import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';
import {RecordingStatus, RecordingStatusSummary} from '@/types/recording-status';
import {RecordingLayoutValidation} from '@/store/slices/active-recording/recording-structure';

export interface RecordingListEntry {
    name: string;
    path: string;
    video_count: number;
    total_size_bytes: number;
    created_timestamp: string | null;
    total_frames: number | null;
    duration_seconds: number | null;
    fps: number | null;
    status_summary: RecordingStatusSummary;
    status: RecordingStatus | null;
    layout_validation: RecordingLayoutValidation | null;
    notes: RecordingNotes;
}

export interface RecordingNotes {
    label: string;
    processed: boolean;
    reference_video: string;
    blend_name: string;
}

export const saveRecordingNotes = createAsyncThunk<
    { path: string },
    { path: string; notes: Partial<RecordingNotes> },
    { state: RootState; rejectValue: string }
>(
    'recordingStatus/saveNotes',
    async ({path, notes}, {rejectWithValue}) => {
        try {
            const response = await fetch(serverUrls.endpoints.playbackNotes, {
                method: 'PUT',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({recordingFolderPath: path, ...notes}),
            });
            if (!response.ok) return rejectWithValue(await getDetailedErrorMessage(response));
            return {path};
        } catch (e) {
            return rejectWithValue(e instanceof Error ? e.message : 'Unknown error');
        }
    }
);

export const fetchRecordingStatus = createAsyncThunk<
    { recordingId: string; status: RecordingStatus },
    { recordingId: string; recordingParentDirectory?: string | null },
    { state: RootState; rejectValue: { recordingId: string; error: string } }
>(
    'recordingStatus/fetch',
    async ({recordingId, recordingParentDirectory}, {rejectWithValue}) => {
        try {
            const base = serverUrls.endpoints.playbackRecordingStatus(recordingId);
            const url = recordingParentDirectory
                ? `${base}?recording_parent_directory=${encodeURIComponent(recordingParentDirectory)}`
                : base;
            const response = await fetch(url);
            if (!response.ok) {
                return rejectWithValue({recordingId, error: await getDetailedErrorMessage(response)});
            }
            const status = (await response.json()) as RecordingStatus;
            return {recordingId, status};
        } catch (e) {
            return rejectWithValue({
                recordingId,
                error: e instanceof Error ? e.message : 'Unknown error',
            });
        }
    }
);

export const fetchAllRecordings = createAsyncThunk<
    { recordings: RecordingListEntry[]; fetchedAt: number; limit: number; hasMore: boolean },
    { recordingParentDirectory?: string | null; limit?: number } | undefined,
    { state: RootState }
>(
    'recordingStatus/fetchAll',
    async (options, {getState}) => {
        const limit = options?.limit ?? getState().recordingStatus.recordingsLimit;
        const params = new URLSearchParams();
        if (options?.recordingParentDirectory) {
            params.set('recording_parent_directory', options.recordingParentDirectory);
        }
        params.set('limit', String(limit + 1));
        const qs = params.toString();
        const url = `${serverUrls.endpoints.playbackRecordings}${qs ? `?${qs}` : ''}`;
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to fetch recordings: ${response.status}`);
        }
        const recordings: RecordingListEntry[] = await response.json();
        return {
            recordings: recordings.slice(0, limit),
            fetchedAt: Date.now(),
            limit,
            hasMore: recordings.length > limit,
        };
    }
);
