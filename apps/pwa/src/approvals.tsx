import { useEffect, useRef, useState } from 'react';
import { ApiError } from './api.ts';
import { StackHeader } from './app-header.tsx';
import { failureMessage, time } from './domain.ts';
import { officeApi } from './office-api.ts';
import type { DraftDetail, PeriodDraft } from './office-api.ts';
import { formatPeriod, PeriodControls } from './period-controls.tsx';
import { OptionList } from './option-list.tsx';

const draftStatus = { PENDING: 'Menunggu persetujuan', ESCALATED: 'Menunggu lama', APPROVED: 'Disetujui' };
const periodStatus: Record<string, string> = {
  OPEN: 'Terbuka', TOLERANCE: 'Masa toleransi', LOCKED: 'Dikunci', DIBUKA_SEBAGIAN: 'Dibuka sebagian',
};

function DraftReview({ account, draft, offline, onBack, onApproved, canEdit }: {
  account: string;
  draft: PeriodDraft;
  offline: boolean;
  onBack: () => void;
  onApproved: (created: number) => void;
  canEdit: boolean;
}) {
  const [detail, setDetail] = useState<DraftDetail>();
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const approving = useRef(false);
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [selectedOfficer, setSelectedOfficer] = useState<string | null>(null);
  const [itemBusy, setItemBusy] = useState(false);
  const [itemError, setItemError] = useState('');

  function toggleEdit(itemId: string) {
    setEditItemId(current => (current === itemId ? null : itemId));
    setSelectedOfficer(null);
    setItemError('');
  }
  function cancelEdit() {
    setEditItemId(null);
    setSelectedOfficer(null);
  }
  async function saveReassign(itemId: string) {
    if (!selectedOfficer || itemBusy) return;
    setItemBusy(true);
    setItemError('');
    try {
      await officeApi.updateDraftItem(account, itemId, selectedOfficer);
      cancelEdit();
      setRevision(value => value + 1);
    } catch (failure) {
      setItemError(failureMessage(failure));
    } finally {
      setItemBusy(false);
    }
  }
  async function removeItem(itemId: string) {
    if (itemBusy) return;
    if (!window.confirm('Keluarkan kaleng ini dari draf penugasan?')) return;
    setItemBusy(true);
    setItemError('');
    try {
      await officeApi.deleteDraftItem(account, itemId);
      setRevision(value => value + 1);
    } catch (failure) {
      setItemError(failureMessage(failure));
    } finally {
      setItemBusy(false);
    }
  }

  useEffect(() => {
    if (offline) return;
    let active = true;
    setDetail(undefined);
    setLoadError('');
    void officeApi.draft(account, draft.id).then(data => {
      if (active) setDetail(data);
    }).catch(failure => {
      if (active) {
        setDetail(undefined);
        setLoadError(failureMessage(failure));
      }
    });
    return () => { active = false; };
  }, [account, draft.id, offline, revision]);

  async function approve() {
    if (approving.current || detail?.status !== 'DRAFT' || offline || !navigator.onLine) return;
    approving.current = true;
    setBusy(true);
    setActionError('');
    try {
      const result = await officeApi.approve(account, draft.id);
      if (result?.draft_id !== draft.id || result.period !== draft.period || !Number.isInteger(result.created_assignments)) {
        throw new Error('Status persetujuan belum terkonfirmasi. Rincian draf sedang dimuat ulang.');
      }
      onApproved(result.created_assignments);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'PREVIOUS_PERIOD_NOT_SETTLED') {
        setActionError('Periode sebelumnya perlu dituntaskan sebelum draf ini bisa disetujui.');
      } else if (failure instanceof ApiError && (failure.status === 0 || failure.status >= 500)) {
        setActionError('Status persetujuan belum terkonfirmasi. Periksa status draf yang dimuat ulang sebelum mencoba lagi.');
      } else {
        setActionError(failureMessage(failure));
      }
      setDetail(undefined);
      setRevision(value => value + 1);
    } finally {
      setBusy(false);
      approving.current = false;
    }
  }

  return (
    <section className="panel" aria-labelledby="draft-title">
      <StackHeader title={draft.branch_name || 'Draf penugasan'} backLabel="Kembali ke persetujuan" titleId="draft-title" disabled={busy} onBack={onBack} />
      <p className="muted">{formatPeriod(draft.period)}</p>
      {offline && <p className="notice">Sambungkan internet untuk membaca dan menyetujui draf.</p>}
      {actionError && <p className="alert" role="alert">{actionError}</p>}
      {!offline && loadError && (
        <div className="office-stack">
          <p className="alert" role="alert">{loadError}</p>
          <button className="secondary" type="button" onClick={() => setRevision(value => value + 1)}>Muat ulang draf</button>
        </div>
      )}
      {!offline && !loadError && !detail && <p className="muted" role="status">Memuat rincian draf…</p>}
      {!offline && detail && (
        <>
          <p className={'status ' + (detail.status === 'APPROVED' ? 'synced' : 'queued')}>
            {detail.status === 'APPROVED' ? draftStatus.APPROVED : draftStatus[draft.event_kind]}
          </p>
          <dl className="amount-list">
            <div><dt>Disiapkan</dt><dd>{time.format(Date.parse(detail.prepared_at))}</dd></div>
            {detail.approved_at && <div><dt>Disetujui</dt><dd>{time.format(Date.parse(detail.approved_at))}</dd></div>}
            {detail.approved_by_role && (
              <div><dt>Disetujui oleh</dt><dd>{detail.approved_by_role === 'STAF_KEUANGAN' ? 'Staf Keuangan' : 'Staf Pengumpulan'}</dd></div>
            )}
          </dl>
          <h2>Rincian penugasan</h2>
          {detail.items.length === 0 && <p className="muted">Draf ini belum memuat kaleng.</p>}
          {itemError && <p className="alert" role="alert">{itemError}</p>}
          <ul className="task-list">
            {detail.items.map(item => (
              <li className="history-item" key={item.id}>
                <div className="history-top">
                  <div><strong>{item.owner_name || 'Kaleng'}</strong><small>{item.officer_name || 'Nama petugas belum tersedia'}</small></div>
                  {item.qr_code && <span className="code">{item.qr_code}</span>}
                </div>
                {canEdit && detail.status === 'DRAFT' && (
                  <div className="field-actions">
                    <button type="button" className="secondary" disabled={itemBusy} onClick={() => toggleEdit(item.id)}>Ganti petugas</button>
                    <button type="button" className="danger-outline" disabled={itemBusy} onClick={() => void removeItem(item.id)}>Keluarkan</button>
                  </div>
                )}
                {canEdit && editItemId === item.id && (
                  <div className="office-stack">
                    <OptionList
                      ariaLabel="Kandidat petugas"
                      options={(detail.candidates ?? []).map(candidate => ({ value: candidate.id, label: candidate.name }))}
                      value={selectedOfficer}
                      onChange={setSelectedOfficer}
                    />
                    <div className="field-actions">
                      <button type="button" className="primary" disabled={itemBusy || !selectedOfficer} onClick={() => void saveReassign(item.id)}>Simpan petugas</button>
                      <button type="button" className="secondary" disabled={itemBusy} onClick={cancelEdit}>Batal</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {detail.status === 'DRAFT' && (
            <div className="field-actions">
              <p className="muted">Persetujuan menerbitkan tugas ke petugas sesuai draf ini.</p>
              <button className="primary" type="button" disabled={busy} onClick={() => { if (window.confirm('Setujui draf ini? Tugas penugasan akan dibuat untuk petugas.')) void approve(); }}>
                {busy ? 'Menyetujui…' : 'Setujui draf'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ApprovalPage({ account, offline, role }: { account: string; offline: boolean; role?: string }) {
  // SK (Keuangan) membaca + menyetujui draf; ubah/hapus item hanya SP.
  const canEdit = role !== 'STAF_KEUANGAN';
  const [period, setPeriod] = useState<string>();
  const [content, setContent] = useState<Awaited<ReturnType<typeof officeApi.approvals>>>();
  const [draft, setDraft] = useState<PeriodDraft>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [approvingId, setApprovingId] = useState<string>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (offline) {
      setContent(undefined);
      setBusy(false);
      return;
    }
    let active = true;
    setContent(undefined);
    setBusy(true);
    setError('');
    void officeApi.approvals(account, period, role).then(data => {
      if (active) setContent(data);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [account, period, offline, revision]);

  function back() {
    setDraft(undefined);
    setRevision(value => value + 1);
  }

  async function approveFromList(item: PeriodDraft) {
    if (approvingId || busy || offline || !navigator.onLine) return;
    if (!window.confirm('Setujui draf ini? Tugas penugasan akan dibuat untuk petugas.')) return;
    setApprovingId(item.id);
    setNotice('');
    setError('');
    try {
      const result = await officeApi.approve(account, item.id);
      if (result?.draft_id !== item.id || result.period !== item.period
        || !Number.isInteger(result.created_assignments)) {
        throw new Error('Status persetujuan belum terkonfirmasi. Muat ulang daftar sebelum mencoba lagi.');
      }
      setNotice('Draf disetujui. ' + result.created_assignments + ' tugas aktif dibuat.');
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'PREVIOUS_PERIOD_NOT_SETTLED') {
        setError('Periode sebelumnya perlu dituntaskan sebelum draf ini bisa disetujui.');
      } else {
        setError(failureMessage(failure));
      }
    } finally {
      setApprovingId(undefined);
      setRevision(value => value + 1);
    }
  }

  if (draft) return (
    <DraftReview account={account} draft={draft} offline={offline} canEdit={canEdit} onBack={back} onApproved={created => {
      setNotice('Draf disetujui. ' + created + ' tugas aktif dibuat.');
      back();
    }} />
  );

  const shownPeriod = period ?? content?.period;
  const summary = content?.summary;

  return (
    <section className="office-stack" aria-labelledby="approval-title">
      <div className="section-title setoran-heading">
        <div><h1 id="approval-title">Persetujuan tugas</h1>{shownPeriod && <p>{formatPeriod(shownPeriod)}</p>}</div>
        <button className="secondary" type="button" disabled={busy || offline} onClick={() => setRevision(value => value + 1)}>
          Muat ulang
        </button>
      </div>
      {shownPeriod && <PeriodControls period={shownPeriod} disabled={busy || offline} onChange={next => {
        setNotice('');
        setPeriod(next);
      }} />}
      {offline && <p className="notice">Sambungkan internet untuk membuka persetujuan tugas.</p>}
      {busy && <p className="muted" role="status">Memuat persetujuan…</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && !offline && <p className="alert" role="alert">{error}</p>}
      {!offline && content && (
        <>
          {summary && (
          <section className="panel" aria-labelledby="approval-summary">
            <h2 id="approval-summary">Ringkasan {summary.scope.kind === 'PROGRAM_MWC' ? 'Program MWC' : 'ranting'}</h2>
            <p className="muted">{periodStatus[summary.period_status] ?? summary.period_status}
              {summary.in_tolerance && summary.period_status !== 'LOCKED' && ' · ' + summary.days_to_lock + ' hari menuju penguncian'}
              {summary.period_status === 'OPEN' && summary.days_to_due > 0 && !summary.in_tolerance
                && ' · ' + summary.days_to_due + ' hari menuju batas penjemputan'}
            </p>
            <dl className="amount-list">
              <div><dt>Menunggu persetujuan</dt><dd>{summary.drafts.pending}</dd></div>
              <div><dt>Menunggu lama (&gt;24 jam)</dt><dd>{summary.drafts.escalated}</dd></div>
              <div><dt>Disetujui</dt><dd>{summary.drafts.approved}</dd></div>
              <div><dt>Tugas aktif</dt><dd>{summary.tugas_active}</dd></div>
              <div><dt>Setoran petugas final</dt><dd>{summary.ppk.final_count} dari {summary.ppk.total_count}</dd></div>
            </dl>
          </section>
          )}
          <section className="setoran-section" aria-labelledby="drafts-title">
            <h2 id="drafts-title">Draf penugasan</h2>
            {!content.drafts.length && <p className="empty">Belum ada draf untuk periode ini.</p>}
            <ul className="task-list">
              {content.drafts.map(item => (
                <li key={item.id} className="approval-draft-row">
                  <button className="task-item approval-draft-main" type="button" onClick={() => { setNotice(''); setDraft(item); }}>
                    <span>
                      <strong>{item.branch_name || 'Draf penugasan'}</strong>
                      <small>{item.item_count} kaleng · {formatPeriod(item.period)}</small>
                    </span>
                    <span className={'status ' + (item.status === 'APPROVED' ? 'synced' : 'queued')}>{draftStatus[item.event_kind]}</span>
                  </button>
                  {item.status !== 'APPROVED' && (
                    <button className="primary approval-draft-approve" type="button"
                      disabled={approvingId === item.id || busy || offline}
                      onClick={() => void approveFromList(item)}>
                      {approvingId === item.id ? 'Menyetujui…' : 'Setujui'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </section>
  );
}
