export const dashboardHtml = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gateway WhatsApp — uji lokal</title><link rel="stylesheet" href="/dashboard.css"><script src="/dashboard.js" defer></script></head>
<body><main><header><p class="eyebrow">LAZISNU · UJI LOKAL</p><h1>Gateway WhatsApp</h1><p>Pengelolaan nomor ranting — belum untuk produksi</p></header>
<p id="notice" role="status" aria-live="polite"></p>
<section id="login" class="card"><h2>Masuk</h2><form id="login-form"><label>Nama pengguna<input name="username" required autocomplete="username"></label><label>Kata sandi<input name="password" type="password" required autocomplete="current-password"></label><button>Masuk</button></form></section>
<section id="app" hidden><div class="bar"><span id="who"></span><button id="logout" class="secondary">Keluar</button></div>
<div id="password-card" class="card" hidden><h2>Ganti kata sandi</h2><p>Kata sandi baru minimal 12 karakter. Setelah mengganti, masuk kembali.</p><form id="password-form"><label>Kata sandi saat ini<input name="current" type="password" required autocomplete="current-password"></label><label>Kata sandi baru<input name="next" type="password" minlength="12" required autocomplete="new-password"></label><button>Ganti kata sandi</button></form></div>
<div id="dashboard" hidden><section class="card"><h2>Ranting dan nomor</h2><p>Pilih ranting untuk mengatur nomor utama dan cadangan atau menautkan nomor uji baru.</p><div id="branches"></div><div id="branch-details"></div></section>
<section id="accounts-card" class="card" hidden><h2>Akun dashboard</h2><p>Akun baru wajib mengganti kata sandi saat pertama masuk. Gunakan data uji saja.</p><form id="account-form"><label>Nama pengguna<input name="username" pattern="[a-z0-9][a-z0-9._-]{2,31}" required autocomplete="off"></label><label>Sandi sementara<input name="password" type="password" minlength="12" required autocomplete="new-password"></label><label>Peran<select name="role"><option value="branch">Pengurus ranting</option><option value="admin">Admin pusat</option></select></label><label>Ranting untuk pengurus<select name="branchId" id="account-branch"><option value="">Pilih ranting</option></select></label><button>Buat akun</button></form><h3>Daftar akun</h3><div id="accounts"></div><h3>Reset kata sandi</h3><form id="reset-form"><label>Akun<select name="id" id="reset-account" required><option value="">Pilih akun</option></select></label><label>Sandi sementara baru<input name="password" type="password" minlength="12" required autocomplete="new-password"></label><button>Reset sandi</button></form><h3>Riwayat audit</h3><button id="audit-load" type="button" class="secondary">Muat riwayat</button><div id="audit"></div></section></div></section>
<footer>Hanya untuk pengujian lokal · Jangan masukkan akun WhatsApp produksi</footer></main></body></html>`;
export const dashboardCss = `:root{font-family:system-ui,sans-serif;color:#183128;background:#f2f7f3;line-height:1.5}body{margin:0}main{max-width:900px;margin:auto;padding:24px}header{padding:12px 0 20px}.eyebrow{font-weight:700;letter-spacing:.12em;color:#26714f;font-size:.8rem}h1{margin:.2em 0}h2{margin-top:0}.card{background:#fff;border:1px solid #d4e4d9;border-radius:12px;padding:22px;margin:16px 0;box-shadow:0 3px 14px #163a1c0d}form{display:grid;gap:12px;max-width:480px}label{display:grid;gap:4px;font-weight:600}input,select,textarea,button{font:inherit;padding:10px;border-radius:7px;border:1px solid #a9c6b4}button{background:#17663d;color:white;cursor:pointer;font-weight:600}button:hover{background:#104b2d}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #ecb84f;outline-offset:2px}.secondary{background:white;color:#145833}.bar{display:flex;justify-content:space-between;align-items:center;gap:12px}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid #e6eee8;padding:12px 0}.actions{display:flex;gap:8px;flex-wrap:wrap}.actions button{padding:7px 10px}#notice{color:#8a321b;font-weight:600;min-height:1.5em}footer{color:#5c7364;font-size:.85rem;margin-top:24px}[hidden]{display:none!important}@media(max-width:500px){.row{align-items:flex-start;flex-direction:column}main{padding:16px}}`;
export const dashboardJs = `
'use strict';
const $ = (id) => document.getElementById(id); let csrf = ''; let me = null; let branches = []; let visibleBranch = ''; let branchViewGeneration = 0; const watchedPairs = new Set();
function notice(message) { $('notice').textContent = message || ''; }
async function api(url, options = {}) {
  const init = { credentials: 'same-origin', ...options, headers: { ...(options.headers || {}) } };
  if (options.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(options.body); }
  if (options.method && options.method !== 'GET') init.headers['x-csrf-token'] = csrf;
  const response = await fetch(url, init); const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || 'unavailable'); error.details = data; throw error; } return data;
}
function errorText(error) { const messages = { unauthorized:'Nama pengguna atau kata sandi tidak sesuai.', forbidden:'Akses ditolak.', directory_unavailable:'Daftar ranting tidak tersedia.', account_conflict:'Nama pengguna atau ranting sudah digunakan.', invalid_request:'Periksa kembali isian Anda.', rate_limited:'Terlalu banyak percobaan. Coba lagi nanti.', session_expired:'Sesi berakhir. Masuk kembali.', last_admin:'Admin aktif terakhir tidak dapat dinonaktifkan.', mapping_stale:'Slot telah berubah. Muat ulang ranting dan periksa pemetaan.', mapping_conflict:'Sesi tidak dapat digunakan; periksa statusnya.', audit_unavailable:'Penyimpanan audit tidak tersedia atau penuh.', connections_disabled:'Koneksi WhatsApp belum diaktifkan.', connection_unavailable:'Sambungan belum berhasil. Coba sambungkan kembali.', pair_in_progress:'Masih ada penautan pada slot ini.', pair_not_ready:'Sesi belum terhubung dan tersimpan lengkap. Tunggu lalu periksa lagi.', pairing_unavailable:'Gagal meminta kode. Catat ID sesi dan periksa status sebelum mencoba lagi.' }; return (messages[error.message] || 'Operasi gagal. Periksa kembali atau hubungi admin.') + (error.details && error.details.session_id ? ' ID sesi: ' + error.details.session_id + ' · Tahap: ' + error.details.stage + (error.details.disconnect_code ? ' · Kode koneksi: ' + error.details.disconnect_code : '') : ''); }
function showLoggedOut() { me = null; csrf = ''; visibleBranch = ''; $('login').hidden = false; $('app').hidden = true; $('login-form').reset(); }
function row(label, buttonLabel, onClick) { const container = document.createElement('div'); container.className = 'row'; const text = document.createElement('span'); text.textContent = label; container.append(text); if (onClick) { const button = document.createElement('button'); button.textContent = buttonLabel; button.type = 'button'; button.addEventListener('click', onClick); container.append(button); } return container; }
function watchPending(branch, sessionId, slot, info, generation, isCurrent, onPoll) {
  const key = generation + ':' + sessionId; if (watchedPairs.has(key)) return; watchedPairs.add(key);
  const poll = async () => {
    if (!isCurrent()) { watchedPairs.delete(key); return; }
    try {
      const result = await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair');
      if (!isCurrent()) { watchedPairs.delete(key); return; }
      const pair = result.pairings.find((item) => item.session_id === sessionId);
      if (pair && onPoll) onPoll(pair);
      if (!pair) {
        watchedPairs.delete(key);
        const data = await api('/api/branches/' + encodeURIComponent(branch.id));
        if (!isCurrent()) return;
        if (await showBranch(branch)) notice(data[slot] ? 'Nomor tertaut dan tersimpan pada ranting.' : 'Proses penautan sudah tidak aktif.');
        return;
      }
      if (pair.error) { watchedPairs.delete(key); info.textContent = 'Penautan belum selesai: ' + errorText(new Error(pair.error)); return; }
      if (pair.status === 'failed' || pair.status === 'retired') { watchedPairs.delete(key); info.textContent = 'Penautan tidak berhasil. Periksa status nomor sebelum mencoba lagi.'; return; }
      info.textContent = pair.status === 'connected' ? 'Nomor terhubung, sedang disimpan ke ranting…' : 'Menunggu penautan WhatsApp…';
      setTimeout(poll, 1500);
    } catch (error) { watchedPairs.delete(key); if (isCurrent()) info.textContent = 'Tidak dapat memperbarui status: ' + errorText(error); }
  };
  setTimeout(poll, 1500);
}
async function showBranch(branch) {
  visibleBranch = branch.id;
  const generation = ++branchViewGeneration;
  const isCurrent = () => !!me && visibleBranch === branch.id && branchViewGeneration === generation;
  const reloadBranch = () => isCurrent() ? showBranch(branch) : Promise.resolve(false);
  const area = $('branch-details');
  const loading = document.createElement('p'); loading.setAttribute('role', 'status'); loading.textContent = 'Memuat ranting ' + branch.name + '…'; area.replaceChildren(loading);
  let data;
  try { data = await api('/api/branches/' + encodeURIComponent(branch.id)); }
  catch (error) { if (isCurrent()) loading.textContent = 'Gagal memuat ranting ' + branch.name + '. ' + errorText(error); return false; }
  if (!isCurrent()) return false;
  area.replaceChildren();
  const labels = { not_monitored:'Belum dipantau', disconnected:'Terputus', connecting:'Menghubungkan', pairing:'Penautan', connected:'Terhubung', stopping:'Menghentikan', failed:'Gagal', inspection_required:'Perlu pemeriksaan', retired:'Diarsipkan' };
  const show = (slot) => slot ? ((slot.masked_number || 'Nomor tidak diketahui') + ' — ' + (labels[slot.status] || 'Status tidak diketahui') + (slot.connection_code ? ' (kode ' + slot.connection_code + ')' : '')) : 'Belum ada sesi';
  const description = document.createElement('p'); description.textContent = branch.name + ' · Utama: ' + show(data.primary) + ' · Cadangan: ' + show(data.backup); area.append(description);
  const connectionActions = document.createElement('div'); connectionActions.className = 'actions'; area.append(connectionActions);
  let lastConnectionKey = '';
  function updateConnectionActions(primary, backup, revision) {
    const key = JSON.stringify([primary, backup, revision]); if (key === lastConnectionKey) return; lastConnectionKey = key;
    connectionActions.replaceChildren();
    for (const [position, label, current] of [['primary', 'utama', primary], ['backup', 'cadangan', backup]]) {
    if (current && (current.status === 'disconnected' || current.status === 'inspection_required' || current.status === 'failed')) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Sambung kembali nomor ' + label;
      button.addEventListener('click', async () => { button.disabled = true; try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/slots/' + position + '/connect', { method:'POST', body:{ revision } }); notice('Menghubungkan kembali nomor ' + label + '.'); } catch (error) { notice(errorText(error)); if (error.message === 'mapping_stale') await reloadBranch(); } finally { button.disabled = false; } }); connectionActions.append(button);
    }
    if (current && current.status === 'connected') {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary'; button.textContent = 'Putuskan sementara nomor ' + label;
      button.addEventListener('click', async () => { if (!confirm('Putuskan sementara sambungan gateway untuk nomor ' + label + '? Nomor tetap tertaut di WhatsApp.')) return; button.disabled = true; try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/slots/' + position + '/disconnect', { method:'POST', body:{ revision } }); notice('Sambungan nomor ' + label + ' terputus sementara.'); } catch (error) { notice(errorText(error)); } finally { button.disabled = false; } }); connectionActions.append(button);
    }
    }
  }
  updateConnectionActions(data.primary, data.backup, data.revision);
  const actions = document.createElement('div'); actions.className = 'actions';
  const add = (label, action, select) => { const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary'; button.textContent = label; button.addEventListener('click', async () => {
    const assigning = action === 'assign_primary' || action === 'assign_backup';
    if (assigning && !select.value) { notice('Pilih nomor milik ranting ini terlebih dahulu.'); return; }
    if (!confirm(assigning ? 'Tetapkan nomor yang dipilih pada posisi ini?' : action === 'swap' ? 'Tukar posisi utama dan cadangan?' : 'Lepas dari pemetaan? Ini tidak menghapus sesi atau logout WhatsApp.')) return;
    const body = { action, revision:data.revision }; if (assigning) body.session_id = select.value;
    try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/mapping', { method:'POST', body }); if (await reloadBranch()) notice('Pemetaan diperbarui.'); }
    catch (error) { notice(errorText(error)); if (error.message === 'mapping_stale') await reloadBranch(); }
  }); actions.append(button); };
  if (data.primary || data.backup) add('Tukar utama/cadangan', 'swap');
  if (data.primary) add('Lepas utama', 'remove_primary'); if (data.backup) add('Lepas cadangan', 'remove_backup');
  if (data.primary && data.backup) add('Lepas keduanya', 'clear');
  const eligible = data.owned.filter((item) => item.status !== 'retired');
  if (eligible.length) { const label = document.createElement('label'); label.textContent = 'Nomor yang pernah digunakan'; const select = document.createElement('select'); select.append(new Option('Pilih nomor', '')); for (const item of eligible) select.append(new Option((item.masked_number || 'Nomor tidak diketahui') + ' · ' + (labels[item.status] || 'Status tidak diketahui'), item.session_id)); label.append(select); area.append(label); add('Jadikan utama', 'assign_primary', select); add('Jadikan cadangan', 'assign_backup', select); }
  else { const hint = document.createElement('p'); hint.textContent = 'Belum ada sesi milik ranting ini yang dapat dipilih.'; area.append(hint); }
  area.append(actions);
  if (data.primary || data.backup) {
    const form = document.createElement('form'); const heading = document.createElement('h3'); heading.textContent = 'Kirim pesan uji'; form.append(heading);
    const explanation = document.createElement('p'); explanation.textContent = 'Pesan memakai nomor utama jika tersedia. Jika tidak, pesan memakai nomor cadangan yang terhubung; posisi keduanya tetap.'; form.append(explanation);
    const phoneLabel = document.createElement('label'); phoneLabel.textContent = 'Nomor tujuan dengan kode negara, hanya angka'; const phone = document.createElement('input'); phone.name = 'phone'; phone.type = 'tel'; phone.pattern = '[1-9][0-9]{7,14}'; phone.required = true; phoneLabel.append(phone); form.append(phoneLabel);
    const textLabel = document.createElement('label'); textLabel.textContent = 'Pesan'; const message = document.createElement('textarea'); message.required = true; message.maxLength = 512; message.rows = 3; textLabel.append(message); form.append(textLabel);
    const submit = document.createElement('button'); submit.textContent = 'Kirim pesan uji'; form.append(submit); const result = document.createElement('p'); result.setAttribute('role', 'status'); form.append(result);
    form.addEventListener('submit', async (event) => { event.preventDefault(); submit.disabled = true; result.textContent = 'Sedang mengirim…';
      try { const sent = await api('/api/branches/' + encodeURIComponent(branch.id) + '/messages', { method:'POST', body:{ phone:phone.value, text:message.value } });
        if (sent.result === 'submitted') { const text = (sent.used_backup ? 'Menggunakan nomor cadangan. ' : '') + 'Permintaan kirim selesai · penerimaan belum terkonfirmasi. Pantau status pesan di bawah.' + (sent.previous_unknown ? ' Hasil percobaan sebelumnya belum pasti; pesan mungkin diterima lebih dari sekali.' : ''); result.textContent = text; message.value = ''; }
        else { const text = (sent.used_backup ? 'Percobaan menggunakan nomor cadangan. ' : '') + 'Hasil pengiriman belum diketahui. Pantau status pesan di bawah.' + (sent.previous_unknown ? ' Percobaan sebelumnya juga belum pasti.' : ''); result.textContent = text; }
      } catch (error) { const text = error.message === 'primary_unavailable' || error.message === 'unavailable' ? 'Tidak ada nomor yang siap; pesan belum dikirim.' : error.message === 'busy' ? 'Masih ada pengiriman yang berjalan; pesan ini belum dikirim.' : error.message === 'invalid_request' ? 'Periksa nomor tujuan dan isi pesan (maksimal 512 byte).' : error.message === 'directory_unavailable' || error.message === 'branch_not_found' || error.message === 'mapping_stale' || error.message === 'mapping_conflict' || error.message === 'audit_unavailable' || error.message === 'connections_disabled' || error.message === 'forbidden' || error.message === 'session_expired' ? 'Pesan belum dikirim. ' + errorText(error) : 'Hasil pengiriman belum pasti. Periksa status pesan sebelum mencoba lagi.'; result.textContent = text; }
      finally { submit.disabled = false; }
    }); area.append(form);
  }
  const queueArea = document.createElement('section'); const queueTitle = document.createElement('h3'); queueTitle.textContent = 'Antrean pesan uji'; queueArea.append(queueTitle);
  const queueHint = document.createElement('p'); queueHint.textContent = 'Pesan dicoba otomatis selama masih berlaku. Hasil belum pasti tetap dicatat dan dapat dicoba kembali.'; queueArea.append(queueHint);
  const queueForm = document.createElement('form');
  const queuePhoneLabel = document.createElement('label'); queuePhoneLabel.textContent = 'Nomor tujuan, kode negara dan angka saja'; const queuePhone = document.createElement('input'); queuePhone.type = 'tel'; queuePhone.pattern = '[1-9][0-9]{7,14}'; queuePhone.required = true; queuePhoneLabel.append(queuePhone); queueForm.append(queuePhoneLabel);
  const queueTextLabel = document.createElement('label'); queueTextLabel.textContent = 'Pesan uji'; const queueText = document.createElement('textarea'); queueText.required = true; queueText.maxLength = 512; queueText.rows = 3; queueTextLabel.append(queueText); queueForm.append(queueTextLabel);
  const kindLabel = document.createElement('label'); kindLabel.textContent = 'Jenis'; const kind = document.createElement('select'); kind.append(new Option('Pesan biasa', 'text'), new Option('OTP uji', 'otp')); kindLabel.append(kind); queueForm.append(kindLabel);
  const expiryLabel = document.createElement('label'); expiryLabel.textContent = 'Berlaku selama'; const expiry = document.createElement('select'); expiry.append(new Option('7 menit', '7'), new Option('5 menit', '5'), new Option('10 menit', '10'), new Option('24 jam', '1440')); expiryLabel.append(expiry); queueForm.append(expiryLabel);
  const expiryHint = document.createElement('p'); expiryHint.textContent = 'Jika kedua nomor gagal, antrean menunggu minimal 5 menit. Pesan yang lebih dulu kedaluwarsa tidak dikirim.'; queueForm.append(expiryHint);
  const queueSubmit = document.createElement('button'); queueSubmit.textContent = 'Masukkan ke antrean'; queueForm.append(queueSubmit); const queueResult = document.createElement('p'); queueResult.setAttribute('role', 'status'); queueForm.append(queueResult); let pendingRequest;
  queueForm.addEventListener('submit', async (event) => { event.preventDefault(); queueSubmit.disabled = true; queueResult.textContent = 'Menyimpan pesan…';
    try {
      const fingerprint = JSON.stringify([queuePhone.value, queueText.value, kind.value, expiry.value]);
      if (!pendingRequest || pendingRequest.fingerprint !== fingerprint) { const minutes = kind.value === 'otp' ? Math.min(Number(expiry.value), 5) : Number(expiry.value); pendingRequest = { fingerprint, body:{ request_id:crypto.randomUUID(), phone:queuePhone.value, text:queueText.value, kind:kind.value, expires_at:Date.now() + minutes * 60_000 } }; }
      await api('/api/branches/' + encodeURIComponent(branch.id) + '/jobs', { method:'POST', body:pendingRequest.body });
      pendingRequest = undefined; queueText.value = ''; queueResult.textContent = 'Pesan masuk antrean. Pantau statusnya di bawah.'; await renderQueue();
    } catch (error) { queueResult.textContent = 'Antrean belum dapat dipastikan. Menekan tombol lagi dengan isian yang sama memakai ID yang sama.'; }
    finally { queueSubmit.disabled = false; }
  });
  queueArea.append(queueForm);
  const queueStatus = document.createElement('p'); queueStatus.setAttribute('role', 'status');
  const jobList = document.createElement('div'); queueArea.append(queueStatus, jobList); area.append(queueArea);
  const jobRows = new Map(); let queueRequest = 0;
  async function renderQueue() {
    const request = ++queueRequest;
    let result;
    try { result = await api('/api/branches/' + encodeURIComponent(branch.id) + '/jobs'); }
    catch { if (isCurrent() && request === queueRequest) setQueueStatus('Antrean belum tersedia.'); return; }
    if (!isCurrent() || request !== queueRequest) return;
    if (!Array.isArray(result.jobs)) { setQueueStatus('Antrean belum tersedia.'); return; }
    description.textContent = branch.name + ' · Utama: ' + show(result.primary) + ' · Cadangan: ' + show(result.backup);
    updateConnectionActions(result.primary, result.backup, result.revision);
    const names = { queued:'Menunggu dikirim', sending:'Sedang mengirim', waiting_retry:'Hasil pengiriman belum diketahui · Menunggu percobaan ulang', waiting_event:'Menunggu perubahan koneksi', waiting_directory:'Menunggu direktori ranting', blocked:'Terhenti karena kendala antrean', submitted:'Permintaan kirim selesai · penerimaan belum terkonfirmasi', unknown:'Hasil pengiriman belum diketahui', expired:'Kedaluwarsa', cancelled:'Dibatalkan' };
    const jobs = result.jobs.slice().reverse(); const ids = new Set(jobs.map((job) => job.id));
    for (const [id, view] of jobRows) { if (!ids.has(id)) { view.item.remove(); jobRows.delete(id); } }
    for (let index = 0; index < jobs.length; index++) {
      const job = jobs[index]; const id = job.id;
      if (!jobRows.has(id)) {
        const item = document.createElement('div'); item.className = 'row';
        const label = document.createElement('span'); const details = document.createElement('small');
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Batalkan';
        cancel.addEventListener('click', async () => {
          if (!isCurrent()) return;
          cancel.disabled = true;
          try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/jobs/' + encodeURIComponent(id) + '/cancel', { method:'POST', body:{} }); await renderQueue(); }
          catch (error) { if (isCurrent()) notice(errorText(error)); }
          finally { cancel.disabled = false; }
        });
        item.append(label, details, cancel); jobRows.set(id, { item, label, details, cancel });
      }
      const { item, label, details, cancel } = jobRows.get(id);
      let statusText = job.status === 'waiting_event' && job.event_seen ? 'Perubahan terdeteksi · Menunggu akhir jeda' : (names[job.status] || job.status);
      if (job.receipt === 'read') statusText = 'Dibaca' + (['expired','cancelled'].includes(job.status) ? ' · ' + names[job.status] : '');
      else if (job.receipt === 'delivered') statusText = 'Diterima oleh perangkat penerima' + (['expired','cancelled'].includes(job.status) ? ' · ' + names[job.status] : '');
      else if (job.receipt === 'server') statusText = 'Diterima server WhatsApp · perangkat penerima belum diketahui' + (['expired','cancelled'].includes(job.status) ? ' · ' + names[job.status] : '');
      else if (job.receipt === 'rejected') statusText = 'Ditolak server WhatsApp';
      else if (job.status === 'submitted' && !job.receipt_tracking) statusText = 'Permintaan kirim selesai · Pesan lama, tanda terima tidak dipantau';
      label.textContent = (job.kind === 'otp' ? 'OTP uji' : 'Pesan uji') + ' · Tujuan ' + job.recipient_masked + ' · ID ' + job.id + ' · ' + statusText + ' · Percobaan: ' + job.attempts.filter((attempt) => attempt.result !== 'not_started').length + (job.unknown ? ' · Pernah tidak pasti; pesan mungkin ganda' : '') + (job.next_at > Date.now() && ['waiting_retry','waiting_event'].includes(job.status) ? ' · Jeda sampai ' + new Date(job.next_at).toLocaleTimeString('id-ID') : '') + (!['submitted','unknown','expired','cancelled'].includes(job.status) ? ' · Berlaku sampai ' + new Date(job.expires).toLocaleTimeString('id-ID') : '') + (job.status === 'waiting_event' && job.next_at >= job.expires ? ' · Kedaluwarsa sebelum akhir jeda' : '') + (job.attempts.some((attempt) => attempt.late === 'submitted' || (['expired','cancelled'].includes(job.status) && attempt.result === 'submitted')) ? ' · Ada hasil kirim setelah proses berakhir' : '');
      details.hidden = !job.attempts.length;
      if (job.attempts.length) { const results = { running:'sedang berjalan', submitted:'permintaan selesai', unknown:'hasil belum pasti', not_started:'tidak dimulai' }; details.textContent = 'Riwayat: ' + job.attempts.map((attempt, index) => (index + 1) + '. ' + (attempt.receipt === 'rejected' ? 'ditolak server WhatsApp' : (results[attempt.result] || attempt.result) + (attempt.late === 'submitted' ? ' (hasil terlambat: selesai)' : ''))).join(' · '); }
      cancel.hidden = ['submitted','unknown','expired','cancelled'].includes(job.status);
      const position = jobList.children[index];
      if (position !== item) jobList.insertBefore(item, position ?? null);
    }
    setQueueStatus(jobs.length ? '' : 'Belum ada pesan dalam antrean.');
  }
  function setQueueStatus(message) { if (queueStatus.textContent !== message) queueStatus.textContent = message; }
  async function refreshQueue() { if (!isCurrent()) return; await renderQueue(); if (isCurrent()) setTimeout(refreshQueue, 2000); }
  void refreshQueue();
  let pending = [];
  try { pending = (await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair')).pairings; }
  catch (error) { if (isCurrent()) notice(errorText(error)); return false; }
  if (!isCurrent()) return false;
  for (const pair of pending) {
    const info = document.createElement('p'); info.textContent = 'Penautan ' + (pair.slot === 'primary' ? 'utama' : 'cadangan') + ': ' + (labels[pair.status] || pair.status) + ' · ' + (pair.linked ? 'Kredensial lengkap' : 'Kredensial belum lengkap') + ' · ID sesi: ' + pair.session_id; area.append(info);
    if (pair.linked && (pair.status === 'disconnected' || pair.status === 'inspection_required' || pair.status === 'failed')) { const resume = document.createElement('button'); resume.type = 'button'; resume.className = 'secondary'; resume.textContent = 'Sambung kembali'; resume.addEventListener('click', async () => { try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair/' + encodeURIComponent(pair.session_id) + '/resume', { method:'POST', body:{} }); if (await reloadBranch()) notice('Sambungan kembali sedang dimulai.'); } catch (error) { notice(errorText(error)); } }); area.append(resume); }
    const progress = document.createElement('p'); progress.textContent = pair.error ? 'Penautan belum selesai: ' + errorText(new Error(pair.error)) : 'Menunggu penautan WhatsApp…'; area.append(progress);
    if (!pair.error) watchPending(branch, pair.session_id, pair.slot, progress, generation, isCurrent);
    if (pair.error && pair.linked && pair.status === 'connected') { const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Coba simpan lagi'; retry.addEventListener('click', async () => { try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair/' + encodeURIComponent(pair.session_id) + '/finish', { method:'POST', body:{} }); if (await reloadBranch()) notice('Nomor tertaut dan tersimpan pada ranting.'); } catch (error) { notice(errorText(error)); } }); area.append(retry); }
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Hentikan proses pemetaan';
    cancel.addEventListener('click', async () => { if (!confirm('Hentikan pemetaan? Sesi tidak dihapus dan WhatsApp tidak logout. Catat ID sesi untuk pemeriksaan.')) return; try { await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair/' + encodeURIComponent(pair.session_id) + '/cancel', { method:'POST', body:{} }); if (await reloadBranch()) notice('Pemetaan dihentikan. ID sesi: ' + pair.session_id); } catch (error) { notice(errorText(error)); } }); area.append(cancel);
  }
  if (!data.primary || !data.backup) {
    const form = document.createElement('form'); const title = document.createElement('h3'); title.textContent = 'Tautkan nomor uji baru'; form.append(title);
    const phoneLabel = document.createElement('label'); phoneLabel.textContent = 'Nomor dengan kode negara, hanya angka (contoh 628...)'; const phone = document.createElement('input'); phone.name = 'phone'; phone.type = 'tel'; phone.required = true; phone.pattern = '[1-9][0-9]{7,14}'; phoneLabel.append(phone); form.append(phoneLabel);
    const methodLabel = document.createElement('label'); methodLabel.textContent = 'Cara penautan'; const method = document.createElement('select'); method.append(new Option('Kode penautan', 'code'), new Option('Pindai QR', 'qrcode')); methodLabel.append(method); form.append(methodLabel);
    const slotLabel = document.createElement('label'); slotLabel.textContent = 'Posisi'; const select = document.createElement('select'); if (!data.primary) select.append(new Option('Utama', 'primary')); if (!data.backup) select.append(new Option('Cadangan', 'backup')); slotLabel.append(select); form.append(slotLabel);
    const button = document.createElement('button'); button.textContent = 'Minta kode penautan'; form.append(button); const result = document.createElement('p'); result.setAttribute('role', 'status'); form.append(result);
    const syncMethod = () => { const useQr = method.value === 'qrcode'; phone.required = !useQr; phone.disabled = useQr; phoneLabel.hidden = useQr; button.textContent = useQr ? 'Tampilkan QR' : 'Minta kode penautan'; };
    method.addEventListener('change', syncMethod); syncMethod();
    form.addEventListener('submit', async (event) => { event.preventDefault(); button.disabled = true; const slot = select.value; try {
      if (method.value === 'qrcode') {
        result.textContent = 'Meminta kode QR…';
        const pair = await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair', { method:'POST', body:{ method:'qrcode', slot, revision:data.revision } });
        if (!isCurrent()) return;
        phone.value = '';
        result.textContent = 'Menunggu gambar kode QR…';
        const img = document.createElement('img'); img.alt = 'Kode QR penautan WhatsApp'; img.width = 220; img.height = 220; img.hidden = true;
        const qrUrl = '/api/branches/' + encodeURIComponent(branch.id) + '/pair/' + encodeURIComponent(pair.session_id) + '/qrcode';
        function qrStatus(message) { if (isCurrent() && result.textContent !== message) result.textContent = message; }
        img.addEventListener('load', () => { img.hidden = false; qrStatus('Kode QR siap. Pindai dengan WhatsApp di HP.'); });
        img.addEventListener('error', () => { img.hidden = true; qrStatus('Gambar QR belum tersedia. Dashboard akan mencoba lagi otomatis selama penautan aktif.'); });
        img.src = qrUrl; form.append(img);
        const progress = document.createElement('p'); progress.textContent = 'Menunggu penautan WhatsApp…'; form.append(progress);
        watchPending(branch, pair.session_id, slot, progress, generation, isCurrent, (pending) => {
          if (pending.error || ['failed', 'retired', 'connected'].includes(pending.status)) {
            img.remove(); qrStatus('');
          } else img.src = qrUrl + '?t=' + Date.now();
        });
      } else {
        result.textContent = 'Meminta kode penautan…';
        const pair = await api('/api/branches/' + encodeURIComponent(branch.id) + '/pair', { method:'POST', body:{ phone:phone.value, slot, revision:data.revision } }); if (!isCurrent()) return; phone.value = ''; result.textContent = 'Kode: ' + pair.code + '. Masukkan kode di WhatsApp; nomor akan disimpan otomatis setelah terhubung.'; const progress = document.createElement('p'); progress.textContent = 'Menunggu penautan WhatsApp…'; form.append(progress); watchPending(branch, pair.session_id, slot, progress, generation, isCurrent); notice('Kode penautan siap.');
      }
    } catch (error) { if (isCurrent()) result.textContent = errorText(error); } finally { button.disabled = false; } });
    area.append(form);
  }
  return true;
}
async function renderBranches() {
  $('branches').replaceChildren(); $('branch-details').replaceChildren(); $('account-branch').replaceChildren(new Option('Pilih ranting', ''));
  const result = await api('/api/branches'); branches = result.branches;
  if (!branches.length) $('branches').textContent = 'Tidak ada ranting yang dapat ditampilkan.';
  for (const branch of branches) {
    $('account-branch').append(new Option(branch.name + ' (' + branch.code + ')', branch.id));
    $('branches').append(row(branch.name + ' (' + branch.code + ')', 'Lihat', async () => {
      notice(''); await showBranch(branch);
    }));
  }
}
async function renderAccounts() {
  if (me.role !== 'admin') return;
  const result = await api('/api/accounts'); const area = $('accounts'); area.replaceChildren(); $('reset-account').replaceChildren(new Option('Pilih akun', ''));
  for (const account of result.accounts) {
    const item = document.createElement('div'); item.className = 'row'; const label = document.createElement('span');
    const branch = branches.find((v) => v.id === account.branchId); label.textContent = account.username + ' — ' + (account.role === 'admin' ? 'Admin pusat' : (branch ? branch.name : 'Ranting tidak tersedia')) + (account.active ? ' · Aktif' : ' · Nonaktif'); item.append(label);
    const actions = document.createElement('div'); actions.className = 'actions';
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.textContent = account.active ? 'Nonaktifkan' : 'Aktifkan';
    toggle.addEventListener('click', async () => { if (!confirm('Ubah status akun ini?')) return; try { await api('/api/accounts/' + encodeURIComponent(account.id) + '/active', { method: 'PUT', body: { active: !account.active } }); await renderAccounts(); notice('Status akun diperbarui.'); } catch (error) { notice(errorText(error)); } });
    $('reset-account').append(new Option(account.username, account.id));
    actions.append(toggle); item.append(actions); area.append(item);
  }
}
async function render() {
  me = await api('/api/me'); csrf = me.csrf; $('login').hidden = true; $('app').hidden = false; $('who').textContent = me.username + (me.role === 'admin' ? ' · Admin pusat' : ' · Pengurus ranting');
  $('password-card').hidden = !me.mustChange; $('dashboard').hidden = me.mustChange; $('accounts-card').hidden = me.role !== 'admin';
  if (!me.mustChange) { try { await renderBranches(); } catch (error) { notice(errorText(error)); } try { await renderAccounts(); } catch (error) { notice(errorText(error)); } }
}
$('login-form').addEventListener('submit', async (event) => { event.preventDefault(); notice(''); const form = event.currentTarget; const f = new FormData(form); try { await api('/api/login', { method:'POST', body:{ username:f.get('username'), password:f.get('password') } }); form.reset(); await render(); } catch (error) { notice(errorText(error)); } });
$('logout').addEventListener('click', async () => { try { await api('/api/logout', { method:'POST', body:{} }); } catch {} showLoggedOut(); notice('Anda telah keluar.'); });
$('password-form').addEventListener('submit', async (event) => { event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); try { await api('/api/password', { method:'POST', body:{ current:f.get('current'), next:f.get('next') } }); form.reset(); showLoggedOut(); notice('Kata sandi diganti. Silakan masuk kembali.'); } catch (error) { notice(errorText(error)); } });
$('account-form').addEventListener('submit', async (event) => { event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); const role = f.get('role'); try { await api('/api/accounts', { method:'POST', body:{ username:f.get('username'), password:f.get('password'), role, branchId:role === 'branch' ? f.get('branchId') : null } }); form.reset(); await renderAccounts(); notice('Akun dibuat.'); } catch (error) { notice(errorText(error)); } });
$('audit-load').addEventListener('click', async () => { try { const data = await api('/api/audit'); const area = $('audit'); area.replaceChildren(); const events = [ ...data.accounts.map((v) => ({ time:v.time, text:'Akun: ' + v.action + ' · ' + v.actor + ' → ' + v.target })), ...data.mappings.map((v) => ({ time:v.time, text:'Pemetaan ranting ' + v.branch + ' · pelaku ' + v.actor })) ].sort((a,b) => b.time-a.time); for (const item of events.slice(0, 100)) area.append(row(new Date(item.time).toLocaleString('id-ID') + ' · ' + item.text)); if (!events.length) area.textContent = 'Belum ada catatan.'; } catch (error) { notice(errorText(error)); } });
$('reset-form').addEventListener('submit', async (event) => { event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); if (!confirm('Reset sandi akun ini dan cabut sesi masuknya?')) return; try { await api('/api/accounts/' + encodeURIComponent(f.get('id')) + '/password', { method:'PUT', body:{ password:f.get('password') } }); form.reset(); notice('Kata sandi direset.'); } catch (error) { notice(errorText(error)); } });
render().catch(() => showLoggedOut());
`;
