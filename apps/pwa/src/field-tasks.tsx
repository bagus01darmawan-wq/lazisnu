import type { Task } from './domain.ts';

export function TaskContext({ task }: { task: Task }) {
  return (
    <div className="task-context">
      <strong>{task.owner_name}</strong>
      <span>{[task.dukuh_name, task.period].filter(Boolean).join(' · ')}</span>
      <span className="code">{task.qr_code}</span>
    </div>
  );
}

export function TaskDetail({ task, onBack, onCollect }: {
  task: Task; onBack: () => void; onCollect: () => void;
}) {
  return <section className="panel" aria-labelledby="field-task-title">
    <button className="link back" type="button" onClick={onBack}>‹ Kembali</button>
    <h1 id="field-task-title">Detail penjemputan</h1>
    <TaskContext task={task} />
    <button className="primary" type="button" onClick={onCollect}>Catat penjemputan</button>
    <p className="muted">Untuk menandai Tidak Dijemput atau mencatat kunjungan, gunakan aplikasi mobile.</p>
  </section>;
}
