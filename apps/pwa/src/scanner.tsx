import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import jsQR from 'jsqr';

type CameraPermission = 'idle' | 'checking' | 'granted' | 'denied' | 'blocked';

function decode(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement) {
  const scale = Math.min(1, 960 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(frame.data, frame.width, frame.height)?.data;
}

function vibrate(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
}

export function Scanner({ onCode, busy }: { onCode: (code: string) => void; busy: boolean }) {
  const [camera, setCamera] = useState(false);
  const [permission, setPermission] = useState<CameraPermission>('idle');
  const [manualOpen, setManualOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState('Arahkan kamera ke kode QR kaleng');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const reader = useRef(onCode);
  const mounted = useRef(false);

  useEffect(() => { reader.current = onCode; }, [onCode]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!camera) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let frame = 0;
    let sampledAt = 0;
    const canvas = document.createElement('canvas');
    setPermission('checking');
    setScanStatus('Memeriksa izin kamera…');

    function stop() {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach(track => track.stop());
    }

    function scan(now: number) {
      if (cancelled) return;
      const player = video.current;
      if (player && player.readyState >= 2 && player.videoWidth > 0 && now - sampledAt > 120) {
        sampledAt = now;
        try {
          const value = decode(player, player.videoWidth, player.videoHeight, canvas);
          if (value) {
            stop();
            vibrate(70);
            setCamera(false);
            setScanStatus('QR code terdeteksi');
            reader.current(value);
            return;
          }
        } catch {
          stop();
          vibrate([0, 100, 50, 100]);
          setCamera(false);
          setPermission('denied');
          setError('Kamera terhenti. Buka kembali atau masukkan kode kaleng.');
          return;
        }
      }
      frame = window.requestAnimationFrame(scan);
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new DOMException('MediaDevices tidak tersedia', 'NotSupportedError');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false,
        });
        if (cancelled || !video.current) {
          stop();
          return;
        }
        setPermission('granted');
        setScanStatus('Memindai QR code…');
        video.current.srcObject = stream;
        await video.current.play();
        if (!cancelled) frame = window.requestAnimationFrame(scan);
      } catch (failure) {
        if (cancelled) return;
        stop();
        setCamera(false);
        const name = failure instanceof DOMException ? failure.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setPermission('denied');
          setError('Izin Kamera Diperlukan. Izinkan akses kamera untuk memindai QR code kaleng.');
        } else if (name === 'NotFoundError' || name === 'NotReadableError') {
          setPermission('denied');
          setError('Kamera tidak tersedia atau sedang dipakai aplikasi lain.');
        } else if (name === 'NotSupportedError') {
          setPermission('blocked');
          setError('Izin Kamera Diperlukan: browser ini tidak mendukung kamera untuk scan QR.');
        } else {
          setPermission('denied');
          setError('Kamera belum bisa dibuka. Periksa izin Safari atau masukkan kode kaleng.');
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stop();
        setCamera(false);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    void start();
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [camera]);

  function requestCamera() {
    setError('');
    setPermission('checking');
    setCamera(true);
  }

  async function fromPhoto(file: File) {
    setError('');
    setCamera(false);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!mounted.current) return;
      const value = decode(image, image.naturalWidth, image.naturalHeight, document.createElement('canvas'));
      if (!value) {
        vibrate([0, 100, 50, 100]);
        setError('QR tidak ditemukan pada gambar. Pilih foto yang lebih jelas.');
        return;
      }
      vibrate(70);
      reader.current(value);
    } catch {
      if (mounted.current) setError('Gambar tidak bisa dibaca.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function manual(event: FormEvent) {
    event.preventDefault();
    setError('');
    setCamera(false);
    setManualOpen(false);
    setScanStatus('Memproses kode…');
    reader.current(code.trim());
  }

  return (
    <div className="scanner">
      {camera ? (
        <div className="scan-overlay">
          <div className="scan-overlay-header">
            <button type="button" className="scan-overlay-close" aria-label="Tutup kamera"
              onClick={() => setCamera(false)}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <strong>Scan QR Code</strong>
            <span className="scan-overlay-spacer" aria-hidden="true" />
          </div>
          <div className="scanner-stage">
            <video ref={video} playsInline muted autoPlay aria-label="Pratinjau kamera QR" />
            <div className="camera-frame" aria-hidden="true">
              <span className="corner top-left" />
              <span className="corner top-right" />
              <span className="corner bottom-left" />
              <span className="corner bottom-right" />
            </div>
            <p className="scan-instruction">{busy ? 'Memproses QR code…' : scanStatus}</p>
            <p className="scan-helper">Posisikan seluruh kode QR kaleng di dalam bingkai</p>
            <div className="scan-overlay-actions">
              <button type="button" className="scan-pill manual" onClick={() => setManualOpen(true)}>Tempel Kode</button>
              <label className="scan-pill image">
                Pilih Gambar QR
                <input type="file" accept="image/*" className="sr-only" disabled={busy}
                  onChange={event => {
                    const image = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (image) void fromPhoto(image);
                  }} />
              </label>
            </div>
          </div>
        </div>
      ) : permission === 'denied' || permission === 'blocked' ? (
        <div className="scan-permission-view">
          <span className="scan-permission-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h3m10 0h3v3m0 4v3h-3M7 20H4v-3M3 3l18 18" />
              <path d="M9 5a14 14 0 0 1 9 3m-11 9a14 14 0 0 1-1-5 14 14 0 0 1 3-6" />
            </svg>
          </span>
          <h2>Izin Kamera Diperlukan</h2>
          <p className="muted">
            {permission === 'blocked'
              ? 'Izin kamera telah ditolak permanen. Buka pengaturan situs/browser untuk mengaktifkan.'
              : 'Izinkan akses kamera untuk memindai QR code kaleng.'}
          </p>
          <button type="button" className="primary" disabled={busy} onClick={requestCamera}>Izinkan Kamera</button>
        </div>
      ) : (
        <div className="scan-start">
          <p className="muted">Pindai QR code pada kaleng infaq untuk memulai penjemputan atau kunjungan.</p>
          <button type="button" className="primary" disabled={busy} onClick={requestCamera}>Buka Kamera</button>
          <div className="scan-start-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => setManualOpen(true)}>Tempel Kode</button>
            <label className="secondary scan-file-label">
              Pilih Gambar QR
              <input type="file" accept="image/*" className="sr-only" disabled={busy}
                onChange={event => {
                  const image = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (image) void fromPhoto(image);
                }} />
            </label>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="scan-modal-overlay" role="presentation" onClick={() => setManualOpen(false)}>
          <section className="panel scan-manual-modal" role="dialog" aria-modal="true"
            aria-labelledby="scan-manual-title" onClick={event => event.stopPropagation()}>
            <h2 id="scan-manual-title">Tempel Kode Kaleng</h2>
            <form className="form" onSubmit={manual}>
              <label htmlFor="code">Kode kaleng</label>
              <input id="code" value={code} onChange={event => setCode(event.target.value)} required
                maxLength={50} placeholder="Contoh: LAZ-PNG-25-00004-952" autoCapitalize="characters"
                autoCorrect="off" spellCheck={false} autoFocus />
              <div className="field-actions scan-modal-actions">
                <button type="button" className="secondary" onClick={() => setManualOpen(false)}>Batal</button>
                <button type="submit" className="primary" disabled={busy}>Proses</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
    </div>
  );
}
