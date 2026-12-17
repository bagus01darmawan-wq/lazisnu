'use strict';

// Fixture lokal. Kolom nominal null berarti kaleng tidak dijemput; 0 berarti dijemput kosong.
const samples = {
  jun: [
    ['MLT-01', 'Melati', '14 Jun', 'Petugas A', 92000], ['KNG-02', 'Kenanga', '13 Jun', 'Petugas C', 78000],
    ['AGK-01', 'Anggrek', '12 Jun', 'Petugas E', 65000], ['MLT-02', 'Melati', '11 Jun', 'Petugas A', 81000],
    ['KNG-03', 'Kenanga', '10 Jun', 'Petugas C', 68000], ['AGK-02', 'Anggrek', '10 Jun', 'Petugas E', 0],
    ['KNG-04', 'Kenanga', '09 Jun', 'Petugas C', null],
  ],
  mei: [
    ['MLT-01', 'Melati', '24 Mei', 'Petugas A', 75000], ['MLT-02', 'Melati', '23 Mei', 'Petugas A', 85000],
    ['KNG-01', 'Kenanga', '23 Mei', 'Petugas C', 64000], ['AGK-01', 'Anggrek', '22 Mei', 'Petugas E', 0],
  ],
  apr: [],
};
const outcomes = [ ['Terisi', '#9bd3a6', 'done'], ['Kosong', '#e1c783', ''], ['Tak dijemput', '#e59e79', 'pending'] ];
const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('id-ID');
const rp = (v) => `Rp${number.format(v)}`;
const period = () => $('report-period').value;
const periodText = () => $('report-period').selectedOptions[0].textContent;
const indexOfOutcome = (value) => value === null ? 2 : value === 0 ? 1 : 0;
const filtered = () => samples[period()].filter(([, branch, , staff]) => window.previewSession.acceptsBranch(branch) && ($('report-branch').value === 'all' || branch === $('report-branch').value) && ($('report-officer').value === 'all' || staff === $('report-officer').value));

function render() {
  const data = filtered();
  const parts = [0, 0, 0];
  data.forEach((row) => { parts[indexOfOutcome(row[4])]++; });
  const total = data.reduce((sum, row) => sum + (row[4] ?? 0), 0);
  const picked = parts[0] + parts[1];
  const scope = [$('report-branch').selectedOptions[0].textContent, $('report-officer').value !== 'all' ? $('report-officer').value : ''].filter(Boolean).join(' · ');
  $('report-scope').textContent = `${periodText()} · ${scope}`;
  $('report-total').textContent = rp(total);
  $('report-picked').textContent = picked;
  $('report-average').textContent = picked ? rp(Math.round(total / picked)) : '—';
  $('report-officers').textContent = new Set(data.map((row) => row[3])).size;
  $('report-key').innerHTML = outcomes.map(([label, color], i) => `<div><dt><i style="--tag:${color}" aria-hidden="true"></i>${label}</dt><dd>${parts[i]}</dd></div>`).join('');
  $('report-stack').innerHTML = data.length ? outcomes.map(([, color], i) => parts[i] ? `<span style="--tone:${color};--part:${parts[i] / data.length * 100}%"></span>` : '').join('') : '';
  $('report-count').textContent = `${data.length} catatan pada ${periodText()}`;
  $('report-empty').hidden = data.length !== 0;
  $('export-report').disabled = data.length === 0;
  $('report-rows').innerHTML = data.map(([code, branch, date, officer, amount]) => {
    const [label, , tone] = outcomes[indexOfOutcome(amount)];
    return `<tr><td><strong>${code}</strong><small>Ranting ${branch}</small><small class="mobile-sub">${date} · ${officer}</small></td><td class="hide-mobile">${date} 2026<small>${officer}</small></td><td><span class="ops-state ${tone}">${label}</span></td><td><strong>${amount === null ? '—' : rp(amount)}</strong></td></tr>`;
  }).join('');
}
if(window.previewSession.scoped()){
  const branchSelect=$('report-branch');
  const option=[...branchSelect.options].find(item=>window.previewSession.acceptsBranch(item.value));
  if(option){branchSelect.replaceChildren(option);branchSelect.disabled=true;}
}
const select = $('report-officer');
for (const officer of [...new Set(Object.values(samples).flat().filter(row=>window.previewSession.acceptsBranch(row[1])).map((row) => row[3]))].sort()) select.append(new Option(officer, officer));
for (const id of ['report-period', 'report-branch', 'report-officer']) $(id).addEventListener('change', render);
function csvCell(value) { return `"${String(value).replace(/"/g, '""')}"`; }
$('export-report').addEventListener('click', () => {
  const data = filtered();
  if (!data.length) return;
  const lines = [['Periode', 'Kode Kaleng', 'Ranting', 'Tanggal', 'Petugas', 'Hasil', 'Nominal (Rp)'], ...data.map(([code, branch, date, officer, amount]) => [periodText(), code, branch, `${date} 2026`, officer, outcomes[indexOfOutcome(amount)][0], amount ?? ''])];
  const csv = '\uFEFF' + lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `contoh-laporan-lazisnu-${period()}-2026.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('export-status').textContent = `CSV contoh untuk ${data.length} catatan disiapkan.`;
});
render();
