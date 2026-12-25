import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Colors, Spacing, Typography} from '../theme';
import {AppButton, AppCard} from './ui';

type Props = {
  children: React.ReactNode;
};

type State = {
  failed: boolean;
};

/**
 * Jaring pengaman layar: kesalahan render di dalam sebuah layar tidak lagi
 * membuat aplikasi putih/crash. Isi layar diganti panel "Halaman ini gagal
 * dimuat" + tombol coba lagi; navigasi (tab bar/header) tetap terlihat karena
 * berada di luar area yang dijaga. Padanan PWA: apps/pwa/src/page-boundary.tsx.
 */
export class ScreenBoundary extends React.Component<Props, State> {
  override state: State = {failed: false};

  static getDerivedStateFromError(): Partial<State> {
    return {failed: true};
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Bukan crash native: catat agar jejaknya tetap terbaca di log.
    console.error('[ScreenBoundary] Layar gagal dirender:', error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <AppCard>
          <Text style={styles.title}>Halaman ini gagal dimuat</Text>
          <Text style={styles.body}>Data yang diterima mungkin tidak sesuai.</Text>
          <AppButton
            label="Coba lagi"
            variant="outline"
            onPress={() => this.setState({failed: false})}
          />
        </AppCard>
      </View>
    );
  }
}

/** Bungkus komponen layar agar kesalahan render di dalamnya ditangkap ScreenBoundary. */
export const withScreenBoundary = <T extends object>(Screen: React.ComponentType<T>) => {
  const Guarded = (props: T) => (
    <ScreenBoundary>
      <Screen {...props} />
    </ScreenBoundary>
  );
  Guarded.displayName = `withScreenBoundary(${Screen.displayName || Screen.name || 'Screen'})`;
  return Guarded;
};

const styles = StyleSheet.create({
  container: {flex: 1, padding: Spacing.lg, backgroundColor: Colors.surface.page},
  title: {...Typography.heading3, marginBottom: Spacing.xs},
  body: {...Typography.body, color: Colors.text.secondary, marginBottom: Spacing.md},
});
