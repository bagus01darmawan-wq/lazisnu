import type { ReactNode } from 'react';

export function StalePeriodBar({ stalePeriod, offline }: { stalePeriod: boolean; offline?: boolean }) {
  if (!stalePeriod) return null;
  return (
    <div className="stale-period-bar" role="status">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 3h10M7 21h10M8 3c0 4 8 6 8 9s-8 5-8 9M16 3c0 4-8 6-8 9s8 5 8 9" />
      </svg>
      <span>{offline ? 'Periode dari penyimpanan — menunggu koneksi' : 'Periode dari penyimpanan — menyinkronkan…'}</span>
    </div>
  );
}

export function AuthHeader({ title = 'Lembaga Amil Zakat', subtitle = 'Infak dan Sedekah Nahdlatul Ulama' }: {
  title?: string;
  subtitle?: string;
}) {
  return (
    <header className="login-hero">
      <img src="/logo.svg" alt="Lazisnu" />
      <p className="login-tagline">{title}</p>
      <p className="login-tagline-sub">{subtitle}</p>
    </header>
  );
}

export function StackHeader({ title, onBack, backLabel = 'Kembali', titleId, disabled, rightAction }: {
  title: string;
  onBack: () => void;
  backLabel?: string;
  titleId?: string;
  disabled?: boolean;
  rightAction?: ReactNode;
}) {
  return (
    <header className="stack-header">
      <button className="stack-back" type="button" aria-label={backLabel} disabled={disabled} onClick={onBack}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
        <span>{backLabel}</span>
      </button>
      <h1 className="stack-title" id={titleId}>{title}</h1>
      <div className="stack-action">{rightAction}</div>
    </header>
  );
}
