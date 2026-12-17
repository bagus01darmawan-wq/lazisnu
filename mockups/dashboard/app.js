'use strict';

const branches = {
  melati: {
    name: 'Ranting Melati', primary: { number: '2408', connected: true }, backup: { number: '7619', connected: false },
    messages: [
      { to: '3172', time: '09:42', status: 'delivered', sender: 'Nomor utama' },
      { to: '5826', time: '09:39', status: 'waiting', sender: 'Belum dipilih' },
      { to: '9041', time: '09:35', status: 'accepted', sender: 'Nomor utama' },
      { to: '1739', time: '09:24', status: 'unknown', sender: 'Nomor cadangan' },
    ],
    audit: [ ['Nomor cadangan terputus', '09:32 WIB · Status koneksi'], ['Nomor utama tersambung', '08:10 WIB · Status koneksi'] ],
  },
  kenanga: {
    name: 'Ranting Kenanga', primary: { number: '6137', connected: true }, backup: null,
    messages: [ { to: '2086', time: '09:38', status: 'delivered', sender: 'Nomor utama' } ],
    audit: [ ['Nomor utama tersambung', '08:32 WIB · Status koneksi'] ],
  },
  anggrek: { name: 'Ranting Anggrek', primary: null, backup: null, messages: [], audit: [] },
};
const slotName = { primary: 'Utama', backup: 'Cadangan' };
const statusInfo = {
  delivered: ['Diterima perangkat', 'good', 'i-check'],
  waiting: ['Menunggu', 'warn', 'i-clock'],
  accepted: ['Diterima server', 'soft', 'i-inbox'],
  unknown: ['Hasil belum pasti', 'warn', 'i-alert'],
};
const $ = (id) => document.getElementById(id);
const icon = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
let activeBranch = $('branch').value;
let activeView = 'overview';
let pairTarget;
const pending = new Set();

function announce(text) { $('announcement').textContent = text; }
function renderBranch() {
  const branch = branches[activeBranch];
  // The motion layer owns transient word wrappers during the initial entrance.
  if ($('branch-name').textContent !== branch.name) $('branch-name').textContent = branch.name;
  $('queue-branch').textContent = branch.name;
  $('audit-branch').textContent = branch.name;
  const { primary, backup } = branch;
  $('branch-summary').textContent = primary?.connected
    ? (!backup ? 'Nomor utama terhubung. Tautkan nomor cadangan agar pengiriman memiliki pilihan saat nomor utama terputus.'
      : !backup.connected ? 'Nomor utama terhubung. Sambungkan kembali nomor cadangan agar siap saat nomor utama terputus.'
      : 'Nomor utama dan cadangan terhubung. Pengiriman memakai nomor utama selama koneksinya tersedia.')
    : backup?.connected ? 'Nomor utama tidak tersedia. Pengiriman dapat memakai nomor cadangan.'
      : !primary && !backup ? 'Belum ada nomor WhatsApp yang tertaut. Tautkan nomor utama untuk mulai mengirim pesan.'
      : 'Belum ada nomor yang siap mengirim. Periksa koneksi nomor ranting.';

  for (const slot of ['primary', 'backup']) {
    $(`route-${slot}`).classList.toggle('live', !!branch[slot]?.connected);
    $(`line-${slot}`).classList.toggle('live', !!branch[slot]?.connected);
  }
  $('number-grid').innerHTML = Object.entries(slotName).map(([key, label]) => {
    const slot = branch[key];
    const isPending = pending.has(`${activeBranch}:${key}`);
    const state = isPending ? 'Menghubungkan' : slot?.connected ? 'Terhubung' : slot ? 'Terputus' : 'Belum tertaut';
    const badge = slot?.connected ? 'good' : slot ? 'warn' : '';
    const note = isPending ? 'Menunggu koneksi simulasi' : slot?.connected ? (key === 'primary' ? 'Jalur pengiriman utama' : 'Siap menjadi pengganti') : slot ? 'Nomor masih tertaut' : 'Slot tersedia untuk nomor baru';
    const action = slot?.connected ? '' : slot
      ? `<button type="button" class="btn" data-reconnect="${key}" aria-label="Sambung ulang nomor ${label.toLowerCase()}" ${isPending ? 'disabled' : ''}>${icon('i-refresh')} Sambung ulang</button>`
      : `<button type="button" class="btn btn-primary" data-pair="${key}" aria-label="Tautkan nomor ${label.toLowerCase()}">${icon('i-plus')} Tautkan nomor</button>`;
    return `<article class="number-card">
      <div class="number-top"><div class="number-label"><span class="device">${icon('i-phone')}</span><h3>${label}</h3></div><span class="badge ${badge}">${state}</span></div>
      <p class="number-id ${slot ? '' : 'empty'}">${slot ? '•••• ' + slot.number : 'Nomor belum ditetapkan'}</p>
      <div class="number-bottom"><p class="number-note">${note}</p>${action}</div>
    </article>`;
  }).join('');
  $('audit-list').innerHTML = branch.audit.map(([title, detail]) => `<li><div><strong>${title}</strong><small>${detail}</small></div></li>`).join('') || '<li><small>Belum ada aktivitas untuk ranting ini.</small></li>';
  renderMessages();
}

function messageRows(list, emptyMessage = 'Belum ada pesan untuk ranting ini.') {
  if (!list.length) return `<p class="queue-empty">${emptyMessage}</p>`;
  return list.map((message) => {
    const [label, tone, name] = statusInfo[message.status];
    return `<div class="message-row"><div class="message-who"><span class="message-icon">${icon(name)}</span><div><strong>Tujuan •••• ${message.to}</strong><small>${message.time} WIB</small></div></div><span class="message-sender">${message.sender}</span><span class="badge ${tone}">${label}</span></div>`;
  }).join('');
}
function renderMessages() {
  const messages = branches[activeBranch].messages;
  const filter = $('queue-filter').value;
  const matching = filter === 'all' ? messages : messages.filter((msg) => msg.status === filter);
  $('recent-list').innerHTML = messageRows(messages.slice(0, 3));
  $('all-list').innerHTML = messageRows(matching, filter === 'all' ? undefined : 'Tidak ada pesan dengan status ini.');
  return matching.length;
}

function openView(view) {
  if (view === activeView) return;
  activeView = view;
  const crumb = { overview: 'Ringkasan', queue: 'Antrean pesan', audit: 'Akun & audit' };
  $('crumb').textContent = crumb[view];
  document.querySelectorAll('.view').forEach((item) => { item.hidden = item.id !== view; });
  document.querySelectorAll('.nav-item').forEach((button) => {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $(view).querySelector('h1').focus();
}

function setPairMethod(method) {
  $('pair-qr').hidden = method !== 'qr';
  $('pair-code').hidden = method !== 'code';
}
function openPair(slot) {
  pairTarget = { branch: activeBranch, slot };
  $('pair-dialog').querySelector('[value="qr"]').checked = true;
  setPairMethod('qr');
  $('pair-branch').textContent = `${branches[activeBranch].name} · Slot ${slotName[slot].toLowerCase()}`;
  $('pair-dialog').showModal();
}
function reconnect(slot) {
  const target = activeBranch;
  const branch = branches[target];
  const key = `${target}:${slot}`;
  if (pending.has(key)) return;
  pending.add(key);
  renderBranch();
  $('numbers-title').focus({ preventScroll: true });
  announce(`Menghubungkan kembali nomor ${slotName[slot].toLowerCase()}.`);
  setTimeout(() => {
    pending.delete(key);
    branch[slot].connected = true;
    branch.audit.unshift([`Nomor ${slotName[slot].toLowerCase()} tersambung`, 'Baru saja · Simulasi']);
    if (target === activeBranch) {
      renderBranch();
      announce(`Nomor ${slotName[slot].toLowerCase()} terhubung dalam simulasi.`);
    }
  }, 650);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.view) openView(button.dataset.view);
  if (button.dataset.pair) openPair(button.dataset.pair);
  if (button.dataset.reconnect) reconnect(button.dataset.reconnect);
});
$('branch').addEventListener('change', (event) => {
  activeBranch = event.target.value;
  $('queue-filter').value = 'all';
  renderBranch();
  announce(`Ranting aktif: ${branches[activeBranch].name}.`);
});
$('queue-filter').addEventListener('change', () => announce(`${renderMessages()} pesan ditampilkan.`));
$('pair-dialog').addEventListener('change', (event) => {
  if (event.target.name === 'pair-method') setPairMethod(event.target.value);
});
$('close-pair').addEventListener('click', () => $('pair-dialog').close());
$('pair-dialog').addEventListener('close', () => { pairTarget = undefined; });
$('confirm-pair').addEventListener('click', () => {
  if (!pairTarget) return;
  const { branch, slot } = pairTarget;
  const name = slotName[slot].toLowerCase();
  if (!branches[branch][slot]) {
    branches[branch][slot] = { number: '7042', connected: true };
    branches[branch].audit.unshift([`Nomor ${name} tertaut`, 'Baru saja · Simulasi']);
  }
  $('pair-dialog').close();
  renderBranch();
  $('numbers-title').focus({ preventScroll: true });
  announce(`Nomor ${name} tertaut dalam simulasi.`);
});
renderBranch();
