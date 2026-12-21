import React from 'react';
import { useAppVersion } from '@/hooks/useAppVersion';
import { EXTERNAL_URLS } from '@/constants/external-urls';
import ButtonSm from '@/components/ui-components/ButtonSm';

interface VersionChipProps {
    variant?: 'compact' | 'full';
    className?: string;
    style?: React.CSSProperties;
}

export const VersionChip: React.FC<VersionChipProps> = ({ variant = 'full', className, style }) => {
    const version = useAppVersion();

    if (!version) return null;

    return (
        <div className={`version-button-container flex-start flex flex-col items-center gap-0${className ? ` ${className}` : ''}`} style={style}>
            <ButtonSm
                text={`v${version}`}
                textColor="text-gray"
                className="version-badge"
            />
            <ButtonSm
                text="Releases"
                onClick={() => window.open(EXTERNAL_URLS.GITHUB_RELEASES, '_blank')}
                textColor="text-gray"
                className="externallink"
                tooltip={true}
                tooltipText="view all releases on GitHub"
                tooltipPosition="pos-right"
            />
        </div>
    );
};
