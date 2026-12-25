import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {ScreenBoundary, withScreenBoundary} from '../ScreenBoundary';

const TouchableOpacity = require('react-native').TouchableOpacity;

let consoleError: jest.SpyInstance;
let mountedTree: renderer.ReactTestRenderer | undefined;

beforeEach(() => {
  // React mencatat kesalahan yang sudah ditangkap lewat console.error.
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  if (mountedTree) {
    act(() => mountedTree?.unmount());
    mountedTree = undefined;
  }
  consoleError.mockRestore();
});

function renderBoundary(children: React.ReactNode) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<ScreenBoundary>{children}</ScreenBoundary>);
  });
  mountedTree = tree!;
  return tree!;
}

function allText(tree: renderer.ReactTestRenderer) {
  return tree.root
    .findAllByType(Text)
    .map(node => String(node.props.children))
    .join(' ');
}

function pressCobaLagi(tree: renderer.ReactTestRenderer) {
  const button = tree.root
    .findAllByType(TouchableOpacity)
    .find(node => node.findAllByType(Text).some(t => t.props.children === 'Coba lagi'));
  act(() => button?.props.onPress());
}

describe('ScreenBoundary — jaring pengaman layar', () => {
  it('menampilkan panel gagal alih-alih crash saat layar melempar kesalahan', () => {
    const Bomb = () => {
      throw new Error('data tidak sesuai');
    };
    const tree = renderBoundary(<Bomb />);

    expect(allText(tree)).toContain('Halaman ini gagal dimuat');
    expect(allText(tree)).toContain('Data yang diterima mungkin tidak sesuai.');
  });

  it('"Coba lagi" merender ulang isi layar setelah penyebabnya hilang', () => {
    let shouldFail = true;
    const Flaky = () => {
      if (shouldFail) {
        throw new Error('gagal pertama');
      }
      return <Text>Isi layar</Text>;
    };
    const tree = renderBoundary(<Flaky />);
    expect(allText(tree)).toContain('Halaman ini gagal dimuat');

    shouldFail = false;
    pressCobaLagi(tree);

    expect(allText(tree)).toContain('Isi layar');
    expect(allText(tree)).not.toContain('Halaman ini gagal dimuat');
  });

  it('bila penyebabnya masih ada, panel tetap tampil dan aplikasi tidak crash', () => {
    const Bomb = () => {
      throw new Error('masih gagal');
    };
    const tree = renderBoundary(<Bomb />);

    pressCobaLagi(tree);

    expect(allText(tree)).toContain('Halaman ini gagal dimuat');
  });

  it('withScreenBoundary meneruskan props ke layar dan menamai pembungkusnya', () => {
    const Screen = (props: {title: string}) => <Text>{`Layar ${props.title}`}</Text>;
    const Guarded = withScreenBoundary(Screen);
    expect(Guarded.displayName).toBe('withScreenBoundary(Screen)');

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<Guarded title="Setoran" />);
    });
    mountedTree = tree!;

    expect(allText(tree!)).toBe('Layar Setoran');
  });
});
