'use strict';

(() => {
  const session = window.previewSession;
  const layout = document.querySelector('[data-shell-page]');
  const main = layout.querySelector('main');
  const el = (tag,text,cls) => {const node=document.createElement(tag); if(text)node.textContent=text; if(cls)node.className=cls; return node;};
  const link = (text,href) => {const node=el('a',text,'ops-button primary');node.href=href;return node;};
  const role = session.roles[session.role];
  const identity = layout.querySelector('.shell-account .shell-brand-copy');
  if (identity) {
    identity.querySelector('strong').textContent=role;
    identity.querySelector('small').textContent=session.scoped()?session.scopes[session.scope]:'Akun contoh';
    const avatar=identity.previousElementSibling;
    if(avatar)avatar.textContent=role.split(' ').map(word=>word[0]).join('').slice(0,2).toUpperCase();
  } else {
    const profile=document.querySelector('.shell-account .shell-brand-copy');
    if(profile){profile.querySelector('strong').textContent=role;profile.querySelector('small').textContent=session.scoped()?session.scopes[session.scope]:'Akun contoh';}
  }
  const toggle=el('button',undefined,'shell-control preview-scenario');
  toggle.type='button';toggle.setAttribute('aria-label','Atur skenario mockup');toggle.title='Atur skenario mockup';toggle.setAttribute('aria-haspopup','dialog');
  toggle.innerHTML='<svg class="shell-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v4m0 4v8m7-16v9m0 4v3m7-16v2m0 4v10M3 8h4v4H3zm7 5h4v4h-4zm7-7h4v4h-4z"/></svg>';
  layout.querySelector('.shell-top-actions').insertBefore(toggle,layout.querySelector('.theme-toggle'));
  const options={normal:'Normal',loading:'Sedang memuat',empty:'Tidak ada data',error:'Gagal memuat',expired:'Sesi habis',denied:'Akses ditolak'};
  toggle.addEventListener('click',()=>{
    const controls=el('div',undefined,'demo-form');
    const rolePicker=select('Peran',session.roles,session.role);
    const scopePicker=select('Cakupan',session.scopes,session.scope);
    const statePicker=select('Kondisi halaman',options,session.state||'normal');
    const scopeField=scopePicker.parentElement;
    const sync=()=>{scopeField.hidden=!['ranting','pengumpulan','keuangan'].includes(rolePicker.value);scopePicker.querySelector('[value="mwc"]').disabled=rolePicker.value==='ranting';if(rolePicker.value==='ranting'&&scopePicker.value==='mwc')scopePicker.value='melati';};
    rolePicker.addEventListener('change',sync);sync();
    controls.append(rolePicker.parentElement,scopeField,statePicker.parentElement);
    const signOut=el('button','Keluar dari akun demo','ops-button');signOut.type='button';signOut.addEventListener('click',()=>session.signOut());controls.append(signOut);
    window.openDemoDialog({title:'Skenario mockup',lead:'Pilih peran dan kondisi untuk membandingkan tampilan. Tidak ada akses ke server staging.',body:controls,action:'Terapkan skenario',onConfirm:()=>session.openScenario({peran:rolePicker.value,cakupan:scopePicker.value,kondisi:statePicker.value==='normal'?'':statePicker.value})});
  });
  function select(label, choices, selected) {const field=el('label',label);const input=el('select');for(const [value,text] of Object.entries(choices))input.append(new Option(text,value));input.value=selected;field.append(input);return input;}
  if (!session.state) return;
  const clear=new URL(location.href);clear.searchParams.delete('state');
  const blocks={
    loading:['Memuat data','Pratinjau indikator sebelum data tampil.','Selesaikan simulasi',clear],
    empty:['Belum ada data','Tidak ada data untuk cakupan atau periode yang dipilih.','Kembali ke contoh data',clear],
    error:['Data belum dapat dimuat','Permintaan contoh gagal. Coba lagi untuk memuat data.','Coba lagi',clear],
    expired:['Sesi sudah berakhir','Masuk lagi dengan akun demo untuk melanjutkan.','Buka halaman masuk',session.login],
    denied:['Akses tidak tersedia',session.role==='petugas'?'Petugas tidak memiliki menu web di staging. Coba peran admin atau staf.':`Halaman ini tidak tersedia untuk ${role.toLowerCase()}.`,'Buka halaman sesuai peran',session.role==='petugas'?session.login:session.defaults()],
  };
  const [title,lead,cta,target]=blocks[session.state];
  const panel=el('section',undefined,'panel preview-state');
  panel.append(el('p','SKENARIO SIMULASI','eyebrow'),el('h1',title),el('p',lead,'document-info'));
  if(session.state==='loading')panel.append(el('div',undefined,'catalog-skeleton'));
  panel.append(link(cta,target));
  const keep=main.querySelector('footer');
  main.replaceChildren(panel,...(keep?[keep]:[]));
})();