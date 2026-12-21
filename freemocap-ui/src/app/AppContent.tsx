import * as React from 'react';
import { HashRouter } from 'react-router-dom';
import { BasePanelLayout } from "@/layout/BasePanelLayout";
import { useAppDispatch } from "@/store";
import { BaseContentRouter } from "@/layout/content/BaseContentRouter";
import PipelineProgressSnackbar from "@/components/pipeline-progress/PipelineProgressSnackbar";
import { PlaybackProvider } from "@/components/playback/PlaybackContext";
import { fetchAllRecordings } from "@/store/slices/recording-status/recording-status-thunks";
import { WelcomeModal } from "@/components/ui-components/WelcomeModal";
import { SettingsModal } from "@/components/ui-components/SettingsModal";
import { TutorialProvider, TourController } from "@/components/tutorial";

export const AppContent = function () {
    const dispatch = useAppDispatch();
    const [welcomeOpen, setWelcomeOpen] = React.useState(false);
    const [settingsOpen, setSettingsOpen] = React.useState(false);

    // The native menu's "Settings…" fires this event (see useMenuActions).
    React.useEffect(() => {
        const openSettings = () => setSettingsOpen(true);
        window.addEventListener('open-settings', openSettings);
        return () => window.removeEventListener('open-settings', openSettings);
    }, []);

    React.useEffect(() => {
        dispatch(fetchAllRecordings());
    }, [dispatch]);

    return (
        <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <TutorialProvider>
                <PlaybackProvider>
                    <BasePanelLayout onOpenWelcome={() => setWelcomeOpen(true)}>
                        <BaseContentRouter />
                    </BasePanelLayout>
                    <WelcomeModal open={welcomeOpen} onClose={() => setWelcomeOpen(false)} />
                    <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
                    <TourController />
                </PlaybackProvider>
            </TutorialProvider>
            <PipelineProgressSnackbar />
        </HashRouter>
    );
}
