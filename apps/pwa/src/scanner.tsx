import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import jsQR from 'jsqr';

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

export function Scanner({ onCode, busy }: { onCode: (code: string) => void; busy: boolean }) {
  const [camera, setCamera] = useState(false);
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
            setCamera(false);
            reader.current(value);
            return;
          }
        } catch {
          stop();
          setCamera(false);
          setError('Kamera terhenti. Buka kembali atau masukkan kode kaleng.');
          return;
        }
      }
      frame = window.requestAnimationFrame(scan);
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false,
        });
        if (cancelled || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (!cancelled) frame = window.requestAnimationFrame(scan);
      } catch {
        if (!cancelled) {
          stop();
          setCamera(false);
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
        setError('QR tidak ditemukan pada gambar. Pilih foto yang lebih jelas.');
        return;
      }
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
    onCode(code.trim());
  }

  return (
    <div className="scanner">
      {camera ? (
        <div className="camera">
          <video ref={video} playsInline muted autoPlay aria-label="Pratinjau kamera QR" />
          <span className="camera-frame" aria-hidden="true" />
          <button className="secondary" type="button" onClick={() => setCamera(false)}>Tutup kamera</button>
        </div>
      ) : (
        <button className="primary" type="button" disabled={busy} onClick={() => { setError(''); setCamera(true); }}>
          Buka kamera
        </button>
      )}
      <label className="file-input">
        Baca QR dari foto
        <input type="file" accept="image/*" disabled={busy} onChange={event => {
          const image = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (image) void fromPhoto(image);
        }} />
      </label>
      <form className="form" onSubmit={manual}>
        <label htmlFor="code">Kode kaleng</label>
        <div className="inline-form">
          <input id="code" value={code} onChange={event => setCode(event.target.value)} required
            maxLength={50} placeholder="LAZ-…" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
          <button className="secondary" type="submit" disabled={busy}>Cari</button>
        </div>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </div>
  );
}
