'use strict';

// Fixture duplikat-bebas dari produksi. Semua angka dan nama hanya simulasi.
const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni'];
const branches = [
  { id: 'melati', name: 'Ranting Melati', nominal: [7590000, 6840000, 8500000, 9020000, 9740000, 10340000], filled: [92, 85, 105, 109, 119, 128], empty: 18, missed: 13, running: 17, active: 193, good: 189, damaged: 6, lost: 2, action: 8 },
  { id: 'kenanga', name: 'Ranting Kenanga', nominal: [5780000, 5200000, 6620000, 7150000, 7820000, 8260000], filled: [72, 68, 84, 88, 98, 101], empty: 17, missed: 8, running: 13, active: 151, good: 149, damaged: 5, lost: 2, action: 7 },
  { id: 'anggrek', name: 'Ranting Anggrek', nominal: [4120000, 3870000, 4880000, 5120000, 5800000, 6260000], filled: [55, 51, 61, 64, 72, 80], empty: 13, missed: 5, running: 7, active: 124, good: 122, damaged: 3, lost: 1, action: 4 },
];
const labels = [ ['Terisi', '#287052'], ['Kosong', '#c8a35f'], ['Tak dijemput', '#ab694b'], ['Berjalan', '#718f88'] ];
const formatter = new Intl.NumberFormat('id-ID');
const n = (value) => formatter.format(value);
const rp = (value) => `Rp${n(value)}`;
const $ = (id) => document.getElementById(id);
if (window.previewSession.role === 'ranting') $('monitoring-label').textContent = 'PEMANTAUAN RANTING';
const value = (id, text) => { $(id).textContent = text; };
const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0);
const selectedMonth = () => Number($('period').value);
const monthLabel = (index) => `${months[index]} 2026`;
let scope = window.previewSession.role === 'ranting' ? window.previewSession.scope : '';
if (window.previewSession.role === 'ranting') $('ranting').hidden=true;
let selectedBar = selectedMonth();
const scopeRows = () => scope ? branches.filter((branch) => branch.id === scope) : branches;
const setOf = (rows, month) => {
  const offset = 5 - month;
  const filled = sum(rows, (row) => row.filled[month]);
  const empty = sum(rows, (row) => Math.max(0, row.empty - offset));
  const missed = sum(rows, (row) => row.missed + offset);
  const running = sum(rows, (row) => row.running - offset);
  return { filled, empty, missed, running, picked: filled + empty, assigned: filled + empty + missed + running, nominal: sum(rows, (row) => row.nominal[month]) };
};

function displayChartSelection(columns, stats, metric) {
  columns.querySelectorAll('[data-column]').forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.column) === selectedBar)));
  const displayed = metric === 'nominal' ? rp(stats[selectedBar]) : `${n(stats[selectedBar])} kaleng dijemput`;
  value('chart-selection', `${monthLabel(selectedBar)}: ${displayed}`);
}
function chart() {
  const metric = $('chart-metric').value;
  const stats = months.map((_, index) => setOf(scopeRows(), index)[metric]);
  const step = metric === 'nominal' ? 1000000 : 10;
  const top = Math.ceil(Math.max(...stats) / (step * 3)) * step * 3;
  const ticks = [top, top * 2 / 3, top / 3, 0];
  $('chart-body').innerHTML = `<div class="scale" aria-hidden="true">${ticks.map((tick) => `<span>${tick === 0 ? '0' : metric === 'nominal' ? `${n(tick / 1000000)} jt` : n(tick)}</span>`).join('')}</div><div class="columns" role="group" aria-label="Pilih bulan pada grafik">${stats.map((amount, index) => `<button type="button" class="bar" style="--bar:${amount / top * 100}%" data-column="${index}" aria-label="${months[index]}: ${metric === 'nominal' ? rp(amount) : `${n(amount)} kaleng dijemput`}"><span aria-hidden="true"></span><span aria-hidden="true">${months[index].slice(0, 3)}</span></button>`).join('')}</div>`;
  const columns = $('chart-body').querySelector('.columns');
  columns.addEventListener('click', (event) => {
    const bar = event.target.closest('[data-column]');
    if (!bar) return;
    selectedBar = Number(bar.dataset.column);
    displayChartSelection(columns, stats, metric);
    value('live', $('chart-selection').textContent);
  });
  displayChartSelection(columns, stats, metric);
}
function render() {
  const month = selectedMonth();
  const rows = scopeRows();
  const period = monthLabel(month);
  const totals = setOf(rows, month);
  const detailParams = new URLSearchParams({ periode: period });
  if (scope) detailParams.set('wilayah', rows[0].name);
  $('productivity-link').href = `produktivitas/?${detailParams}`;
  value('scope', scope ? rows[0].name : 'Seluruh ranting kecamatan');
  $('reset-scope').hidden = !scope || window.previewSession.role === 'ranting';
  value('total', n(totals.nominal));
  value('filled', n(totals.filled));
  value('average', rp(Math.round(totals.nominal / totals.filled)));
  value('collection-period', `Penjemputan dengan nominal tercatat · ${period}`);
  value('condition-month', period);
  value('assignments', n(totals.assigned));
  value('success', n(totals.picked));
  value('active', n(sum(rows, (r) => r.active - 2 * (5 - month))));
  value('action', n(sum(rows, (r) => r.action + 5 - month)));
  value('completion', `${Math.round(totals.picked / totals.assigned * 100)}%`);
  const parts = [totals.filled, totals.empty, totals.missed, totals.running];
  $('stack').innerHTML = parts.map((amount, i) => `<span style="--tone:${labels[i][1]};--part:${amount / totals.assigned * 100}%"></span>`).join('');
  $('outcomes').innerHTML = labels.map(([name, color], i) => `<div><dt><i style="--tone:${color}" aria-hidden="true"></i>${name}</dt><dd>${n(parts[i])}</dd></div>`).join('');
  $('condition-stats').innerHTML = [ ['Baik', 'good'], ['Rusak', 'damaged'], ['Hilang', 'lost'] ].map(([name, key]) => `<div><dt>${name}</dt><dd>${n(sum(rows, (r) => r[key] - (key === 'good' ? 5 - month : 0)))}</dd></div>`).join('');
  $('branch-list').innerHTML = branches.map((branch) => {
    const count = setOf([branch], month);
    return `<div class="branch-row"><div><strong>${branch.name}</strong><small>${n(count.picked)} dari ${n(count.assigned)} kaleng dijemput</small></div><div><strong>${rp(count.nominal)}</strong><small>Perolehan infak</small></div><button type="button" data-branch="${branch.id}" aria-pressed="${branch.id === scope}" aria-label="Lihat rincian ${branch.name}">${branch.id === scope ? 'Sedang dilihat' : 'Lihat rincian'} <svg aria-hidden="true"><use href="#arrow"/></svg></button></div>`;
  }).join('');
  chart();
}

function applyScope(next) {
  scope = next;
  selectedBar = selectedMonth();
  render();
  $('judul').focus();
  $('ringkasan').scrollIntoView({ block: 'start' });
  value('live', `Cakupan: ${$('scope').textContent}, ${monthLabel(selectedMonth())}.`);
}
$('branch-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-branch]');
  if (button && button.dataset.branch !== scope) applyScope(button.dataset.branch);
});
$('reset-scope').addEventListener('click', () => applyScope(''));
$('period').addEventListener('change', () => {
  selectedBar = selectedMonth();
  render();
  value('live', `Ringkasan diperbarui untuk ${monthLabel(selectedMonth())}.`);
});
$('chart-metric').addEventListener('change', () => { chart(); value('live', $('chart-selection').textContent); });
render();
