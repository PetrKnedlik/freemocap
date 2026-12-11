import {useCallback, useEffect} from 'react';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {
    blenderErrorCleared,
    blenderExePathChanged,
    blenderExePathCleared,
    detectBlender,
    exportRecordingToBlender,
    openRecordingInBlender,
    selectBlender,
    selectBlenderExePath,
} from '@/store/slices/blender';

export function useBlender() {
    const dispatch = useAppDispatch();
    const blender = useAppSelector(selectBlender);
    const effectiveBlenderExePath = useAppSelector(selectBlenderExePath);

    useEffect(() => {
        if (!blender.hasDetected && !blender.isDetecting) {
            void dispatch(detectBlender());
        }
    }, [dispatch, blender.hasDetected, blender.isDetecting]);

    const redetectBlender = useCallback(() => {
        void dispatch(detectBlender());
    }, [dispatch]);

    const setBlenderExePath = useCallback(
        (path: string | null) => {
            dispatch(blenderExePathChanged(path));
        },
        [dispatch]
    );

    const clearBlenderExePath = useCallback(() => {
        dispatch(blenderExePathCleared());
    }, [dispatch]);

    const triggerBlenderExport = useCallback(
        (recordingFolderPath?: string) => {
            return dispatch(
                exportRecordingToBlender(
                    recordingFolderPath ? {recordingFolderPath} : undefined
                )
            );
        },
        [dispatch]
    );

    const triggerOpenInBlender = useCallback(
        (recordingFolderPath?: string) => {
            return dispatch(
                openRecordingInBlender(
                    recordingFolderPath ? {recordingFolderPath} : undefined
                )
            );
        },
        [dispatch]
    );

    const clearError = useCallback(() => {
        dispatch(blenderErrorCleared());
    }, [dispatch]);

    return {
        blenderExePath: blender.blenderExePath,
        detectedBlenderExePath: blender.detectedBlenderExePath,
        effectiveBlenderExePath,
        isExporting: blender.isExporting,
        isDetecting: blender.isDetecting,
        isOpening: blender.isOpening,
        lastBlendFilePath: blender.lastBlendFilePath,
        error: blender.error,
        isUsingManualBlenderPath: blender.blenderExePath !== null,
        redetectBlender,
        setBlenderExePath,
        clearBlenderExePath,
        triggerBlenderExport,
        triggerOpenInBlender,
        clearError,
    };
}
