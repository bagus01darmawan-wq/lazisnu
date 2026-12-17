'use strict';

const periods = {
  jun: { final: '3 dari 5', deadline: '7 hari lagi', drafts: [
    { id: 'melati', name: 'Ranting Melati', type: 'Ranting', count: 4, state: 'pending' },
    { id: 'kenanga', name: 'Ranting Kenanga', type: 'Ranting', count: 4, state: 'pending', blocked: 'Periode sebelumnya belum tuntas. Tuntaskan periode sebelumnya sebelum menyetujui draft ini.' },
    { id: 'anggrek', name: 'Ranting Anggrek', type: 'Ranting', count: 4, state: 'escalated' },
    { id: 'program', name: 'Program MWC', type: 'Program kecamatan', count: 2, state: 'approved' },
  ] },
  mei: { final: '5 dari 5', deadline: 'Periode ditutup', drafts: [
    { id: 'melati', name: 'Ranting Melati', type: 'Ranting', count: 4, state: 'approved' },
    { id: 'kenanga', name: 'Ranting Kenanga', type: 'Ranting', count: 4, state: 'approved' },
  ] },
  apr: { final: '—', deadline: '—', drafts: [] },
};
const states = {
  pending: { label: 'Menunggu', owner: 'Staf pengumpulan', tone: 'pending' },
  escalated: { label: 'Eskalasi', owner: 'Bagian Keuangan', tone: 'escalated' },
  approved: { label: 'Disetujui', owner: 'Penugasan aktif', tone: 'done' },
};
const $ = (id) => document.getElementById(id);
const period = () => $('approval-period').value;
const current = () => periods[period()];
const visible = () => current().drafts.filter(row=>window.previewSession.acceptsBranch(row.id==='program'?'mwc':row.id));
const reviewable = row => row.state!=='approved';
const periodLabel = () => $('approval-period').selectedOptions[0].textContent;
let selected;

function render() {
  const data = current();
  const filter = $('draft-state').value;
  const drafts=visible();
  const shown = drafts.filter((row) => filter === 'all' || row.state === filter);
  const pending = drafts.filter((row) => row.state === 'pending').length;
  $('pending-number').textContent = pending;
  $('pending-help').textContent = pending ? 'Dapat ditinjau oleh staf sesuai cakupan' : 'Tidak ada draft yang menunggu staf';
  $('escalated-number').textContent = drafts.filter((row) => row.state === 'escalated').length;
  $('final-count').textContent = window.previewSession.scoped() ? '—' : data.final;
  $('deadline').textContent = data.deadline;
  $('draft-count').textContent = `${shown.length} dari ${drafts.length} draft pada ${periodLabel()}`;
  $('draft-list').innerHTML = shown.map((row) => {
    const state = states[row.state];
    return `<article class="ops-row draft-row"><div><strong>${row.name}</strong><small>${row.type} · ${row.count} kaleng</small></div><div class="draft-status"><span class="ops-state ${state.tone}">${state.label}</span><small class="owner">${state.owner}</small></div><div class="ops-actions"><button class="ops-button ${reviewable(row) ? 'primary' : ''}" type="button" data-draft="${row.id}" aria-label="${reviewable(row) ? 'Tinjau draft' : 'Lihat rincian'} ${row.name}">${reviewable(row) ? 'Tinjau draft' : 'Rincian'}</button></div></article>`;
  }).join('') || '<p class="ops-empty">Tidak ada draft yang sesuai dengan periode dan status ini.</p>';
}
function review(id) {
  const row = visible().find((item) => item.id === id);
  if (!row) return;
  const state = states[row.state];
  selected = { period: period(), row };
  $('draft-modal-title').textContent = row.name;
  $('draft-modal-meta').textContent = `${periodLabel()} · ${state.label}`;
  $('draft-modal-lines').innerHTML = [['Cakupan', row.type], ['Kaleng dalam draft', row.count], ['Penanggung jawab', state.owner]].map(([label, detail]) => `<div><dt>${label}</dt><dd>${detail}</dd></div>`).join('');
  $('draft-modal-note').removeAttribute('role');
  $('draft-modal-note').textContent = row.blocked || (row.state === 'escalated' ? 'Draft ini ditandai eskalasi. Staf dalam cakupan yang sesuai masih dapat meninjau dan menyetujuinya.' : reviewable(row) ? 'Persetujuan hanya mengubah data contoh pada halaman ini.' : 'Draft ini sudah disetujui pada data contoh.');
  $('confirm-draft').hidden = !reviewable(row);
  $('draft-dialog').showModal();
}
$('draft-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-draft]');
  if (button) review(button.dataset.draft);
});
$('confirm-draft').addEventListener('click', () => {
  if (!selected || selected.period !== period() || !reviewable(selected.row)) return;
  const { row } = selected;
  if(row.blocked){$('draft-modal-note').textContent=row.blocked;$('draft-modal-note').setAttribute('role','alert');return;}
  row.state = 'approved';
  $('draft-dialog').close();
  render();
  $('review-notice').hidden = false;
  $('review-notice').textContent = `Simulasi: draft ${row.name} disetujui. Tidak ada perubahan pada penugasan asli.`;
  const nextTarget = [...$('draft-list').querySelectorAll('[data-draft]')].find((button) => button.dataset.draft === row.id);
  (nextTarget || $('draft-state')).focus();
});
$('draft-dialog').addEventListener('close', () => { selected = undefined; });
$('approval-period').addEventListener('change', () => {
  $('draft-state').value = 'all';
  $('review-notice').hidden = true;
  render();
});
$('draft-state').addEventListener('change', render);
render();
