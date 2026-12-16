'use strict';

const copy = { active: 'Ditugaskan', done: 'Selesai', reassigned: 'Ditugaskan ulang', missed: 'Terlewat' };
const regions = [
  { id: 'melati', name: 'Ranting Melati', kind: 'Ranting', prefix: 'MLT', tasks: [['01', 'Petugas A', 'done'], ['02', 'Petugas A', 'done'], ['03', 'Petugas B', 'done'], ['04', 'Petugas B', 'active']] },
  { id: 'kenanga', name: 'Ranting Kenanga', kind: 'Ranting', prefix: 'KNG', tasks: [['01', 'Petugas C', 'done'], ['02', 'Petugas D', 'done'], ['03', 'Petugas D', 'done'], ['04', 'Petugas C', 'missed']] },
  { id: 'anggrek', name: 'Dukuh Anggrek', kind: 'Dukuh · Ranting Kenanga', prefix: 'AGK', tasks: [['01', 'Petugas E', 'done'], ['02', 'Petugas E', 'done'], ['03', 'Petugas F', 'reassigned'], ['04', 'Petugas F', 'active']] },
];
const $ = (id) => document.getElementById(id);
const doneCount = (region) => region.tasks.filter(([, , state]) => state === 'done').length;
const arrow = '<svg class="ops-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>';
const picked = new URLSearchParams(location.search).get('wilayah');
const visibleRegions=regions.filter(({id})=>window.previewSession.acceptsBranch(id==='anggrek'?'kenanga':id));
const region = visibleRegions.find(({ id }) => id === picked);
const pastTasks=region?.tasks.filter(([, , state])=>state==='done').slice(0,2).map(row=>[...row])||[];
const waiting={'6':['05','06'],'5':[]};
const month=()=>$('assignment-period').value;
const activeTasks=()=>month()==='5'?pastTasks:region.tasks;
const available=()=>waiting[month()];
const periodLabel=()=>$('assignment-period').selectedOptions[0].textContent;
let view=new URLSearchParams(location.search).get('tab')==='riwayat'?'riwayat':'kelola';
const progressText = (item) => `${doneCount(item)} dari ${item.tasks.length} selesai`;

function renderList() {
  $('total-tasks').textContent=visibleRegions.reduce((total,item)=>total+item.tasks.length,0);
  $('closed-tasks').textContent=visibleRegions.reduce((total,item)=>total+doneCount(item),0);
  $('region-list').innerHTML = visibleRegions.map((item) => `<article class="ops-row"><div><strong>${item.name}</strong><small>${item.kind}</small></div><div class="progress-cell">${progressText(item)}<span class="track" style="--fill:${doneCount(item) / item.tasks.length * 100}%" aria-hidden="true"></span></div><div class="ops-actions"><a class="ops-button" href="?wilayah=${item.id}" aria-label="Lihat penugasan ${item.name}">Lihat penugasan ${arrow}</a></div></article>`).join('');
}
function renderTasks() {
  const query = $('task-search').value.trim().toLocaleLowerCase('id-ID');
  const state = $('task-state').value;
  const officer = $('task-officer').value;
  const list=activeTasks();
  const tasks = list.filter(([serial, staff, status]) => `${region.prefix}-${serial}`.toLocaleLowerCase('id-ID').includes(query) && (state === 'all' || status === state) && (officer === 'all' || staff === officer));
  $('task-count').textContent = view==='kelola' ? `${available().length} kaleng belum ditugaskan pada ${periodLabel()}` : `${tasks.length} dari ${list.length} penugasan ditampilkan`;
  $('task-empty').hidden = tasks.length !== 0;
  $('task-rows').innerHTML = tasks.map(([serial, staff, status]) => `<tr><td><strong>${region.prefix}-${serial}</strong><small class="mobile-sub">${staff}</small></td><td class="hide-mobile">${staff}</td><td><span class="ops-state ${status === 'missed' ? 'pending' : status}">${copy[status]}</span></td></tr>`).join('');
}

if (region) {
  if(new URLSearchParams(location.search).get('month')==='5')$('assignment-period').value='5';
  document.title = `${region.name} · Penugasan Rutin LAZISNU`;
  $('page-title').textContent = region.name;
  $('page-lead').textContent = 'Pantau status tugas per kaleng. Gunakan filter untuk melihat pekerjaan per petugas.';
  $('ops-scope-label').textContent = 'Periode penugasan wilayah';
  $('total-tasks').textContent = region.tasks.length;
  $('closed-tasks').textContent = doneCount(region);
  $('back-link').hidden = false;
  $('regions').hidden = true;
  $('tasks').hidden = false;
  function renderView(){
    const list=activeTasks();
    $('ops-scope').textContent=periodLabel();
    $('total-tasks').textContent=list.length;$('closed-tasks').textContent=list.filter(([, ,state])=>state==='done').length;
    $('tasks').dataset.view=view;
    $('assignment-queue').hidden=view!=='kelola';$('assignment-history').hidden=view!=='riwayat';
    $('queue-tab').setAttribute('aria-pressed',String(view==='kelola'));$('history-tab').setAttribute('aria-pressed',String(view==='riwayat'));
    $('queue-rows').innerHTML=available().map((serial,index)=>'<div class="ops-row"><div><strong>'+region.prefix+'-'+serial+'</strong><small>Kelompok '+(index+1)+' · 1 kaleng</small></div><span class="ops-state pending">Belum ditugaskan</span></div>').join('')||'<p class="ops-empty">Tidak ada kaleng dalam antrean periode ini.</p>';
    const picker=$('task-officer'), last=picker.value;picker.replaceChildren(new Option('Semua petugas','all'),...[...new Set(list.map(([,person])=>person))].map(person=>new Option(person,person)));if([...picker.options].some(o=>o.value===last))picker.value=last;
    renderTasks();
  }
  function updateUrl(){const url=new URL(location.href);url.searchParams.set('tab',view);url.searchParams.set('month',month());history.replaceState(null,'',url);}
  $('queue-tab').addEventListener('click',()=>{view='kelola';updateUrl();renderView();});
  $('history-tab').addEventListener('click',()=>{view='riwayat';updateUrl();renderView();});
  $('assignment-period').addEventListener('change',()=>{ $('task-search').value='';$('task-state').value='all';$('task-officer').value='all';updateUrl();renderView(); });
  $('task-search').addEventListener('input', renderTasks);
  $('task-state').addEventListener('change', renderTasks);
  $('task-officer').addEventListener('change', renderTasks);
  renderView();
  window.taskPreview={ periodLabel, queue:()=>available().map(serial=>region.prefix+'-'+serial), rows:()=>activeTasks().map(([serial,staff,state])=>({code:region.prefix+'-'+serial,staff,state})), apply(action,code,staff){
    const list=activeTasks();
    if(action==='assign'){
      let count=0;
      for(const candidate of new Set(Array.isArray(code)?code:[])){const index=available().findIndex(serial=>region.prefix+'-'+serial===candidate);if(index>=0){list.push([available()[index],staff,'active']);available().splice(index,1);count++;}}
      renderView();return count;
    }
    const index=list.findIndex(([serial])=>region.prefix+'-'+serial===code);
    if(index<0||list[index][2]==='done')return false;
    if(action==='delete'&&window.previewSession.districtControls()){available().push(list[index][0]);list.splice(index,1);}
    else if(action==='transfer'){list[index][1]=staff;list[index][2]='reassigned';}
    else return false;
    renderView();return true;
  } };
} else renderList();
