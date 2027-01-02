'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PeriodPickerProps {
  months: number[];
  year: number;
  onChange: (months: number[], year: number) => void;
  className?: string;
  /** Tahun tambahan (mis. periode belum tuntas dari konteks aksi). */
  extraYears?: number[];
  /**
   * Overview: bulan/tahun masa depan tidak boleh dipilih. Backend menolak
   * periode masa depan; filter disamakan agar UI tidak menawarkan pilihan
   * yang pasti gagal.
   */
  disableFuture?: boolean;
  /** Varian tampilan; legacy dipertahankan untuk halaman yang belum dimigrasikan. */
  tone?: 'legacy' | 'mockup';
}

const monthNames = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export function PeriodPicker({ months, year, onChange, className, extraYears, disableFuture = false, tone = 'legacy' }: PeriodPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const mockup = tone === 'mockup';

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  // Sertakan tahun terpilih + tahun periode belum tuntas agar periode lama
  // (mis. tunggakan tahun lalu) tetap bisa dipilih.
  const years = Array.from(
    new Set([currentYear - 1, currentYear, currentYear + 1, year, ...(extraYears ?? [])]),
  )
    .filter((candidate) => !disableFuture || candidate <= currentYear)
    .sort((a, b) => a - b);

  const isFutureMonth = (month: number): boolean =>
    disableFuture && (year > currentYear || (year === currentYear && month > currentMonth));

  const allMonthsSelected = months.length === 12;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  // Save focus when opening, restore to trigger on close (a11y plan-04).
  useEffect(() => {
    if (isOpen) {
      previouslyFocused.current = document.activeElement as HTMLElement;
    } else if (previouslyFocused.current) {
      previouslyFocused.current.focus();
      previouslyFocused.current = null;
    }
  }, [isOpen]);

  const toggleMonth = (m: number) => {
    if (isFutureMonth(m)) return;
    if (months.includes(m)) {
      onChange(months.filter(x => x !== m), year);
    } else {
      onChange([...months, m].sort((a, b) => a - b), year);
    }
  };

  const toggleYear = (y: number) => {
    const fullSelection = disableFuture && y === currentYear
      ? Array.from({ length: currentMonth }, (_, i) => i + 1)
      : Array.from({ length: 12 }, (_, i) => i + 1);
    const alreadyAll = months.length === fullSelection.length
      && fullSelection.every((m) => months.includes(m));
    if (y === year && alreadyAll) {
      onChange([], y);
    } else {
      onChange(fullSelection, y);
    }
  };

  const selectSingleMonth = (m: number, y: number) => {
    if (disableFuture && (y > currentYear || (y === currentYear && m > currentMonth))) return;
    onChange([m], y);
  };

  const displayLabel = months.length === 0
    ? `${monthNames[new Date().getMonth()]} ${year}`
    : months.length === 1
      ? `${monthNames[months[0] - 1]} ${year}`
      : months.length === 12
        ? `Jan-Des ${year}`
        : `${months.length} Bulan ${year}`;

  return (
    <div className={cn(mockup ? 'mk-period-picker' : 'relative h-[36px]', className)} ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className={cn(
          mockup
            ? 'mk-period-trigger'
            : 'flex items-center gap-2 px-4 h-full bg-[#F4F1EA]/10 border border-[#F4F1EA]/20 backdrop-blur-md rounded-2xl text-[11px] font-bold text-[#F4F1EA] hover:bg-[#F4F1EA]/20 transition-all',
          !mockup && isOpen && 'bg-[#F4F1EA]/20 ring-1 ring-[#EAD19B]/30',
        )}
      >
        <Calendar size={mockup ? 15 : 14} className={mockup ? 'text-[var(--mk-green)]' : 'text-[#EAD19B]'} aria-hidden="true" />
        <span className={mockup ? '' : 'uppercase tracking-wider'}>
          {displayLabel}
        </span>
        <ChevronDown size={mockup ? 15 : 14} className={cn('ml-1 transition-transform duration-300', isOpen && 'rotate-180')} aria-hidden="true" />
      </button>

      {isOpen && (
        <div className={cn(
          mockup
            ? 'mk-period-menu'
            : 'absolute top-full mt-3 left-0 bg-[#1C2421] border border-white/10 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0.3)] z-50 p-3 min-w-[280px] max-w-[calc(100vw-2rem)]',
        )}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <p className={mockup ? 'mk-period-menu-label' : 'text-[9px] font-black text-[#F4F1EA]/30 uppercase tracking-[0.2em] mb-2 px-2'}>Bulan</p>
              <div className={cn('max-h-[200px] overflow-y-auto space-y-1 pr-1', !mockup && 'custom-scrollbar')}>
                {monthNames.map((m, i) => {
                  const monthNum = i + 1;
                  const checked = months.includes(monthNum);
                  const disabled = isFutureMonth(monthNum);
                  return (
                    <div key={m} className="flex items-center gap-2">
                      <button
                        onClick={() => toggleMonth(monthNum)}
                        disabled={disabled}
                        aria-disabled={disabled}
                        aria-label={`Pilih ${m}`}
                        aria-pressed={checked}
                        className={cn(
                          mockup
                            ? 'mk-period-check'
                            : cn(
                              'w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-all',
                              checked
                                ? 'bg-[#DE6F4A] border-[#DE6F4A]'
                                : 'border-[#F4F1EA]/30 hover:border-[#F4F1EA]/60',
                              disabled && 'cursor-not-allowed opacity-30',
                            ),
                        )}
                      >
                        {checked && <Check size={mockup ? 12 : 10} className={mockup ? '' : 'text-white'} strokeWidth={4} />}
                      </button>
                      <button
                        onClick={() => selectSingleMonth(monthNum, year)}
                        disabled={disabled}
                        aria-disabled={disabled}
                        aria-pressed={months.length === 1 && checked}
                        className={cn(
                          mockup
                            ? 'mk-period-item'
                            : cn(
                              'flex-1 text-left px-2 py-1.5 rounded-lg text-[10px] font-bold transition-all uppercase tracking-tight',
                              months.length === 1 && checked
                                ? 'bg-[#DE6F4A] text-white shadow-lg shadow-[#DE6F4A]/20'
                                : 'text-[#DE6F4A] hover:bg-[#DE6F4A]/10',
                              disabled && 'cursor-not-allowed opacity-30 hover:bg-transparent',
                            ),
                        )}
                      >
                        {m}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={cn('space-y-1', mockup ? 'border-l border-[var(--mk-line)] pl-3' : 'border-l border-white/5 pl-3')}>
              <p className={mockup ? 'mk-period-menu-label' : 'text-[9px] font-black text-[#F4F1EA]/30 uppercase tracking-[0.2em] mb-2 px-2'}>Tahun</p>
              <div className="space-y-2">
                {years.map((y) => {
                  const isActive = y === year;
                  const yearChecked = isActive && allMonthsSelected;
                  return (
                    <div key={y} className="flex items-center gap-2">
                      <button
                        onClick={() => toggleYear(y)}
                        aria-pressed={yearChecked}
                        aria-label={`Pilih semua bulan ${y}`}
                        className={cn(
                          mockup
                            ? 'mk-period-check'
                            : cn(
                              'w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-all',
                              yearChecked
                                ? 'bg-[#EAD19B] border-[#EAD19B]'
                                : 'border-[#F4F1EA]/30 hover:border-[#F4F1EA]/60'
                            ),
                        )}
                      >
                        {yearChecked && <Check size={mockup ? 12 : 10} className={mockup ? '' : 'text-[#2C473E]'} strokeWidth={4} />}
                      </button>
                      <button
                        onClick={() => {
                          if (y !== year) {
                            onChange([], y);
                          } else {
                            toggleYear(y);
                          }
                        }}
                        aria-pressed={isActive}
                        className={cn(
                          mockup
                            ? 'mk-period-item'
                            : cn(
                              'flex-1 text-left px-2 py-1.5 rounded-lg text-[10px] font-bold transition-all tracking-tight',
                              isActive
                                ? 'bg-[#EAD19B] text-[#2C473E] shadow-lg shadow-[#EAD19B]/20'
                                : 'text-[#EAD19B] hover:bg-[#EAD19B]/10'
                            ),
                        )}
                      >
                        {y}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
