import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ThemeProvider, useTheme, normalizeTheme } from '@/components/ThemeProvider';
import ThemeSwitcher from '@/components/ThemeSwitcher';

function Harness() {
  const { theme } = useTheme();
  return (
    <>
      <ThemeSwitcher />
      <span data-testid="current">{theme}</span>
    </>
  );
}

describe('ThemeSwitcher — mode terang/gelap (D-34 K-01)', () => {
  afterEach(cleanup);

  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    // jsdom di CI kadang tak punya localStorage (tanpa --localstorage-file) → stub mini.
    if (!window.localStorage) {
      const store: Record<string, string> = {};
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => (k in store ? store[k] : null),
          setItem: (k: string, v: string) => { store[k] = String(v); },
          clear: () => { for (const k of Object.keys(store)) delete store[k]; },
        },
      });
    }
    window.localStorage.clear();
    // Pastikan default terang stabil saat jsdom tidak menyediakan matchMedia.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    });
  });

  it('default theme is light when no saved preference and system is light', () => {
    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>
    );
    expect(screen.getByTestId('current').textContent).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('clicking toggles dark, sets data-theme, and persists to localStorage', () => {
    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /gunakan mode gelap/i }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('lazisnu-theme')).toBe('dark');
    expect(screen.getByTestId('current').textContent).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: /gunakan mode terang/i }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('lazisnu-theme')).toBe('light');
  });

  it('nilai tema lama dinormalisasi aman ke light/dark', () => {
    expect(normalizeTheme('light')).toBe('light');
    expect(normalizeTheme('dark')).toBe('dark');
    expect(normalizeTheme('neon-fajar')).toBeNull();
    expect(normalizeTheme('sawah-fajar')).toBeNull();

    window.localStorage.setItem('lazisnu-theme', 'neon-fajar');
    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>
    );
    expect(screen.getByTestId('current').textContent).toBe('light');
    expect(window.localStorage.getItem('lazisnu-theme')).toBe('light');
  });
});
