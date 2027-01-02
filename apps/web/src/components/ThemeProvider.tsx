'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

export type ThemeKey = 'light' | 'dark';

export const STORAGE_KEY = 'lazisnu-theme';

export function normalizeTheme(value: string | null | undefined): ThemeKey | null {
  if (value === 'light' || value === 'dark') return value;
  return null;
}

function systemTheme(): ThemeKey {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch { /* matchMedia tidak tersedia */ }
  return 'light';
}

function resolveInitialTheme(): ThemeKey {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    const normalizedAttr = normalizeTheme(attr);
    if (normalizedAttr) return normalizedAttr;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const normalized = normalizeTheme(saved);
    if (normalized) return normalized;
    // Nilai tema lama (15 tema) atau nilai tak dikenal: fallback aman ke preferensi sistem.
    if (saved) return systemTheme();
  } catch { /* storage blocked */ }
  return systemTheme();
}

interface ThemeContextValue {
  theme: ThemeKey;
  setTheme: (key: ThemeKey) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeKey>(resolveInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem(STORAGE_KEY, theme); } catch { /* storage blocked */ }
  }, [theme]);

  const setTheme = useCallback((key: ThemeKey) => {
    setThemeState(key);
    document.documentElement.dataset.theme = key;
    try { window.localStorage.setItem(STORAGE_KEY, key); } catch { /* storage blocked */ }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next: ThemeKey = current === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* storage blocked */ }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
