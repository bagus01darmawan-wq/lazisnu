const views = document.querySelectorAll('.view');
const navButtons = document.querySelectorAll('.bottom button');
function showPage(page) {
  const target = document.getElementById(page);
  if (!target) return;
  views.forEach(view => view.classList.toggle('active', view === target));
  navButtons.forEach(button => {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
document.querySelectorAll('[data-detail]').forEach(button => button.addEventListener('click', () => {
  document.getElementById('detail-title').textContent = button.dataset.detail;
  showPage('detail');
}));
let filter = 'aktif';
const search = document.getElementById('search');
function filterTasks() {
  let count = 0;
  document.querySelectorAll('.task').forEach(task => {
    const matches = task.dataset.kind === filter && task.textContent.toLowerCase().includes(search.value.toLowerCase().trim());
    task.hidden = !matches;
    if (matches) count++;
  });
  document.getElementById('task-count').textContent = count + ' ditampilkan';
}
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  filter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(item => item.classList.toggle('selected', item === button));
  filterTasks();
}));
search.addEventListener('input', filterTasks);
document.getElementById('scan').addEventListener('click', () => { document.getElementById('scan-message').textContent = 'Kamera tidak diaktifkan pada mockup ini. Gunakan kode manual.'; });
document.getElementById('code-form').addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('detail-title').textContent = document.getElementById('code').value;
  showPage('detail');
});
document.getElementById('deposit').addEventListener('click', () => { document.getElementById('deposit-message').textContent = 'Rincian setoran belum tersedia dalam mockup ini.'; });
