import { useRef, useState } from 'react';
import type { FormEvent, PointerEvent } from 'react';
import { failureMessage } from './domain.ts';

const width = 576;
const height = 220;
const maxPngBytes = 50 * 1024;

export function SignatureForm({ onSubmit, onCancel }: {
  onSubmit: (png: string) => Promise<void>; onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const locked = useRef(false);
  const [marked, setMarked] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * width / rect.width,
      y: (event.clientY - rect.top) * height / rect.height,
    };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (locked.current || stroke.current || event.button !== 0) return;
    event.preventDefault();
    stroke.current = { pointer: event.pointerId, ...point(event) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const previous = stroke.current;
    if (previous?.pointer !== event.pointerId || locked.current) return;
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const next = point(event);
    context.strokeStyle = '#172e25';
    context.lineWidth = 3;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    stroke.current = { ...next, pointer: event.pointerId };
    setMarked(true);
  }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.pointer === event.pointerId) stroke.current = null;
  }

  function clear() {
    canvas.current?.getContext('2d')?.clearRect(0, 0, width, height);
    stroke.current = null;
    setMarked(false);
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canvas.current || !marked || !consent || locked.current || stroke.current) return;
    const [, png] = canvas.current.toDataURL('image/png').split(',');
    const bytes = png ? Math.floor(png.replace(/=+$/, '').length * 3 / 4) : 0;
    if (!png || bytes > maxPngBytes) {
      setError('Ukuran tanda tangan melebihi 50 KB. Bersihkan kanvas dan buat coretan lebih ringkas.');
      return;
    }
    setError('');
    locked.current = true;
    setBusy(true);
    try {
      await onSubmit(png);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="form signature-form" onSubmit={submit}>
      <h2>Tanda tangan</h2>
      <canvas className="signature-pad" ref={canvas} width={width} height={height}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onLostPointerCapture={end} aria-label="Area menggambar tanda tangan" />
      <button className="link compact" type="button" onClick={clear} disabled={busy || !marked}>Hapus coretan</button>
      <label className="consent-row">
        <input type="checkbox" required checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />
        Saya telah membaca isi Berita Acara dan menyetujui penandatanganan.
      </label>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy || !marked || !consent}>
        {busy ? 'Mengirim tanda tangan…' : 'Kirim tanda tangan'}
      </button>
      <button className="secondary" type="button" disabled={busy} onClick={onCancel}>Batal</button>
    </form>
  );
}
