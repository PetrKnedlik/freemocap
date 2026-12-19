import {createListenerMiddleware} from '@reduxjs/toolkit';
import {RootState} from './types';
import {saveToStorage} from './persistence';

export const persistenceListenerMiddleware = createListenerMiddleware();

// How long to wait after the last change before writing to localStorage.
// Rapid sequential actions (e.g. dragging a slider) collapse into one write.
const DEBOUNCE_MS = 300;

// ─── activeRecording ──────────────────────────────────────────────────────────
// Only persist the 3 user-meaningful fields; 'origin' is transient.
persistenceListenerMiddleware.startListening({
    predicate: (_, curr, prev) => {
        const c = (curr as RootState).activeRecording;
        const p = (prev as RootState).activeRecording;
        return c.recordingName !== p.recordingName
            || c.baseDirectory !== p.baseDirectory
            || c.layoutPreset !== p.layoutPreset;
    },
    effect: async (_, api) => {
        api.cancelActiveListeners();
        await api.delay(DEBOUNCE_MS);
        const s = api.getState() as RootState;
        saveToStorage('activeRecording', {
            recordingName: s.activeRecording.recordingName,
            baseDirectory: s.activeRecording.baseDirectory,
            layoutPreset: s.activeRecording.layoutPreset,
        });
    },
});

persistenceListenerMiddleware.startListening({
    predicate: (_, curr, prev) =>
        (curr as RootState).blender.blenderExePath !== (prev as RootState).blender.blenderExePath,
    effect: async (_, api) => {
        saveToStorage('blender.exePath', (api.getState() as RootState).blender.blenderExePath);
    },
});

// ─── recording.directory ──────────────────────────────────────────────────────
persistenceListenerMiddleware.startListening({
    predicate: (_, curr, prev) =>
        (curr as RootState).recording.recordingDirectory !== (prev as RootState).recording.recordingDirectory,
    effect: async (_, api) => {
        api.cancelActiveListeners();
        await api.delay(DEBOUNCE_MS);
        saveToStorage('recording.directory', (api.getState() as RootState).recording.recordingDirectory);
    },
});
