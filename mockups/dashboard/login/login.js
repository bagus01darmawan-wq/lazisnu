'use strict';

const $ = (id) => document.getElementById(id);
const identifier = $('identifier');
const password = $('password');
const preview = window.previewSession;
const loginRole = $('login-role');
const loginScope = $('login-scope');
for (const [key,label] of Object.entries(preview.roles)) loginRole.append(new Option(label,key));
for (const [key,label] of Object.entries(preview.scopes)) loginScope.append(new Option(label,key));
loginRole.value=preview.role; loginScope.value=preview.scope;
function roleScope(){ $('login-scope-label').hidden=!['ranting','pengumpulan','keuangan'].includes(loginRole.value);loginScope.querySelector('[value="mwc"]').disabled=loginRole.value==='ranting';if(loginRole.value==='ranting'&&loginScope.value==='mwc')loginScope.value='melati'; }
loginRole.addEventListener('change',roleScope);roleScope();
const demo = Object.freeze({ identifier: 'admin@lazisnu.example', password: 'lazisnu-demo' });

function fieldError(field, message = '') {
  const error = $(`${field.id}-error`);
  error.textContent = message;
  error.hidden = !message;
  if (message) field.setAttribute('aria-invalid', 'true');
  else field.removeAttribute('aria-invalid');
}
function formError(message = '') {
  $('form-error').textContent = message;
  $('form-error').hidden = !message;
}
for (const field of [identifier, password]) {
  field.addEventListener('input', () => { fieldError(field); formError(); });
}
$('reveal').addEventListener('click', (event) => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  event.currentTarget.textContent = visible ? 'Sembunyikan' : 'Lihat';
  event.currentTarget.setAttribute('aria-pressed', String(visible));
});
$('use-demo').addEventListener('click', () => {
  identifier.value = demo.identifier;
  password.value = demo.password;
  fieldError(identifier);
  fieldError(password);
  formError();
  $('login-status').textContent = 'Akun demo sudah diisi. Pilih Masuk ke dashboard.';
  $('login-form').querySelector('[type="submit"]').focus();
});
$('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  formError();
  const missingIdentifier = !identifier.value.trim();
  const missingPassword = !password.value;
  fieldError(identifier, missingIdentifier ? 'Isi email atau nomor HP.' : '');
  fieldError(password, missingPassword ? 'Isi kata sandi.' : '');
  if (missingIdentifier || missingPassword) {
    (missingIdentifier ? identifier : password).focus();
    return;
  }
  if (identifier.value.trim() !== demo.identifier || password.value !== demo.password) {
    password.value = '';
    formError('Pratinjau ini hanya menerima akun demo. Pilih Isi akun demo untuk melanjutkan.');
    return;
  }
  identifier.value = '';
  password.value = '';
  preview.signIn(loginRole.value, loginScope.value);
});
