import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GlassSelect } from '../GlassSelect';

const options = [
  { value: 'a', label: 'Ranting A' },
  { value: 'b', label: 'Ranting B' },
];

afterEach(cleanup);

describe('GlassSelect', () => {
  it('mengunci pemilihan saat disabled', () => {
    const onChange = vi.fn();
    render(<GlassSelect options={options} value="a" onChange={onChange} disabled />);
    const trigger = screen.getByRole('button', { name: 'Ranting A' }) as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    fireEvent.click(trigger);
    expect(screen.queryByText('Ranting B')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('tetap dapat memilih saat tidak dikunci', () => {
    const onChange = vi.fn();
    render(<GlassSelect options={options} value="a" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ranting A' }));
    fireEvent.click(screen.getByText('Ranting B'));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
