'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Table } from '@/components/ui/Table';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { FileSignature, Download, RefreshCcw, FileCog, Eye, TriangleAlert } from 'lucide-react';
import { PeriodPicker } from '@/components/ui/PeriodPicker';
import { c1Api, type BranchSubmissionDetail, type BaVersion, type BranchBaText } from '@/lib/c1';
import { useOperationalPeriod } from '@/hooks/useOperationalPeriod';

/**
 * Label Indonesia untuk `ppk_submission_status` (schema.ts:17 —
 * DRAFT / PPK_SIGNED / FINAL). Sebelumnya enum mentah ini tampil apa adanya
 * di daftar penyusun PPK.
 */
const PPK_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Belum ditandatangani PPK',
  PPK_SIGNED: 'Ditandatangani PPK',
  FINAL: 'Sah',
};

/**
 * C1-T10 — Berita Acara Ranting: **halaman laporan, baca saja**.
 *
 * Koreksi Pion 23 Sep 2026: Admin Ranting / MWC **tidak menandatangani apa pun**.
 * Serah terima dilakukan oleh **Bendahara Ranting** (STAF_KEUANGAN bercakupan
 * ranting) di aplikasi mobile. Halaman ini hanya melaporkan BA yang sudah terbit
 * (sudah ada serah terima PPK ↔ Bendahara) dan menyediakan berkasnya.
 *
 * Permintaan Pion: tombol **Unduh nonaktif** sampai tombol **Generate** ditekan,
 * dan berkas PDF **dihapus otomatis begitu jendela ditutup** (agar tidak menumpuk
 * di R2). Server tetap penjaga terakhir: gerbang scope, status, dan audit.
 */
export default function SetoranPage() {
  const now = new Date();
  // Periode tampilan berbasis aksi: nilai awal mengikuti `display_period`
  // (periode belum tuntas tertua); pilihan manual lewat picker mengalahkannya.
  const periodContext = useOperationalPeriod();
  const [monthOverride, setMonth] = useState<string | null>(null);
  const [yearOverride, setYear] = useState<string | null>(null);
  const month = monthOverride ?? String(periodContext.displayMonth ?? now.getMonth() + 1);
  const year = yearOverride ?? String(periodContext.displayYear ?? now.getFullYear());
  const [rows, setRows] = useState<BranchSubmissionDetail[]>([]);
  const [selected, setSelected] = useState<BranchSubmissionDetail | null>(null);
  const [versions, setVersions] = useState<BaVersion[]>([]);
  const [loading, setLoading] = useState(true);

  // Jendela BA
  const [baOpen, setBaOpen] = useState(false);
  const [baText, setBaText] = useState<BranchBaText | null>(null);
  const [baLoading, setBaLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloading, setDownloading] = useState(false);
  /**
   * Penghapusan saat modal ditutup berjalan di latar. Kalau user langsung
   * membuka lagi lalu menekan Generate, hasil generate bisa terhapus oleh
   * penghapusan yang masih terbang — jadi ditunggu dulu sebelum generate.
   */
  const pendingDelete = React.useRef<Promise<unknown> | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await c1Api.getBranchSubmissions(Number(year), Number(month));
      if (res.success && res.data) {
        setRows(res.data);
        if (res.data.length === 1) {
          const detail = await c1Api.getBranchSubmission(res.data[0].id);
          if (detail.success && detail.data) {
            setSelected(detail.data);
            const vers = await c1Api.getBranchPdfVersions(detail.data.id);
            if (vers.success && vers.data) setVersions(vers.data);
          }
        } else {
          setSelected(null);
          setVersions([]);
        }
      }
    } catch (error: unknown) {
      const msg = (error as { error?: { message?: string }; message?: string })?.error?.message
        || (error as { message?: string })?.message || 'Gagal memuat laporan BA';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    // react-hooks/set-state-in-effect (React Hooks v6): setState sinkron di efek memicu cascading render; panggil lewat Promise.resolve().then(...).
    void Promise.resolve().then(fetchData);
  }, [fetchData]);

  const openDetail = async (id: string) => {
    try {
      const [detail, vers] = await Promise.all([
        c1Api.getBranchSubmission(id),
        c1Api.getBranchPdfVersions(id),
      ]);
      if (detail.success && detail.data) setSelected(detail.data);
      if (vers.success && vers.data) setVersions(vers.data);
    } catch (error: unknown) {
      const msg = (error as { error?: { message?: string }; message?: string })?.error?.message
        || (error as { message?: string })?.message || 'Gagal memuat rincian';
      toast.error(msg);
    }
  };

  /** Buka jendela BA: muat teks BA (baca saja) + rincian + reset status Generate. */
  const openBa = async (row: BranchSubmissionDetail) => {
    setSelected(row);
    setBaOpen(true);
    setGenerated(false);
    setBaText(null);
    setBaLoading(true);
    try {
      const [detail, text, vers] = await Promise.all([
        c1Api.getBranchSubmission(row.id),
        c1Api.getBranchBeritaAcara(row.id),
        c1Api.getBranchPdfVersions(row.id),
      ]);
      // Baris tabel tidak memuat `ppk_penyusun` — ambil rinciannya.
      if (detail.success && detail.data) setSelected(detail.data);
      if (text.success && text.data) setBaText(text.data);
      if (vers.success && vers.data) setVersions(vers.data);
    } catch (error: unknown) {
      const msg = (error as { error?: { message?: string }; message?: string })?.error?.message
        || (error as { message?: string })?.message || 'Gagal memuat berita acara';
      toast.error(msg);
    } finally {
      setBaLoading(false);
    }
  };

  /**
   * Tutup jendela + bersihkan berkas. Best-effort: kegagalan penghapusan tidak
   * boleh menahan user menutup jendela (server mencatatnya sebagai peringatan).
   */
  const closeBa = () => {
    const target = selected;
    const hadPdf = generated || versions.some((v) => v.isCurrent && v.pdfHash);
    setBaOpen(false);
    setBaText(null);
    setGenerated(false);
    if (target && hadPdf) {
      pendingDelete.current = c1Api.deleteBranchPdf(target.id).catch(() => {
        /* dibersihkan best-effort; server mencatat kegagalan */
      });
    }
  };

  const handleGenerate = async () => {
    if (!selected) return;
    setGenerating(true);
    try {
      // Tunggu penghapusan sebelumnya selesai dulu (lihat pendingDelete).
      if (pendingDelete.current) {
        await pendingDelete.current;
        pendingDelete.current = null;
      }
      const res = await c1Api.generateBranchPdf(selected.id);
      if (res.success) {
        setGenerated(true);
        toast.success('PDF berita acara siap diunduh');
      } else {
        toast.error(res.error?.message || 'Gagal membuat PDF');
      }
    } catch (error: unknown) {
      const msg = (error as { error?: { message?: string }; message?: string })?.error?.message
        || (error as { message?: string })?.message || 'Gagal membuat PDF';
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async () => {
    if (!selected) return;
    setDownloading(true);
    try {
      await c1Api.downloadBranchPdf(selected.id, `BA-${selected.period}-v${selected.version}.pdf`);
      toast.success('Berita acara diunduh');
    } catch (error: unknown) {
      const msg = (error as { error?: { message?: string }; message?: string })?.error?.message
        || (error as { message?: string })?.message || 'Berkas belum siap';
      toast.error(msg);
    } finally {
      setDownloading(false);
    }
  };

  const isIssued = (s: string) => s === 'FINAL' || s === 'FINAL_NOL';

  const columns: ColumnDef<BranchSubmissionDetail, unknown>[] = [
    {
      id: 'period',
      header: 'Periode',
      cell: ({ row }) => <span className="font-semibold text-[#F4F1EA]">{row.original.period}</span>,
    },
    {
      id: 'total',
      header: 'Total',
      cell: ({ row }) => <span className="text-[#F4F1EA]">Rp {Number(row.original.totalAmount).toLocaleString('id-ID')}</span>,
    },
    {
      id: 'share',
      header: 'Share MWC',
      cell: ({ row }) => <span className="text-[#F4F1EA]">Rp {Number(row.original.shareMwc).toLocaleString('id-ID')}</span>,
    },
    {
      id: 'status',
      header: 'Status BA',
      cell: ({ row }) => (
        <Badge variant={isIssued(row.original.status) ? 'success' : 'pending'} className="text-[#F4F1EA]">
          {isIssued(row.original.status) ? 'Sudah diterbitkan' : 'Belum diterbitkan'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs font-bold rounded-lg border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:bg-white/10 hover:text-[#F4F1EA] transition-all"
            onClick={() => openDetail(row.original.id)}>
            Rincian
          </Button>
          {isIssued(row.original.status) ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-3 text-xs font-bold rounded-lg border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:bg-[#EAD19B]/10 hover:text-[#EAD19B] transition-all"
              onClick={() => void openBa(row.original)}>
              <Eye size={13} className="mr-1" />
              Lihat BA
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <FileSignature className="text-[#EAD19B]" size={28} />
          <div>
            <h1 className="text-2xl font-bold text-[#F4F1EA] tracking-tight">Berita Acara</h1>
            <p className="text-[#F4F1EA]/60 text-sm font-medium">
              Laporan BA yang sudah diterbitkan — baca saja
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 items-center justify-between bg-transparent p-4 md:p-5 border-none shadow-none">
        <div className="hidden lg:block lg:flex-1" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-end gap-3 w-full lg:w-auto">
          <PeriodPicker months={[Number(month)]} year={Number(year)} onChange={(m, y) => { setMonth(String(m[0] ?? month)); setYear(String(y)); }} />
          <button
            className="px-4 py-2 h-[36px] rounded-xl text-[11px] font-bold text-[#EAD19B] bg-[#F4F1EA]/10 backdrop-blur-md border border-[#F4F1EA]/20 hover:bg-[#EAD19B]/10 transition-all active:scale-95 flex items-center gap-2"
            onClick={fetchData}>
            <RefreshCcw size={14} strokeWidth={2.5} />
            Muat Ulang
          </button>
        </div>
      </div>

      <Card variant="glass" className="p-0 border-white/5 shadow-2xl overflow-hidden w-full max-w-full transition-all duration-700">
        <div className="overflow-x-auto w-full custom-scrollbar">
          <div className="min-w-[800px] w-full">
            <Table columns={columns} data={rows} loading={loading} variant="glass" />
          </div>
        </div>
      </Card>

      {selected ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card variant="glass" title="Rincian Setoran">
            <p className="text-sm text-[#F4F1EA]/80">Total Rp {Number(selected.totalAmount).toLocaleString('id-ID')} • Bisyaroh Rp {Number(selected.bisyarohTotal).toLocaleString('id-ID')} • Bersih Rp {Number(selected.netAmount).toLocaleString('id-ID')}</p>
            <p className="text-sm text-[#F4F1EA]/80 mt-1">Ekspektasi share Rp {Number(selected.expectedShare).toLocaleString('id-ID')} • Selisih Rp {Number(selected.shareVariance).toLocaleString('id-ID')}
              {selected.varianceReason ? ` • Alasan: ${selected.varianceReason}` : ''}</p>
            <div className="mt-3 space-y-1">
              {(selected.ppkPenyusun || []).map((p) => (
                <p key={p.officerName} className="text-sm text-[#F4F1EA]/70">{p.officerName} — Rp {Number(p.total).toLocaleString('id-ID')} ({PPK_STATUS_LABEL[p.status] ?? p.status})</p>
              ))}
            </div>
          </Card>
          <Card variant="glass" title={`Riwayat BA (${versions.length})`}>
            {versions.map((v) => (
              <p key={v.version} className="text-sm text-[#F4F1EA]/70">
                v{v.version} • {v.status}{v.isCurrent ? ' • berlaku' : ''} • {v.pdfHash ? 'berkas tersimpan' : 'belum dibuat'}
              </p>
            ))}
            {versions.length === 0 ? <p className="text-sm text-[#F4F1EA]/40">Belum ada riwayat.</p> : null}
          </Card>
        </div>
      ) : null}

      <Modal isOpen={baOpen} onClose={closeBa} title="Berita Acara Serah Terima">
        <div className="space-y-4">
          {baLoading ? (
            <p className="text-sm text-slate-500">Memuat berita acara…</p>
          ) : null}

          {baText?.draftWarning ? (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3">
              <TriangleAlert size={16} className="text-amber-600 mt-0.5 shrink-0" />
              <p className="text-xs text-amber-800">{baText.draftWarning}</p>
            </div>
          ) : null}

          {baText ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">{baText.formCode}</span>
                <span>•</span>
                <span>Nomor: {baText.baNumber || '—'}</span>
                <span>•</span>
                <span>Periode {baText.period}</span>
              </div>

              <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 scrollbar-thin scrollbar-thumb-slate-300">
                {baText.statements.map((line, i) => (
                  <p key={i} className="text-sm text-slate-800 leading-relaxed">{line}</p>
                ))}
              </div>

              {baText.ppkPenyusun.length > 0 ? (
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">PPK penyusun</p>
                  {baText.ppkPenyusun.map((p) => (
                    <p key={p.officerName} className="text-sm text-slate-700">
                      {p.officerName} — {p.total}
                    </p>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <TriangleAlert size={16} className="text-slate-400 mt-0.5 shrink-0" />
            <p className="text-xs text-slate-600">
              Berkas PDF dibuat di server saat <strong>Generate</strong> ditekan, lalu
              <strong> dihapus otomatis</strong> begitu jendela ini ditutup agar tidak menumpuk.
              Dokumen bisa dibuat ulang kapan saja dari data yang sudah dibekukan.
            </p>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1 rounded-xl h-12 font-bold"
              onClick={closeBa}>
              Tutup
            </Button>
            <Button
              type="button"
              variant="brandOutline"
              className="flex-1 rounded-xl h-12 font-bold"
              isLoading={generating}
              onClick={handleGenerate}>
              <FileCog size={16} className="mr-1" />
              {generated ? 'Generate Ulang' : 'Generate'}
            </Button>
            <Button
              type="button"
              variant="brand"
              className="flex-1 rounded-xl h-12 font-bold"
              disabled={!generated}
              isLoading={downloading}
              onClick={handleDownload}>
              <Download size={16} className="mr-1" />
              Unduh
            </Button>
          </div>
          {!generated ? (
            <p className="text-xs text-slate-400 text-center">Tombol Unduh aktif setelah Generate ditekan.</p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
