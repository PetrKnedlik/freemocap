import {createSlice, PayloadAction} from '@reduxjs/toolkit';
import {RootState} from '@/store/types';
import {detectBlender, exportRecordingToBlender, openRecordingInBlender} from './blender-thunks';
import {loadFromStorage} from '@/store/persistence';

export interface BlenderState {
    blenderExePath: string | null;
    detectedBlenderExePath: string | null;
    isExporting: boolean;
    isDetecting: boolean;
    hasDetected: boolean;
    isOpening: boolean;
    lastBlendFilePath: string | null;
    error: string | null;
}

const initialState: BlenderState = {
    blenderExePath: loadFromStorage<string | null>('blender.exePath', null),
    detectedBlenderExePath: null,
    isExporting: false,
    isDetecting: false,
    hasDetected: false,
    isOpening: false,
    lastBlendFilePath: null,
    error: null,
};

export const blenderSlice = createSlice({
    name: 'blender',
    initialState,
    reducers: {
        blenderExePathChanged: (state, action: PayloadAction<string | null>) => {
            state.blenderExePath = action.payload;
        },
        blenderExePathCleared: (state) => {
            state.blenderExePath = null;
        },
        blenderErrorCleared: (state) => {
            state.error = null;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(detectBlender.pending, (state) => {
                state.isDetecting = true;
                state.error = null;
            })
            .addCase(detectBlender.fulfilled, (state, action) => {
                state.isDetecting = false;
                state.hasDetected = true;
                state.detectedBlenderExePath = action.payload.blenderExePath ?? null;
            })
            .addCase(detectBlender.rejected, (state, action) => {
                state.isDetecting = false;
                state.hasDetected = true;
                state.error = action.payload || 'Failed to detect Blender';
            });

        builder
            .addCase(exportRecordingToBlender.pending, (state) => {
                state.isExporting = true;
                state.error = null;
            })
            .addCase(exportRecordingToBlender.fulfilled, (state, action) => {
                state.isExporting = false;
                state.lastBlendFilePath = action.payload.blenderFilePath ?? null;
            })
            .addCase(exportRecordingToBlender.rejected, (state, action) => {
                state.isExporting = false;
                state.error = action.payload || 'Failed to export to Blender';
            });

        builder
            .addCase(openRecordingInBlender.pending, (state) => {
                state.isOpening = true;
                state.error = null;
            })
            .addCase(openRecordingInBlender.fulfilled, (state, action) => {
                state.isOpening = false;
                if (action.payload.blendFilePath) {
                    state.lastBlendFilePath = action.payload.blendFilePath;
                }
            })
            .addCase(openRecordingInBlender.rejected, (state, action) => {
                state.isOpening = false;
                state.error = action.payload || 'Failed to open Blender';
            });
    },
});

export const selectBlender = (state: RootState) => state.blender;
export const selectBlenderExePath = (state: RootState) =>
    state.blender.blenderExePath ?? state.blender.detectedBlenderExePath;

export const {
    blenderExePathChanged,
    blenderExePathCleared,
    blenderErrorCleared,
} = blenderSlice.actions;

export default blenderSlice.reducer;
