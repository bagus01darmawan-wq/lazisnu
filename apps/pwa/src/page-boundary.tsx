import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

/**
 * Jaring pengaman isi halaman: kesalahan render menampilkan panel "Halaman ini
 * gagal dimuat" + tombol muat ulang, bukan layar kosong. Navigasi tetap terlihat
 * karena berada di luar area yang dijaga; pemasang memberi `key` per halaman agar
 * pindah halaman memulihkan. Padanan mobile: apps/mobile/src/components/ScreenBoundary.tsx.
 */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Halaman gagal dirender:', error, info.componentStack);
  }

  render() {
    return (
      <main className="app-content">
        {this.state.failed ? (
          <section className="panel" role="alert" aria-labelledby="page-error-title">
            <h2 id="page-error-title">Halaman ini gagal dimuat</h2>
            <p className="muted">Data yang diterima mungkin tidak sesuai. Muat ulang halaman ini.</p>
            <button type="button" className="secondary" onClick={() => window.location.reload()}>Muat ulang</button>
          </section>
        ) : this.props.children}
      </main>
    );
  }
}
