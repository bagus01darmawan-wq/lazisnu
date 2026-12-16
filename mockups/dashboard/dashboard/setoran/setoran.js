'use strict';

const records = {
  jun: [
    { id: 'melati', name: 'Ranting Melati', total: 10340000, mwc: 2068000, allowance: 310000, issued: true, officer: 'Petugas A' },
    { id: 'kenanga', name: 'Ranting Kenanga', total: 8260000, mwc: 1652000, allowance: 250000, issued: true, officer: 'Petugas C' },
    { id: 'anggrek', name: 'Ranting Anggrek', total: 6260000, mwc: 1252000, allowance: 190000, issued: false, officer: 'Petugas E' },
  ],
  mei: [
    { id: 'melati', name: 'Ranting Melati', total: 9740000, mwc: 1948000, allowance: 290000, issued: true, officer: 'Petugas A' },
    { id: 'kenanga', name: 'Ranting Kenanga', total: 7820000, mwc: 1564000, allowance: 240000, issued: true, officer: 'Petugas C' },
  ],
  apr: [],
};
const $ = (id) => document.getElementById(id);
const formatter = new Intl.NumberFormat('id-ID');
const rp = (n) => `Rp${formatter.format(n)}`;
const current = () => records[$('deposit-period').value].filter(row=>window.previewSession.acceptsBranch(row.id));
const period = () => $('deposit-period').selectedOptions[0].textContent;
const status = (row) => row.issued ? 'Sudah diterbitkan' : 'Belum diterbitkan';

function render() {
  const rows = current();
  const issued = rows.filter((row) => row.issued).length;
  $('deposit-total').textContent = rp(rows.reduce((sum, row) => sum + row.total, 0));
  $('mwc-share').textContent = rp(rows.reduce((sum, row) => sum + row.mwc, 0));
  $('issued-count').textContent = rows.length ? `${issued} dari ${rows.length}` : '—';
  $('deposit-count').textContent = `${rows.length} setoran pada ${period()}`;
  $('deposit-empty').hidden = rows.length !== 0;
  $('deposit-rows').innerHTML = rows.map((row) => `<tr><td><strong>${row.name}</strong><small>${rp(row.total)}</small></td><td class="hide-mobile">${rp(row.mwc)}</td><td><span class="ops-state ${row.issued ? 'done' : 'pending'}">${status(row)}</span></td><td><div class="ops-actions"><button class="ops-button" type="button" data-record="${row.id}" data-mode="detail" aria-label="Lihat rincian setoran ${row.name}">Rincian</button>${row.issued ? `<button class="ops-button primary" type="button" data-record="${row.id}" data-mode="ba" aria-label="Lihat berita acara ${row.name}">Lihat BA</button>` : ''}</div></td></tr>`).join('');
}
function openDocument(row, mode) {
  const preview = mode === 'ba';
  if (preview && !row.issued) return;
  $('doc-category').textContent = preview ? 'PRATINJAU DOKUMEN' : 'RINCIAN SETORAN';
  $('doc-title').textContent = preview ? 'Berita Acara Serah Terima' : row.name;
  $('doc-meta').textContent = `${preview ? `${row.name} · ` : ''}${period()} · ${status(row)}`;
  $('doc-total').textContent = `Total tercatat: ${rp(row.total)}`;
  const lines = preview ? [['Wilayah penyetor', row.name], ['Bagian MWC', rp(row.mwc)], ['Versi dokumen', 'Versi 1 · contoh terbit']]
    : [['Bagian MWC', rp(row.mwc)], ['Bisyaroh', rp(row.allowance)], ['Setoran bersih', rp(row.total - row.allowance)], ['Petugas penyusun', row.officer], ['Riwayat BA', row.issued ? 'Versi 1 · contoh terbit' : 'Belum ada versi terbit']];
  $('doc-lines').innerHTML = lines.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  $('doc-note').textContent = preview ? 'Dokumen ini hanya contoh tampilan, bukan berita acara resmi.' : 'Angka dan nama petugas adalah data simulasi.';
  $('doc-controls').hidden = !preview;
  $('doc-download').hidden = true;
  $('doc-scenario').value='ok';
  $('doc-feedback').textContent = preview ? 'Buat PDF contoh untuk mengaktifkan unduhan.' : '';
  $('deposit-dialog').showModal();
}
$('deposit-rows').addEventListener('click', (event) => {
  const button = event.target.closest('[data-record]');
  if (!button) return;
  const row = current().find((record) => record.id === button.dataset.record);
  if (row) openDocument(row, button.dataset.mode);
});
$('doc-scenario').addEventListener('change',()=>{ $('doc-download').hidden=true; $('doc-feedback').textContent='Jalankan generate untuk skenario yang dipilih.'; });
$('doc-generate').addEventListener('click', () => {
  if($('doc-scenario').value==='error') {
    $('doc-download').hidden=true;
    $('doc-feedback').textContent='PDF contoh gagal disiapkan. Pilih Berhasil lalu coba generate lagi.';
    return;
  }
  $('doc-download').hidden = false;
  $('doc-feedback').textContent = 'PDF contoh siap diunduh. Ini bukan berita acara resmi.';
  $('doc-download').focus();
});
$('deposit-period').addEventListener('change', render);
render();
