import { authenticated } from './api.ts';
import type { CollectionStats, DashboardSnapshot } from './domain.ts';

type MonthStats = CollectionStats & {
  task_total: number;
  task_completed: number;
  task_closed?: number;
  task_uncollected?: number;
  task_active?: number;
};

interface DashboardResponse {
  display_period: { year: number; month: number };
  today_stats: CollectionStats;
  week_stats: CollectionStats;
  month_stats?: MonthStats;
  visit_tasks?: { total: number; completed: number };
}

export interface DateRange {
  start: string;
  end: string;
}

export interface RangeStats {
  collected_in_range: number;
  empty_in_range: number;
  nominal_in_range: number;
  task_uncollected_in_range: number;
  task_closed_in_range: number;
  task_active_in_periods: number;
  months_covered: string[];
}

function collectionStats({ collected, total_nominal }: CollectionStats): CollectionStats {
  return { collected, total_nominal };
}

export const dashboardApi = {
  async summary(account: string): Promise<DashboardSnapshot> {
    const fetchedAt = Date.now();
    const data = await authenticated<DashboardResponse>('dashboard', account);
    const { year, month } = data.display_period;
    const period = year + '-' + String(month).padStart(2, '0');
    const stats = data.month_stats;
    const closed = stats ? stats.task_closed ?? stats.task_completed + (stats.task_uncollected ?? 0) : 0;
    return {
      account, period, fetchedAt,
      today: collectionStats(data.today_stats),
      week: collectionStats(data.week_stats),
      month: stats && {
        ...collectionStats(stats),
        task_total: stats.task_total,
        task_closed: closed,
        task_active: stats.task_active ?? Math.max(0, stats.task_total - closed),
      },
      visits: data.visit_tasks,
    };
  },

  async range(account: string, { start, end }: DateRange): Promise<RangeStats> {
    const query = new URLSearchParams({ start, end });
    const stats = await authenticated<RangeStats>('tasks/stats-range?' + query, account);
    if (!stats || !Array.isArray(stats.months_covered) || ![
      stats.nominal_in_range, stats.collected_in_range, stats.empty_in_range, stats.task_uncollected_in_range,
      stats.task_closed_in_range, stats.task_active_in_periods,
    ].every(Number.isFinite)) {
      throw new Error('Statistik berdasarkan tanggal belum tersedia dari server.');
    }
    return stats;
  },
};
