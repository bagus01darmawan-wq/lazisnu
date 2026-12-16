'use strict';

// Nama, kode, lokasi, dan kondisi berikut hanya untuk simulasi lokal.
const conditions = {
  active: ['Aktif', 'Kaleng masih masuk daftar pemantauan.'],
  paused: ['Nonaktif', 'Kaleng dijeda dan perlu diverifikasi.'],
  damaged: ['Rusak', 'Kondisi fisik kaleng perlu ditindaklanjuti.'],
  lost: ['Hilang', 'Kaleng tidak ditemukan.'],
  returned: ['Dikembalikan', 'Kaleng sudah keluar dari daftar penjemputan.'],
};
const regions = [
  { id: 'melati', name: 'Ranting Melati', type: 'Ranting', tag: 'MLT', cans: [ ['01', 'Pemilik A', 'Lingkungan A', 'active'], ['02', 'Pemilik B', 'Lingkungan A', 'active'], ['03', 'Pemilik C', 'Lingkungan B', 'damaged'], ['04', 'Pemilik D', 'Lingkungan B', 'paused'] ] },
  { id: 'kenanga', name: 'Ranting Kenanga', type: 'Ranting', tag: 'KNG', cans: [ ['01', 'Pemilik E', 'Lingkungan A', 'active'], ['02', 'Pemilik F', 'Lingkungan B', 'active'], ['03', 'Pemilik G', 'Lingkungan B', 'active'], ['04', 'Pemilik H', 'Lingkungan C', 'lost'] ] },
  { id: 'anggrek', name: 'Dukuh Anggrek', type: 'Dukuh · Ranting Kenanga', tag: 'AGK', cans: [ ['01', 'Pemilik I', 'Lingkungan A', 'active'], ['02', 'Pemilik J', 'Lingkungan A', 'active'], ['03', 'Pemilik K', 'Lingkungan B', 'returned'], ['04', 'Pemilik L', 'Lingkungan B', 'paused'] ] },
];
const $ = (id) => document.getElementById(id);
const value = (id, text) => { $(id).textContent = text; };
const icon = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const code = (region, serial) => `${region.tag}-${serial}`;
const activeCount = (region) => region.cans.filter(([, , , condition]) => condition === 'active').length;
const visibleRegions = regions.filter(({id})=>window.previewSession.acceptsBranch(id === 'anggrek' ? 'kenanga' : id));
const region = visibleRegions.find((entry) => entry.id === new URLSearchParams(window.location.search).get('wilayah'));

function renderRegions() {
  $('region-list').innerHTML = visibleRegions.map((item) => `<article class="region-card"><div class="region-identity"><span>${icon('branch')}</span><p>${item.type}</p></div><h3>${item.name}</h3><dl><div><dt>Jumlah kaleng</dt><dd>${item.cans.length}</dd></div><div><dt>Aktif</dt><dd>${activeCount(item)}</dd></div></dl><a class="outline-btn" href="?wilayah=${item.id}" aria-label="Lihat kaleng ${item.name}">Lihat kaleng ${icon('arrow')}</a></article>`).join('');
}

function showDetail(entry) {
  const [serial, owner, area, condition] = entry;
  value('dialog-title', code(region, serial));
  $('can-details').innerHTML = [['Wilayah', region.name], ['Pemilik contoh', owner], ['Lokasi contoh', area], ['Kondisi aset', conditions[condition][0]], ['Keterangan', conditions[condition][1]]].map(([label, text]) => `<div><dt>${label}</dt><dd>${text}</dd></div>`).join('');
  $('can-dialog').showModal();
}

function renderRecords() {
  const q = $('search').value.trim().toLocaleLowerCase('id-ID');
  const selected = $('condition').value;
  const shown = region.cans.filter(([serial, owner, , condition]) => (selected === 'all' || condition === selected) && `${code(region, serial)} ${owner}`.toLocaleLowerCase('id-ID').includes(q));
  value('result-count', `${shown.length} dari ${region.cans.length} kaleng ditampilkan`);
  $('no-records').hidden = shown.length !== 0;
  $('rows').innerHTML = shown.map(([serial, owner, area, condition]) => `<tr><td><strong>${code(region, serial)}</strong><small><span class="mobile-owner">${owner} · </span>${area}</small></td><td>${owner}</td><td><span class="condition-chip ${condition}">${conditions[condition][0]}</span></td><td><button class="outline-btn" type="button" data-serial="${serial}" aria-label="Lihat rincian ${code(region, serial)}">Rincian ${icon('arrow')}</button></td></tr>`).join('');
}

if (region) {
  document.title = `${region.name} · Kaleng Infak LAZISNU`;
  value('cans-title', region.name);
  value('cans-lead', 'Cari kaleng berdasarkan nama pemilik atau kode. Filter awal menampilkan kaleng aktif.');
  value('inventory-label', 'Wilayah inventaris');
  value('inventory-scope', region.type);
  value('inventory-total', region.cans.length);
  value('inventory-active', activeCount(region));
  $('back-link').hidden = false;
  $('regions').hidden = true;
  $('records').hidden = false;
  $('search').addEventListener('input', renderRecords);
  $('condition').addEventListener('change', renderRecords);
  $('reset').addEventListener('click', () => { $('search').value = ''; $('condition').value = 'active'; renderRecords(); $('search').focus(); });
  $('rows').addEventListener('click', (event) => {
    const button = event.target.closest('[data-serial]');
    if (button) showDetail(region.cans.find(([serial]) => serial === button.dataset.serial));
  });
  renderRecords();
  window.canPreview = { rows:()=>region.cans.map(([serial,owner,area,state])=>({code:code(region,serial),owner,area,state})), apply(action, selected = []) {
    if (action==='add'||action==='import') {
      const amount=action==='add'?1:2;
      for(let i=0;i<amount;i++){const serial=String(Math.max(0,...region.cans.map(row=>Number(row[0])))+1).padStart(2,'0');region.cans.push([serial,'Pemilik simulasi','Lingkungan contoh','active']);}
    } else {
      for(let i=region.cans.length-1;i>=0;i--){const entry=region.cans[i];if(!selected.includes(code(region,entry[0])))continue;
        if(action==='delete'&&entry[3]==='returned')region.cans.splice(i,1);
        if(action==='return'&&entry[3]!=='returned')entry[3]='returned';
        if(action==='pause'&&entry[3]==='active')entry[3]='paused';
        if(action==='resume'&&['paused','returned'].includes(entry[3]))entry[3]='active';
        if(action==='edit')entry[2]='Lingkungan contoh diperbarui';
      }
    }
    value('inventory-total',region.cans.length); value('inventory-active',activeCount(region)); renderRecords();
  } };
} else {
  if (window.previewSession.scoped()) value('inventory-scope',window.previewSession.scopes[window.previewSession.scope]);
  value('inventory-total', visibleRegions.reduce((total, entry) => total + entry.cans.length, 0));
  value('inventory-active', visibleRegions.reduce((total, entry) => total + activeCount(entry), 0));
  renderRegions();
}
