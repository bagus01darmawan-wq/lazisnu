'use strict';

// Dialog bersama untuk pratinjau lokal. Formulir tidak mengirim atau menyimpan data.
window.openDemoDialog = (() => {
  const el = (tag, text = '') => { const node = document.createElement(tag); node.textContent = text; return node; };
  let nextId = 0;
  return ({ title, lead, facts = [], fields = [], action, onConfirm, validate, body, note, onClose, sheet = false }) => {
    const dialog = el('dialog'); dialog.className = sheet ? 'ops-dialog demo-sheet' : 'ops-dialog';
    const header = el('div'); header.className = 'document-head';
    const heading = el('h2', title); heading.id = `preview-dialog-heading-${++nextId}`;
    const close = el('button', 'Tutup'); close.type = 'button'; close.className = 'ops-button'; close.addEventListener('click', () => dialog.close());
    header.append(heading, close); dialog.setAttribute('aria-labelledby', heading.id); dialog.append(header);
    if (lead) { const leadNode = el('p', lead); leadNode.className = 'document-info'; dialog.append(leadNode); }
    if (facts.length) { const dl = el('dl'); dl.className = 'document-lines'; for (const [key, value] of facts) { const line = el('div'); line.append(el('dt', key), el('dd', value)); dl.append(line); } dialog.append(dl); }
    if (body) dialog.append(body);
    const form = el('form'); form.className = 'demo-form';
    const values = new Map();
    for (const [caption, choices, initial] of fields) {
      const label = el('label', caption); let control;
      if (choices && Array.isArray(choices.multiple)) {
        const fieldset = el('fieldset'); fieldset.className = 'demo-select-many'; fieldset.append(el('legend', caption));
        for (const value of choices.multiple) { const option = el('label'); const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.value=value; option.append(checkbox, el('span', value)); fieldset.append(option); }
        form.append(fieldset); values.set(caption,fieldset); continue;
      }
      if (Array.isArray(choices)) { control = el('select'); for (const choice of choices) control.append(new Option(choice, choice)); }
      else if (choices === 'textarea') { control = el('textarea'); control.rows = 3; }
      else { control = el('input'); control.type = choices || 'text'; control.autocomplete = 'off'; }
      if (initial && choices !== 'file') control.value = initial;
      label.append(control); form.append(label); values.set(caption,control);
    }
    if (action) { const button = el('button', action); button.type = 'submit'; button.className = 'ops-button primary'; form.append(button); }
    const tip = el('p', note || 'Pratinjau lokal. Jangan gunakan data operasional.'); tip.className = 'document-note'; dialog.append(tip);
    if (form.children.length) dialog.append(form);
    const origin = document.activeElement;
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      form.querySelectorAll('.form-error').forEach((error)=>error.remove());
      for(const control of values.values()){control.removeAttribute('aria-invalid');control.removeAttribute('aria-describedby');}
      const data=Object.fromEntries([...values].map(([name,control])=>[name,control.tagName==='FIELDSET'?[...control.querySelectorAll(':checked')].map(input=>input.value):control.value?.trim()||'']));
      const errors=validate?.(data);
      if(errors&&Object.keys(errors).length){let first;for(const [name,message] of Object.entries(errors)){
        const error=el('p',message);error.className='form-error';error.setAttribute('role','alert');
        const control=values.get(name);
        if(control){error.id=`${heading.id}-error-${[...values.keys()].indexOf(name)}`;control.setAttribute('aria-invalid','true');control.setAttribute('aria-describedby',error.id);(control.closest('label')||control).after(error);first ||= control.matches('input,select,textarea')?control:control.querySelector('input');}
        else form.prepend(error);
      }first?.focus();return;}
      dialog.close(); if (onConfirm) onConfirm(data);
    });
    dialog.addEventListener('close', () => { dialog.remove(); if (origin?.isConnected && !document.querySelector('dialog[open]')) origin.focus?.(); if (onClose) onClose(); }, { once: true });
    document.body.append(dialog); dialog.showModal();
    return dialog;
  };
})();
