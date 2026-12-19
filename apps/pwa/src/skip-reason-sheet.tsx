import { useEffect, useState } from 'react';
import { skipReasons } from './domain.ts';
import type { SkipReason } from './domain.ts';
import { OptionList } from './option-list.tsx';

export function SkipReasonSheet({ visible, mode = 'skip', qrCode, loading, onDismiss, onConfirm }: {
  visible: boolean;
  mode?: 'skip' | 'visit';
  qrCode?: string;
  loading?: boolean;
  onDismiss: () => void;
  onConfirm: (reasonCode: SkipReason, notes: string) => void;
}) {
  const [reasonCode, setReasonCode] = useState<SkipReason | ''>('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!visible) {
      setReasonCode('');
      setNotes('');
    }
  }, [visible]);

  if (!visible) return null;

  function dismiss() {
    setReasonCode('');
    setNotes('');
    onDismiss();
  }

  function confirm() {
    if (!reasonCode) return;
    const trimmed = notes.trim();
    setReasonCode('');
    setNotes('');
    onConfirm(reasonCode, trimmed);
  }

  return (
    <div className="sheet-overlay" role="presentation" onClick={dismiss}>
      <section className="skip-reason-sheet" role="dialog" aria-modal="true" aria-labelledby="skip-sheet-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
            <path d="M9 3h6v4H9zM8 12h8m-8 4h6" />
          </svg>
          <h2 id="skip-sheet-title">{mode === 'visit' ? 'Tandai Tidak Dikunjungi' : 'Tandai Tidak Dijemput'}</h2>
          {qrCode && <p className="muted">Kaleng <strong>{qrCode}</strong> untuk periode berjalan</p>}
        </div>
        <p className="sheet-label">Kenapa tidak {mode === 'visit' ? 'dikunjungi' : 'terjemput'}?</p>
        <OptionList
          options={(Object.entries(skipReasons) as Array<[SkipReason, string]>)
            .map(([value, label]) => ({ value, label }))}
          value={reasonCode || null}
          onChange={setReasonCode}
          ariaLabel="Alasan" />
        <label className="sheet-label" htmlFor="skip-notes">Catatan (opsional)</label>
        <textarea id="skip-notes" rows={2} maxLength={255} value={notes} disabled={loading}
          onChange={event => setNotes(event.target.value)} />
        {!reasonCode && <p className="muted sheet-hint">Pilih salah satu alasan untuk menyimpan.</p>}
        <div className="field-actions sheet-actions">
          <button type="button" className="secondary" disabled={loading} onClick={dismiss}>Batal</button>
          <button type="button" className="primary" disabled={!reasonCode || loading} onClick={confirm}>
            {loading ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </section>
    </div>
  );
}
