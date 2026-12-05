import type { WorkspaceMaterialItem } from '@/app/(protected)/kurikulum/actions';
import {
  KURIKULUM_MONTHS,
  formatFullMonthYearLabel,
} from '@/lib/kurikulum-month-helpers';

export type MaterialPickerCategoryFilter = 'ALL' | 'UMUM' | 'BULANAN';

export interface MaterialPickerFilterState {
  genCode: string | 'ALL';
  category: MaterialPickerCategoryFilter;
  month: number | 'ALL';
  year: number;
}

export function createDefaultMaterialPickerFilter(
  currentWibYear: number
): MaterialPickerFilterState {
  return {
    genCode: 'ALL',
    category: 'ALL',
    month: 'ALL',
    year: currentWibYear,
  };
}

export function countActivePickerFilters(
  filter: MaterialPickerFilterState,
  currentWibYear: number
): number {
  let count = 0;
  if (filter.genCode !== 'ALL') count++;
  if (filter.category !== 'ALL') {
    count++;
    if (filter.category === 'BULANAN' && filter.month !== 'ALL') {
      count++;
    } else if (filter.category === 'BULANAN' && filter.year !== currentWibYear) {
      count++;
    }
  }
  return count;
}

export function isPickerFilterDefault(
  filter: MaterialPickerFilterState,
  currentWibYear: number
): boolean {
  return (
    filter.genCode === 'ALL' &&
    filter.category === 'ALL' &&
    filter.month === 'ALL' &&
    filter.year === currentWibYear
  );
}

/**
 * Menyaring daftar materi berdasarkan pencarian teks, jenjang generasi,
 * serta kategori (Umum = belum terhubung ke target bulanan, atau Target Bulanan + bulan/tahun).
 */
export function filterPickerMaterials<
  T extends Pick<
    WorkspaceMaterialItem,
    'id' | 'title' | 'description' | 'targetGeneration' | 'scheduledPeriods'
  >,
>(
  materials: readonly T[],
  searchQuery: string,
  filter: MaterialPickerFilterState
): T[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  return materials.filter((mat) => {
    if (filter.genCode !== 'ALL' && mat.targetGeneration.code !== filter.genCode) {
      return false;
    }

    const periods = mat.scheduledPeriods || [];
    if (filter.category === 'UMUM') {
      if (periods.length > 0) return false;
    } else if (filter.category === 'BULANAN') {
      if (filter.month === 'ALL') {
        const hasAnyInYear = periods.some((p) => p.year === filter.year);
        if (!hasAnyInYear) return false;
      } else {
        const hasSpecificMonth = periods.some(
          (p) => p.year === filter.year && p.month === filter.month
        );
        if (!hasSpecificMonth) return false;
      }
    }

    if (normalizedQuery) {
      const titleMatch = mat.title.toLowerCase().includes(normalizedQuery);
      const descMatch = (mat.description || '').toLowerCase().includes(normalizedQuery);
      const genMatch = mat.targetGeneration.name.toLowerCase().includes(normalizedQuery);
      if (!titleMatch && !descMatch && !genMatch) return false;
    }

    return true;
  });
}

export function formatPickerFilterSummary(
  filter: MaterialPickerFilterState,
  generations: readonly { code: string; name: string }[]
): string {
  const parts: string[] = [];

  if (filter.genCode !== 'ALL') {
    const genName =
      generations.find((g) => g.code === filter.genCode)?.name || filter.genCode;
    parts.push(genName);
  }

  if (filter.category === 'UMUM') {
    parts.push('Umum (Belum Target Bulanan)');
  } else if (filter.category === 'BULANAN') {
    if (filter.month === 'ALL') {
      parts.push(`Target Bulanan (${filter.year})`);
    } else {
      parts.push(`Target ${formatFullMonthYearLabel(filter.month, filter.year)}`);
    }
  }

  return parts.join(' • ');
}

export function formatMaterialScheduleBadge(
  scheduledPeriods: readonly { year: number; month: number }[],
  preferredYear: number
): string {
  if (!scheduledPeriods || scheduledPeriods.length === 0) {
    return 'Umum';
  }

  const sameYearMonths = scheduledPeriods
    .filter((p) => p.year === preferredYear)
    .map((p) => KURIKULUM_MONTHS.find((m) => m.num === p.month)?.short)
    .filter(Boolean) as string[];

  if (sameYearMonths.length > 0) {
    if (sameYearMonths.length <= 2) {
      return `Target ${sameYearMonths.join(', ')}`;
    }
    return `Target ${sameYearMonths.slice(0, 2).join(', ')} +${sameYearMonths.length - 2}`;
  }

  return `${scheduledPeriods.length} Target Bulanan`;
}
