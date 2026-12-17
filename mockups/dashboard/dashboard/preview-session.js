'use strict';

// Browser-only scenario state. This is not authentication or an authorization boundary.
(() => {
  const key = 'lazisnu-mockup:session-v1';
  const root = new URL('.', document.currentScript.src);
  const login = new URL('../login/', root);
  const roles = {
    jelajah: 'Jelajah desain', kecamatan: 'Admin kecamatan', ranting: 'Admin ranting',
    pengumpulan: 'Staf pengumpulan', keuangan: 'Staf keuangan', petugas: 'Petugas',
  };
  const scopes = { melati: 'Ranting Melati', kenanga: 'Ranting Kenanga', anggrek: 'Ranting Anggrek', mwc: 'Program MWC' };
  const admin = ['overview','produktivitas','cans','assignments','persetujuan','reports','resubmit','users','wa-monitor','setoran'];
  const permissions = { jelajah:null, kecamatan:[...admin,'audit-log','master','rekap-mwc'], ranting:admin, pengumpulan:['persetujuan'], keuangan:['persetujuan'], petugas:[] };
  const states = ['', 'loading', 'empty', 'error', 'expired', 'denied'];
  const allowed = (obj, value) => Object.hasOwn(obj, value);
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(key) || '{}') || {}; } catch { /* Optional tab storage. */ }
  const params = new URLSearchParams(location.search);
  const route = location.pathname.startsWith(root.pathname) ? location.pathname.slice(root.pathname.length).split('/')[0] || 'overview' : null;
  let role = params.get('peran') || saved.role;
  if (!allowed(roles, role)) role = 'jelajah';
  let scope = params.get('cakupan') || saved.scope;
  if (!allowed(scopes, scope) || (role === 'ranting' && scope === 'mwc')) scope = 'melati';
  const requested = states.includes(params.get('state')) ? params.get('state') : '';
  const permits = (id) => !permissions[role] || permissions[role].includes(id);
  const isStaff = () => role === 'pengumpulan' || role === 'keuangan';
  const scoped = () => role === 'ranting' || isStaff();
  const acceptsBranch = (value) => !scoped() || String(value).toLocaleLowerCase('id-ID').replace(/^ranting /,'') === scope || (scope === 'mwc' && value === scopes.mwc);
  const detailScope = ['cans','assignments'].includes(route) ? ({melati:'melati',kenanga:'kenanga',anggrek:'kenanga'})[params.get('wilayah')] : route === 'users' ? ({a:'melati',b:'kenanga',c:'melati'})[params.get('petugas')] : null;
  const state = route ? (requested === 'expired' || saved.expired ? 'expired' : !permits(route) || (detailScope && !acceptsBranch(detailScope)) ? 'denied' : requested) : '';
  const defaults = () => new URL(isStaff() ? 'persetujuan/' : '', root);
  function save(expired = Boolean(saved.expired)) {
    saved = {role, scope, expired};
    try { sessionStorage.setItem(key, JSON.stringify(saved)); } catch { /* Use explicit URL to share scenarios. */ }
  }
  function selection(nextRole, nextScope) {
    if (allowed(roles, nextRole)) role = nextRole;
    if (allowed(scopes, nextScope)) scope = nextScope;
    if (role === 'ranting' && scope === 'mwc') scope = 'melati';
  }
  if (params.has('peran') || params.has('cakupan') || requested === 'expired') save(requested === 'expired' || Boolean(saved.expired));
  if (state) document.documentElement.dataset.previewState = state;
  window.previewSession = {
    root, login, roles, scopes, permits, acceptsBranch, scoped, isStaff,
    get role() { return role; }, get scope() { return scope; }, get state() { return state; },
    defaults,
    districtControls: () => role === 'kecamatan' || role === 'jelajah',
    openScenario({peran, cakupan, kondisi}) {
      selection(peran, cakupan);
      save(kondisi === 'expired');
      const url = new URL(location.href);
      url.searchParams.set('peran',role);
      if(scoped())url.searchParams.set('cakupan',scope);else url.searchParams.delete('cakupan');
      if (kondisi) url.searchParams.set('state', kondisi); else url.searchParams.delete('state');
      location.assign(url);
    },
    signIn(peran, cakupan) {
      selection(peran, cakupan); save(false);
      const url = defaults(); url.searchParams.set('peran',role); if (scoped()) url.searchParams.set('cakupan',scope);
      location.assign(url);
    },
    signOut() { save(true); location.assign(login); },
  };
})();
