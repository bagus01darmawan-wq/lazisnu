'use strict';

(() => {
  const $=id=>document.getElementById(id);
  const cans=window.canPreview;
  const tasks=window.taskPreview;
  const host=cans?$('records'):$('tasks');
  if(!host||host.hidden||(!cans&&!tasks))return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const controls=el('div',undefined,'extra-tools');
  const message=el('p',undefined,'feedback');message.setAttribute('role','status');message.hidden=true;
  host.querySelector('.panel').before(el('p',cans?'Tindakan inventaris':'Tindakan penugasan','extra-caption'),controls,message);
  const feedback=text=>{message.hidden=false;message.textContent=`Simulasi: ${text} Data staging tidak berubah.`;};
  const show=(title,options={})=>window.openDemoDialog({title,...options});
  function button(text,callback,view){const n=el('button',text,'ops-button');n.type='button';if(view)n.dataset.taskView=view;n.addEventListener('click',callback);controls.append(n);}
  const choose=(label,items)=>[label,['',...items]];
  const selected=data=>data.Kaleng||[];
  const need=(key,text)=>data=>data[key]?.length?{}:{[key]:text};
  const all=(...checks)=>data=>Object.assign({},...checks.map(check=>check(data)));
  const periodField=['Periode tugas',['Juni 2026','Mei 2026']];
  const people=['Petugas A','Petugas B','Petugas C'];
  function unavailable(title,text='Tidak ada data yang memenuhi syarat untuk tindakan ini.'){show(title,{lead:text});}

  if(cans){
    const applicable=(action)=>cans.rows().filter(row=>({edit:()=>true,qr:()=>true,pause:()=>row.state==='active',resume:()=>['paused','returned'].includes(row.state),return:()=>row.state!=='returned',delete:()=>row.state==='returned'})[action]()).map(row=>row.code);
    const options=(action,bulk)=>{const rows=applicable(action);return bulk?['Kaleng',{multiple:rows}]:choose('Kaleng',rows);};
    const update=(action,data,text)=>{cans.apply(action,Array.isArray(selected(data))?selected(data):[selected(data)]);feedback(text);};
    const fields=[['Nama pemilik contoh'],['Dukuh contoh',['Lingkungan A','Lingkungan B']],['RT'],['RW'],['Nomor WhatsApp contoh','text']];
    const canCheck=all(need('Nama pemilik contoh','Isi nama pemilik contoh.'),need('Nomor WhatsApp contoh','Isi nomor contoh, misalnya WA-DEMO. Jangan masukkan nomor asli.'));
    const fieldCode=need('Kaleng','Pilih kaleng terlebih dahulu.');
    function atPeriod(kind,selection){show('Pilih periode tugas',{lead:'Perubahan kondisi akan dicatat pada periode yang dipilih.',facts:[['Kaleng',selection.join(', ')]],fields:[periodField,['Catatan contoh','textarea']],action:'Simpan perubahan contoh',onConfirm:data=>update(kind,{Kaleng:selection},`kondisi ${selection.length} kaleng diperbarui pada ${data['Periode tugas']}.`)});}
    function editCan(){show('Edit data kaleng',{fields:[options('edit'),...fields],validate:all(fieldCode,canCheck),action:'Simpan perubahan contoh',onConfirm:data=>update('edit',data,'data kaleng contoh diperbarui.')});}
    function qr(bulk){
      if(!applicable('qr').length)return unavailable('Cetak label QR');
      show(bulk?'Pilih kaleng untuk QR massal':'Pilih kaleng untuk label QR',{fields:[options('qr',bulk)],validate:fieldCode,action:'Tampilkan label contoh',onConfirm:data=>{
        const codes=bulk?selected(data):[selected(data)];const body=el('div');
        for(const code of codes){const card=el('figure',undefined,'demo-label');const qr=el('img',undefined,'demo-qr');qr.src='../../assets/qr-demo.svg';qr.alt=`QR contoh ${code}`;qr.width=160;qr.height=160;card.append(el('strong',code),qr);body.append(card);}
        show(bulk?'Cetak label QR massal':'Cetak label QR',{body,note:'QR contoh tidak menunjuk ke aset asli dan tidak dikirim ke printer.',action:'Simulasikan cetak',onConfirm:()=>feedback(`${codes.length} label contoh siap.`)});
      }});
    }
    function periodFlow(kind,bulk=false){
      const title=kind==='delete'?`Hapus kaleng permanen${bulk?' massal':''}?`:kind==='return'?`Tandai dikembalikan${bulk?' massal':''}?`:kind==='pause'?'Jadikan kaleng nonaktif':'Aktifkan kembali kaleng';
      if(!applicable(kind).length)return unavailable(title,kind==='delete'?'Hanya kaleng yang sudah dikembalikan yang dapat dihapus permanen dalam simulasi.':undefined);
      show(title,{fields:[options(kind,bulk)],validate:fieldCode,action:kind==='delete'?'Konfirmasi penghapusan contoh':'Pilih periode tugas',onConfirm:data=>{
        const chosen=bulk?selected(data):[selected(data)];
        if(kind==='delete')update(kind,{Kaleng:chosen},`${chosen.length} kaleng contoh dihapus.`);else atPeriod(kind,chosen);
      }});
    }
    function chooseAction(){
      const mapping={'Edit data':editCan,'Cetak satu QR':()=>qr(false),'Jadikan nonaktif':()=>periodFlow('pause'),'Aktifkan kembali':()=>periodFlow('resume'),'Tandai dikembalikan':()=>periodFlow('return'),'Hapus permanen':()=>periodFlow('delete')};
      show('Tindakan per kaleng',{fields:[['Tindakan',Object.keys(mapping)]],action:'Lanjutkan',onConfirm:data=>mapping[data.Tindakan]()});
    }
    function importCsv(){
      const good='Nama Pemilik,WhatsApp,Dukuh,RT,RW\nPemilik contoh A,WA-DEMO-A,Lingkungan A,,\nPemilik contoh B,WA-DEMO-B,Lingkungan B,,';
      const bad='Nama Pemilik\nPemilik contoh A';
      show('Impor data kaleng massal',{lead:'Gunakan fixture bawaan. Tidak ada berkas perangkat yang dibaca atau diunggah.',fields:[['Berkas contoh',['CSV lengkap','CSV tanpa kolom WhatsApp']]],action:'Periksa CSV contoh',onConfirm:data=>{
        const csv=data['Berkas contoh']==='CSV lengkap'?good:bad;
        const count=csv.split('\n').slice(1).filter(line=>{const [owner,wa]=line.split(',');return owner?.trim()&&wa?.trim();}).length;
        const valid=count>0;const body=el('pre',csv,'preview-pre');
        show(valid?'Pratinjau impor':'CSV tidak dapat diimpor',{body,lead:valid?'Dua baris siap ditambahkan ke inventaris contoh.':'Kolom WhatsApp tidak ditemukan. Perbaiki format berkas sebelum melanjutkan.',action:valid?'Impor dua kaleng contoh':'Pilih contoh lain',onConfirm:()=>valid?update('import',{},'dua kaleng contoh ditambahkan.'):importCsv()});
      }});
    }
    button('Tambah kaleng',()=>show('Tambah kaleng baru',{fields,validate:canCheck,action:'Simpan kaleng contoh',onConfirm:()=>update('add',{},'kaleng contoh ditambahkan.')}));
    button('Impor CSV',importCsv);button('Tindakan per kaleng',chooseAction);button('Cetak QR massal',()=>qr(true));
    button('Tandai dikembalikan massal',()=>periodFlow('return',true));button('Hapus massal',()=>periodFlow('delete',true));
  } else {
    const eligible=()=>tasks.rows().filter(item=>item.state!=='done');
    function chooseTask(kind){
      if(kind!=='assign'&&!eligible().length)return unavailable('Tidak ada tugas yang dapat dipilih');
      const task=choose('Kode kaleng',eligible().map(row=>row.code));
      const taskRequired=need('Kode kaleng','Pilih penugasan terlebih dahulu.');
      if(kind==='assign'){
        if(!tasks.queue().length)return unavailable('Antrean periode kosong');
        show('Pilih petugas',{sheet:true,fields:[['Kelompok kaleng',{multiple:tasks.queue()}],choose('Petugas',people)],validate:all(need('Kelompok kaleng','Pilih setidaknya satu kelompok.'),need('Petugas','Pilih petugas terlebih dahulu.')),action:'Tinjau penugasan',onConfirm:data=>show('Konfirmasi penugasan',{sheet:true,facts:[['Kaleng',data['Kelompok kaleng'].join(', ')],['Petugas',data.Petugas],['Periode',tasks.periodLabel()]],action:'Aktifkan tugas contoh',onConfirm:()=>{const count=tasks.apply('assign',data['Kelompok kaleng'],data.Petugas);if(count)feedback(`${count} tugas contoh diaktifkan dan muncul di Riwayat.`);}})});
      }else if(kind==='transfer'){
        show('Transfer penugasan',{fields:[task,choose('Petugas pengganti',people),['Alasan transfer','textarea']],validate:data=>({...taskRequired(data),...need('Petugas pengganti','Pilih petugas pengganti.')(data),...(eligible().find(row=>row.code===data['Kode kaleng'])?.staff===data['Petugas pengganti']?{'Petugas pengganti':'Pilih petugas yang berbeda.'}:{})}),action:'Transfer tugas contoh',onConfirm:data=>{if(tasks.apply('transfer',data['Kode kaleng'],data['Petugas pengganti']))feedback('petugas dan status tugas contoh diperbarui.');}});
      }else{
        show('Hapus penugasan?',{lead:'Kaleng tidak terhapus; hanya penugasannya yang dilepas.',fields:[task],validate:taskRequired,action:'Hapus tugas contoh',onConfirm:data=>{if(tasks.apply('delete',data['Kode kaleng']))feedback('penugasan contoh dihapus.');}});
      }
    }
    button('Petugas & beban kerja',()=>show('Petugas dan beban kerja',{facts:people.map(person=>[person,`${tasks.rows().filter(row=>row.staff===person&&row.state!=='done').length} tugas berjalan`])}));
    button('Pilih petugas',()=>chooseTask('assign'),'kelola');button('Transfer penugasan',()=>chooseTask('transfer'),'riwayat');
    if(window.previewSession.districtControls())button('Hapus penugasan',()=>chooseTask('delete'),'riwayat');
  }
})();
