'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');

function open(t, route = '/dashboard/', query = '', saved = null) {
  const { window: w } = new JSDOM(fs.readFileSync(path.join(root, route, 'index.html'), 'utf8'), {
    url: `http://127.0.0.1:4173${route}${query}`, runScripts: 'outside-only',
  });
  t.after(() => w.close());
  const media = new w.EventTarget(); media.matches = false; w.matchMedia = () => media;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  if (saved) w.sessionStorage.setItem('lazisnu-mockup:session-v1', JSON.stringify(saved));
  const scripts = [...w.document.querySelectorAll('script[src]')].filter(s => !s.src.endsWith('/assets/motion.js'));
  for (const script of [...scripts.filter(s=>!s.defer), ...scripts.filter(s=>s.defer)]) {
    Object.defineProperty(w.document, 'currentScript', { configurable: true, value: script });
    w.eval(fs.readFileSync(path.join(root, new URL(script.src).pathname), 'utf8'));
  }
  return w;
}
const $ = (w, id) => w.document.getElementById(id);
const modal = w => w.document.querySelector('dialog[open]');
function click(w, label) {
  const button = [...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
  assert.ok(button, label); button.click();
}
function submit(w, values = {}) {
  const dialog = modal(w); assert.ok(dialog);
  for (const [label, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      const group = [...dialog.querySelectorAll('fieldset')].find(f => f.querySelector('legend').textContent === label);
      assert.ok(group, label); for (const input of group.querySelectorAll('input')) input.checked = value.includes(input.value);
    } else {
      const field = [...dialog.querySelectorAll('label')].find(l => l.firstChild.textContent.trim() === label);
      assert.ok(field, label); field.querySelector('select,input,textarea').value = value;
    }
  }
  dialog.querySelector('button[type="submit"]').click();
}

test('menu mengikuti enam peran contoh dan cakupan dibatasi pada rincian', t => {
  for (const [role, count] of [['jelajah',13],['kecamatan',13],['ranting',10],['pengumpulan',1],['keuangan',1],['petugas',0]]) {
    const w=open(t,'/dashboard/','?peran='+role);
    assert.equal(w.document.querySelectorAll('.shell-nav a').length,count,role);
  }
  for (const [role, query] of [['kecamatan','?peran=kecamatan'],['ranting','?peran=ranting&cakupan=melati']]) {
    const approval=open(t,'/dashboard/persetujuan/',query);
    assert.equal(approval.previewSession.state,'',role);
    assert.ok([...approval.document.querySelectorAll('.shell-nav a')].some(link=>link.textContent.includes('Persetujuan tugas')),role);
  }
  const outside=open(t,'/dashboard/cans/','?peran=ranting&cakupan=melati&wilayah=kenanga');
  assert.equal(outside.previewSession.state,'denied');assert.equal($(outside,'rows'),null);
  const inside=open(t,'/dashboard/','',{role:'ranting',scope:'kenanga',expired:false});
  assert.equal($(inside,'scope').textContent,'Ranting Kenanga');assert.equal($(inside,'ranting').hidden,true);
});

test('label pemantauan mengikuti peran admin kecamatan atau ranting', t => {
  const district = open(t, '/dashboard/', '?peran=kecamatan');
  assert.equal(district.document.querySelector('.page-head .eyebrow').textContent, 'PEMANTAUAN KECAMATAN');
  const branch = open(t, '/dashboard/', '?peran=ranting&cakupan=melati');
  assert.equal(branch.document.querySelector('.page-head .eyebrow').textContent, 'PEMANTAUAN RANTING');
});

test('halaman Produktivitas PPK tidak menampilkan tautan kembali ke Ringkasan', t => {
  const w = open(t, '/dashboard/produktivitas/');
  assert.equal(w.document.querySelector('#catalog-back'), null);
  assert.doesNotMatch(w.document.querySelector('main').textContent, /Kembali ke Ringkasan/);
});

test('kontrol sidebar desktop dan drawer mobile mempertahankan fokus dan preferensi', t => {
  const w = open(t);
  const { document } = w;
  const desktop = document.querySelector('#dashboard-sidebar .shell-collapse');
  const mobile = document.querySelector('.shell-top .nav__toggle');
  const drawer = $(w, 'dashboard-drawer');
  const breakpoint = w.matchMedia('(max-width: 900px)');
  assert.equal(desktop.hidden, false);
  assert.equal(mobile.hidden, true);
  assert.equal(desktop.getAttribute('aria-controls'), 'dashboard-sidebar');
  assert.equal(desktop.getAttribute('aria-expanded'), 'true');
  desktop.focus(); desktop.click();
  assert.equal(desktop.getAttribute('aria-expanded'), 'false');
  assert.equal(w.localStorage.getItem('lazisnu-mockup:sidebar'), 'compact');
  assert.equal(document.activeElement, desktop);

  breakpoint.matches = true; breakpoint.dispatchEvent(new w.Event('change'));
  assert.equal(desktop.hidden, true);
  assert.equal(mobile.hidden, false);
  assert.equal(document.activeElement, mobile);
  assert.equal(mobile.getAttribute('aria-controls'), drawer.id);
  mobile.click();
  assert.equal(drawer.open, true);
  assert.equal(mobile.getAttribute('aria-expanded'), 'true');
  const close = drawer.querySelector('.shell-close');
  assert.equal(document.activeElement, close);
  close.click();
  assert.equal(drawer.open, false);
  assert.equal(document.activeElement, mobile);

  breakpoint.matches = false; breakpoint.dispatchEvent(new w.Event('change'));
  assert.equal(desktop.hidden, false);
  assert.equal(mobile.hidden, true);
  assert.equal(desktop.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, desktop);
});

test('dialog skenario, kondisi halaman, dan akun demo masuk', t => {
  for (const [state,heading] of [['loading','Memuat data'],['empty','Belum ada data'],['error','Data belum dapat dimuat'],['expired','Sesi sudah berakhir'],['denied','Akses tidak tersedia']]) {
    const w=open(t,'/dashboard/cans/','?state='+state);
    assert.equal(w.document.querySelector('main h1').textContent,heading);assert.equal($(w,'records'),null);
  }
  const normal=open(t);normal.document.querySelector('.preview-scenario').click();assert.match(modal(normal).textContent,/Atur|Skenario mockup/);
  const login=open(t,'/login/','',{role:'keuangan',scope:'anggrek',expired:true});
  assert.equal($(login,'login-role').value,'keuangan');assert.equal($(login,'login-scope').value,'anggrek');
  click(login,'Isi akun demo');assert.match($(login,'identifier').value,/\.example$/);
});

test('Kaleng: validasi, contoh CSV gagal/berhasil, pengembalian, dan hapus', t => {
  const w=open(t,'/dashboard/cans/','?wilayah=melati');
  click(w,'Tambah kaleng');submit(w);assert.equal(modal(w).querySelectorAll('.form-error').length,2);
  submit(w,{'Nama pemilik contoh':'Pemilik contoh','Nomor WhatsApp contoh':'WA-DEMO'});assert.equal($(w,'inventory-total').textContent,'5');
  click(w,'Impor CSV');submit(w,{'Berkas contoh':'CSV tanpa kolom WhatsApp'});assert.match(modal(w).textContent,/CSV tidak dapat diimpor/);
  submit(w);submit(w,{'Berkas contoh':'CSV lengkap'});assert.match(modal(w).textContent,/Pratinjau impor/);submit(w);assert.equal(w.canPreview.rows().length,7);
  click(w,'Tindakan per kaleng');submit(w,{Tindakan:'Tandai dikembalikan'});submit(w,{Kaleng:'MLT-01'});assert.match(modal(w).textContent,/Pilih periode tugas/);submit(w);
  assert.equal(w.canPreview.rows().find(row=>row.code==='MLT-01').state,'returned');
  click(w,'Tindakan per kaleng');submit(w,{Tindakan:'Hapus permanen'});submit(w,{Kaleng:'MLT-01'});assert.equal(w.canPreview.rows().length,6);
});

test('Penugasan: antrean ke riwayat, transfer, tab periode, dan hak hapus', t => {
  const w=open(t,'/dashboard/assignments/','?peran=ranting&cakupan=melati&wilayah=melati');
  assert.equal($(w,'assignment-queue').hidden,false);assert.equal($(w,'assignment-history').hidden,true);
  assert.ok(![...w.document.querySelectorAll('button')].some(b=>b.textContent==='Hapus penugasan'));
  click(w,'Pilih petugas');submit(w,{'Kelompok kaleng':['MLT-05'],Petugas:'Petugas C'});assert.match(modal(w).textContent,/Konfirmasi penugasan/);submit(w);
  assert.equal(w.taskPreview.queue().join(','),'MLT-06');assert.equal(w.taskPreview.rows().find(row=>row.code==='MLT-05').staff,'Petugas C');
  click(w,'Riwayat penugasan');assert.equal($(w,'assignment-history').hidden,false);assert.match(w.location.search,/tab=riwayat/);
  click(w,'Transfer penugasan');submit(w,{'Kode kaleng':'MLT-05','Petugas pengganti':'Petugas C'});assert.equal(modal(w).querySelectorAll('.form-error').length,1);
  submit(w,{'Petugas pengganti':'Petugas A'});assert.equal(w.taskPreview.rows().find(row=>row.code==='MLT-05').state,'reassigned');
  const previous=open(t,'/dashboard/assignments/','?wilayah=melati&tab=riwayat&month=5');assert.equal(previous.taskPreview.rows().length,2);assert.equal(previous.taskPreview.queue().length,0);
});

test('Persetujuan: periode sebelumnya menghalangi aksi, bukan penanda eskalasi', t => {
  const no=open(t,'/dashboard/persetujuan/','?peran=pengumpulan&cakupan=kenanga');
  assert.equal($(no,'draft-list').children.length,1);no.document.querySelector('[data-draft="kenanga"]').click();$(no,'confirm-draft').click();
  assert.ok(modal(no));assert.match($(no,'draft-modal-note').textContent,/sebelumnya belum tuntas/);
  const ok=open(t,'/dashboard/persetujuan/','?peran=keuangan&cakupan=anggrek');
  ok.document.querySelector('[data-draft="anggrek"]').click();$(ok,'confirm-draft').click();assert.equal(modal(ok),null);assert.match($(ok,'review-notice').textContent,/disetujui/);
});

test('BA: hanya cakupan sendiri dan tombol unduh setelah generate berhasil; DLQ khusus admin', t => {
  const ba=open(t,'/dashboard/setoran/','?peran=ranting&cakupan=melati');assert.equal($(ba,'deposit-rows').children.length,1);
  click(ba,'Lihat BA');$(ba,'doc-scenario').value='error';click(ba,'Generate PDF contoh');assert.equal($(ba,'doc-download').hidden,true);assert.match($(ba,'doc-feedback').textContent,/gagal/);
  $(ba,'doc-scenario').value='ok';click(ba,'Generate PDF contoh');assert.equal($(ba,'doc-download').hidden,false);
  const wa=open(t,'/dashboard/wa-monitor/','?peran=ranting&cakupan=melati');assert.doesNotMatch($(wa,'catalog-workspace').textContent,/Kenanga|DLQ/);
  const admin=open(t,'/dashboard/wa-monitor/');click(admin,'Bersihkan antrean');submit(admin);assert.doesNotMatch($(admin,'catalog-workspace').textContent,/JOB-DEMO-01/);
});
