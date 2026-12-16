'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const node = (tag, text, className) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; };
  const cfg = window.catalog[document.body.dataset.module];
  const session=window.previewSession;
  const moduleId=document.body.dataset.module;
  const tableConfigs=cfg.tables.map(table=>({...table,rows:table.rows.filter(row=>{
    if(!session.scoped())return true;
    if(moduleId==='wa-monitor'){
      if(table.title==='Antrean gagal (DLQ)')return false;
      const branch=String(row.cells[0]).split(' · ').at(-1);
      return session.acceptsBranch(table.title==='Log notifikasi'?branch:String(row.cells[1]));
    }
    if(moduleId==='resubmit'){const code=String(row.cells[1]).slice(0,3);return session.acceptsBranch({MLT:'melati',KNG:'kenanga',AGK:'anggrek'}[code]);}
    return !row.tags?.scope || session.acceptsBranch(row.tags.scope);
  })})).filter(table=>moduleId!=='wa-monitor'||table.title!=='Antrean gagal (DLQ)'||session.districtControls());
  const mode = cfg.accent || 'field';
  const heading = $('catalog-title');
  if (cfg.title) { heading.textContent = cfg.title; document.title = `${cfg.title} · LAZISNU`; }
  if (cfg.lead) $('catalog-lead').textContent = cfg.lead;
  if (cfg.back) { $('catalog-back').hidden = false; if (typeof cfg.back === 'string') { $('catalog-back').href = cfg.back; $('catalog-back').textContent = 'Kembali ke Ringkasan'; } }
  if (cfg.listTitle) $('catalog-list-title').textContent = cfg.listTitle;

  const summary = node('dl', undefined, `catalog-metrics ${mode}`);
  const scopedStats = session.scoped()&&moduleId==='users'&&!cfg.back ? [['Petugas terdaftar',tableConfigs[0].rows.length],['Akun aktif',tableConfigs[0].rows.filter(row=>row.tags.state==='Aktif').length],['Akun nonaktif',tableConfigs[0].rows.filter(row=>row.tags.state==='Nonaktif').length]]
    : session.scoped()&&moduleId==='wa-monitor' ? [['Pengiriman diproses',tableConfigs[0].rows.filter(row=>row.tags.state==='Diterima').length],['Menunggu',tableConfigs[0].rows.filter(row=>row.tags.state==='Menunggu').length],['Gagal',tableConfigs[0].rows.filter(row=>row.tags.state==='Gagal').length]]
    : session.scoped()&&moduleId==='resubmit' ? [['Catatan koreksi',tableConfigs[0].rows.length],['Cakupan',session.scopes[session.scope]]] : cfg.stats;
  for (const [label, value] of scopedStats) { const item = node('div'); item.append(node('dt',label),node('dd',value)); summary.append(item); }
  $('catalog-summary').append(summary);

  if (session.state) return;

  const feedback = (title) => { $('catalog-feedback').hidden = false; $('catalog-feedback').textContent = `Simulasi selesai: ${title}. Data asli tidak berubah.`; };
  function control(item) {
    if (item.href) { const link = node('a',item.label,'ops-button'); link.href = item.href; return link; }
    const button = node('button',item.label,'ops-button'); button.type = 'button';
    button.addEventListener('click', () => window.openDemoDialog({...item.dialog,onConfirm:()=>{
      if(item.effect==='clear-dlq') {const queue=tableConfigs.find(table=>table.title==='Antrean gagal (DLQ)');if(queue){queue.rows.length=0;render();$('catalog-list-title').tabIndex=-1;$('catalog-list-title').focus();}}
      feedback(item.dialog.title);
    }})); return button;
  }
  for (const item of cfg.actions || []) $('catalog-actions').append(control(item));
  const workspace = $('catalog-workspace');
  if (cfg.trend && !session.scoped()) {
    const chart = node('div',undefined,'panel catalog-trend');
    chart.append(node('h3','Tren notifikasi 7 hari'),node('p','Pengiriman diproses dan gagal · data contoh','document-info'));
    const plot=node('ol',undefined,'catalog-plot');
    const max=Math.max(...cfg.trend.flatMap(([,sent,failed])=>[sent,failed]));
    for(const [date,sent,failed] of cfg.trend){const item=node('li');const group=node('span',undefined,'catalog-bar-pair');for(const [count,kind] of [[sent,'sent'],[failed,'failed']]){const bar=node('i',undefined,kind);bar.style.setProperty('--column',`${100*count/max}%`);bar.setAttribute('aria-hidden','true');group.append(bar);}item.append(group,node('small',date),node('span',`${sent} diproses, ${failed} gagal`,'sr'));plot.append(item);}chart.append(plot);workspace.append(chart);
  }
  const tools = node('div',undefined,'ops-tools catalog-tools');
  const searchLabel = node('label','Cari dalam daftar','search-control'); const search = node('input'); search.type = 'search'; searchLabel.append(search); tools.append(searchLabel);
  const filters = (cfg.filters || []).filter(filter=>!session.scoped()||filter.key!=='scope').map(({title, values, key}) => { const label=node('label',title); const select=node('select'); select.append(new Option('Semua',''),...values.map(value=>new Option(value,value))); label.append(select);tools.append(label);return {select,key}; });
  if (document.body.dataset.module === 'produktivitas') {
    const params = new URLSearchParams(location.search);
    for (const {select,key} of filters) { const value=params.get(key === 'period' ? 'periode' : 'wilayah'); if ([...select.options].some(option=>option.value===value)) select.value=value; else if (key === 'period') select.value='Juni 2026'; }
  }
  const reset=node('button','Atur ulang','ops-button');reset.type='button';tools.append(reset);
  workspace.append(tools);
  const theme = (value) => typeof value === 'object' ? value.label : value;
  const rows = node('div',undefined,'catalog-tables'); workspace.append(rows);
  function render() {
    let count = 0;
    const productivityTotals = [0,0,0];
    const q = search.value.trim().toLocaleLowerCase('id-ID');
    rows.replaceChildren();
    for (const table of tableConfigs) {
      const filtered=table.rows.filter(row=>table.static || (row.cells.some(cell=>String(theme(cell)).toLocaleLowerCase('id-ID').includes(q))&&filters.every(({select,key})=>!select.value||row.tags[key]===select.value)));
      count+=filtered.length;
      if (document.body.dataset.module === 'produktivitas') { for (const row of filtered) [1,2,6].forEach((column,index)=>{productivityTotals[index]+=Number(row.cells[column]);}); }
      const panel=node('div',undefined,'panel ops-list catalog-panel');
      if(table.title){const header=node('div',undefined,'catalog-panel-head');header.append(node('h3',table.title));for(const item of table.actions||[])header.append(control(item));panel.append(header);}
      if(!filtered.length){panel.append(node('p','Belum ada data yang sesuai.','ops-empty'));rows.append(panel);continue;}
      const scroll=node('div',undefined,'catalog-scroll');const grid=node('table',undefined,'ops-table catalog-table');const actions=table.rows.some(row=>row.actions.length);
      const caption=node('caption',table.title||$('catalog-list-title').textContent,'sr');const thead=node('thead');const header=node('tr');
      for (const name of [...table.columns,...(actions?['Tindakan']:[])]){const cell=node('th',name);cell.scope='col';header.append(cell);}thead.append(header);
      const tbody=node('tbody');
      for (const row of filtered){const tr=node('tr');row.cells.forEach((value,index)=>{const cell=node('td');if(index===0)cell.append(node('strong',theme(value)));else if(typeof value==='object')cell.append(node('span',value.label,`ops-state ${value.tone}`));else cell.textContent=value;tr.append(cell);});if(actions){const td=node('td');const wrap=node('div',undefined,'catalog-actions');for(const item of row.actions)wrap.append(control(item));td.append(wrap);tr.append(td);}tbody.append(tr);}
      grid.append(caption,thead,tbody);scroll.append(grid);panel.append(scroll);rows.append(panel);
      if(table.columns.length>=5||actions){scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',table.title||'Tabel data');}
    }
    if (document.body.dataset.module === 'produktivitas') summary.querySelectorAll('dd').forEach((item,index)=>{item.textContent=productivityTotals[index].toLocaleString('id-ID');});
    $('catalog-count').textContent=`${count} baris ditampilkan`;
  }
  search.addEventListener('input',render);for(const {select} of filters)select.addEventListener('change',render);
  reset.addEventListener('click',()=>{search.value='';for(const {select} of filters)select.value='';render();search.focus();}); render();
})();
