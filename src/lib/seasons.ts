import { LakeSettings } from '../types';

/**
 * Maps a YYYY-MM-DD date string to its hunting season key (e.g. '2025/2026').
 * Italian hunting seasons span late summer/autumn of year Y through winter/early spring of year Y+1.
 */
export const getSeasonKeyFromDate = (dateStr: string | undefined | null): string => {
  if (!dateStr || typeof dateStr !== 'string') {
    const now = new Date();
    const y = now.getFullYear();
    return now.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
  }

  const match = dateStr.trim().match(/^(\d{4})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    if (!isNaN(year) && !isNaN(month)) {
      return month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
    }
  }

  const parsed = new Date(dateStr);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    return parsed.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
  }

  const now = new Date();
  const y = now.getFullYear();
  return now.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
};

export const getSeasonStartEnd = (
  seasonKey: string,
  settings?: LakeSettings | null
): { start: string; end: string } => {
  if (seasonKey === '2025/2026') {
    return { start: '2025-09-21', end: '2026-01-31' };
  }
  if (seasonKey === '2024/2025') {
    return { start: '2024-09-15', end: '2025-01-30' };
  }
  if (seasonKey === '2023/2024') {
    return { start: '2023-09-17', end: '2024-01-31' };
  }
  if (seasonKey === '2022/2023') {
    return { start: '2022-09-18', end: '2023-01-30' };
  }

  const match = seasonKey.match(/^(\d{4})\/(\d{4})$/);
  const startYear = match ? parseInt(match[1], 10) : new Date().getFullYear();
  const endYear = match ? parseInt(match[2], 10) : startYear + 1;

  if (settings?.seasonStart && settings?.seasonEnd) {
    if (getSeasonKeyFromDate(settings.seasonStart) === seasonKey) {
      return { start: settings.seasonStart, end: settings.seasonEnd };
    }
  }

  return {
    start: `${startYear}-09-01`,
    end: `${endYear}-01-31`
  };
};
