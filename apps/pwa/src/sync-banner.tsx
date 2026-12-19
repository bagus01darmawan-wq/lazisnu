import type { ReactNode } from 'react';

export type SyncBannerStatus = 'synced' | 'offline' | 'syncing' | 'failed';

const config: Record<SyncBannerStatus, { text: string; icon: ReactNode; className: string }> = {
  synced: {
    text: 'Semua data tersinkronisasi',
    className: 'synced',
    icon: (
      <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10zM9 12l2 2 4-4" />
    ),
  },
  offline: {
    text: 'Data tersimpan di perangkat',
    className: 'offline',
    icon: <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10zM4 4l16 16" />,
  },
  syncing: {
    text: 'Menyinkronkan data...',
    className: 'syncing',
    icon: (
      <>
        <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
        <path d="M9.5 21l2-2-2-2m5 4l2-2-2-2" />
      </>
    ),
  },
  failed: {
    text: 'Data belum tersinkronisasi',
    className: 'failed',
    icon: (
      <>
        <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
        <path d="M12 9.5v4m0 2h.01" />
      </>
    ),
  },
};

export function SyncBanner({ status, text, subtext, count, onPress }: {
  status: SyncBannerStatus;
  text?: string;
  subtext?: string;
  count?: number;
  onPress?: () => void;
}) {
  const state = config[status];
  const displayText = text || (count && count > 0 && status !== 'synced'
    ? `${count} data belum tersinkronisasi`
    : state.text);
  const inner = (
    <>
      <svg className="sync-banner-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {state.icon}
      </svg>
      <span className="sync-banner-text">
        <strong>{displayText}</strong>
        {subtext && <small>{subtext}</small>}
      </span>
      {onPress && (
        <svg className="sync-banner-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      )}
    </>
  );
  if (onPress) {
    return (
      <button type="button" className={'sync-banner ' + state.className} onClick={onPress}>
        {inner}
      </button>
    );
  }
  return <div className={'sync-banner ' + state.className}>{inner}</div>;
}
