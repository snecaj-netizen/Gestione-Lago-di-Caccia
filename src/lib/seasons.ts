import {
  BudgetItem,
  Harvest,
  HuntingLimit,
  HuntingTime,
  LakeSettings,
  TesserinoEntry,
  Transaction,
  UserProfile
} from '../types';

export const LEGACY_DEFAULT_SEASON = '2026/2027';

export const isValidSeasonKey = (val: string | undefined | null): val is string => {
  if (!val || typeof val !== 'string') return false;
  const match = val.trim().match(/^(\d{4})\/(\d{4})$/);
  if (!match) return false;
  const start = parseInt(match[1], 10);
  const end = parseInt(match[2], 10);
  return !isNaN(start) && !isNaN(end) && end === start + 1;
};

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

export const getPreviousSeasonKey = (seasonKey: string): string => {
  const match = seasonKey.match(/^(\d{4})\/(\d{4})$/);
  if (!match) return '2025/2026';
  const start = parseInt(match[1], 10) - 1;
  return `${start}/${start + 1}`;
};

export const getNextSeasonKey = (seasonKey: string): string => {
  const match = seasonKey.match(/^(\d{4})\/(\d{4})$/);
  if (!match) return '2027/2028';
  const start = parseInt(match[1], 10) + 1;
  return `${start}/${start + 1}`;
};

/**
 * Resolves the portal-wide active hunting season (seen by Quotisti and default on load).
 * Priority: settings.activeSeason -> settings.seasonStart -> latest limit period -> LEGACY_DEFAULT_SEASON / date.
 */
export const resolveSystemActiveSeason = (
  settings?: LakeSettings | null,
  limits: HuntingLimit[] = []
): string => {
  if (isValidSeasonKey(settings?.activeSeason)) {
    return settings!.activeSeason!.trim();
  }

  if (settings?.seasonStart) {
    const fromStart = getSeasonKeyFromDate(settings.seasonStart);
    if (isValidSeasonKey(fromStart)) return fromStart;
  }

  const years = new Set<number>();
  limits.forEach(l => {
    if (!l.huntingPeriod) return;
    const dateMatches = l.huntingPeriod.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/g);
    if (dateMatches) {
      dateMatches.forEach(match => {
        const parts = match.split(/[\/\-\.]/);
        let year = parseInt(parts[parts.length - 1], 10);
        if (year < 100) year += 2000;
        if (!isNaN(year)) years.add(year);
      });
    } else {
      const standaloneYears = l.huntingPeriod.match(/\b(20\d{2})\b/g);
      if (standaloneYears) {
        standaloneYears.forEach(y => years.add(parseInt(y, 10)));
      }
    }
  });

  if (years.size > 0) {
    const sortedYears = Array.from(years).sort((a, b) => a - b);
    const maxY = sortedYears[sortedYears.length - 1];
    if (maxY >= 2020) {
      return `${maxY - 1}/${maxY}`;
    }
  }

  return LEGACY_DEFAULT_SEASON;
};

export const getSeasonStartEnd = (
  seasonKey: string,
  settings?: LakeSettings | null
): { start: string; end: string } => {
  const configured = settings?.seasonConfigs?.[seasonKey];
  if (configured?.seasonStart && configured?.seasonEnd) {
    return { start: configured.seasonStart, end: configured.seasonEnd };
  }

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
  if (seasonKey === '2016/2017') {
    return { start: '2016-09-18', end: '2017-01-30' };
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

/**
 * Resolves the season key for a transaction with safe legacy backward compatibility:
 * - Explicit valid `tx.season` always wins.
 * - Legacy untagged transactions created between 2026-02-01 and 2026-06-30 belong to '2026/2027' (pre-season prep).
 * - Otherwise derived from `tx.date`.
 */
export const getTransactionSeason = (
  tx: Pick<Transaction, 'date' | 'season'>,
  fallbackSeason: string = LEGACY_DEFAULT_SEASON
): string => {
  if (isValidSeasonKey(tx.season)) {
    return tx.season.trim();
  }
  if (tx.date && /^\d{4}-\d{2}-\d{2}/.test(tx.date)) {
    const clean = tx.date.slice(0, 10);
    if (clean >= '2026-02-01' && clean <= '2026-06-30') {
      return LEGACY_DEFAULT_SEASON;
    }
    return getSeasonKeyFromDate(clean);
  }
  return fallbackSeason;
};

export const getBudgetItemSeason = (item: Pick<BudgetItem, 'season'>): string => {
  if (isValidSeasonKey(item.season)) {
    return item.season.trim();
  }
  return LEGACY_DEFAULT_SEASON;
};

export const getBudgetItemsForSeason = (items: BudgetItem[], seasonKey: string): BudgetItem[] => {
  return items.filter(item => getBudgetItemSeason(item) === seasonKey);
};

export const getTesserinoEntrySeason = (entry: Pick<TesserinoEntry, 'date' | 'season'>): string => {
  if (isValidSeasonKey(entry.season)) {
    return entry.season.trim();
  }
  return getSeasonKeyFromDate(entry.date);
};

/**
 * Resolves a hunter's quota for a given season without breaking legacy `user.seasonalQuota`.
 */
export const getUserQuotaForSeason = (
  user: Pick<UserProfile, 'seasonalQuota' | 'seasonalQuotas'> | null | undefined,
  seasonKey: string,
  systemActiveSeason: string = LEGACY_DEFAULT_SEASON
): number => {
  if (!user) return 0;
  if (user.seasonalQuotas && typeof user.seasonalQuotas[seasonKey] === 'number') {
    return user.seasonalQuotas[seasonKey];
  }
  if (seasonKey === systemActiveSeason) {
    return user.seasonalQuota || 0;
  }
  if (
    seasonKey === LEGACY_DEFAULT_SEASON &&
    (!user.seasonalQuotas || Object.keys(user.seasonalQuotas).length === 0)
  ) {
    return user.seasonalQuota || 0;
  }
  return 0;
};

export const hasExplicitLimitsForSeason = (limits: HuntingLimit[], seasonKey: string): boolean => {
  return limits.some(l =>
    l.season ? l.season.trim() === seasonKey : seasonKey === LEGACY_DEFAULT_SEASON
  );
};

export const getLimitsForSeason = (limits: HuntingLimit[], seasonKey: string): HuntingLimit[] => {
  const explicit = limits.filter(l => l.season?.trim() === seasonKey);
  if (explicit.length > 0) {
    return [...explicit].sort((a, b) => (a.species || '').localeCompare(b.species || ''));
  }

  const untagged = limits.filter(l => !l.season);
  if (untagged.length > 0) {
    return [...untagged].sort((a, b) => (a.species || '').localeCompare(b.species || ''));
  }

  const legacy = limits.filter(l => l.season?.trim() === LEGACY_DEFAULT_SEASON);
  return [...legacy].sort((a, b) => (a.species || '').localeCompare(b.species || ''));
};

export const getHuntingTimesForSeason = (times: HuntingTime[], seasonKey: string): HuntingTime[] => {
  return times.filter(t => {
    if (isValidSeasonKey(t.season)) {
      return t.season.trim() === seasonKey;
    }
    return getSeasonKeyFromDate(t.startDate) === seasonKey;
  });
};

export const getDefaultDateForSeason = (
  seasonKey: string,
  settings?: LakeSettings | null
): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;

  const bounds = getSeasonStartEnd(seasonKey, settings);
  if (todayStr >= bounds.start && todayStr <= bounds.end) {
    return todayStr;
  }
  return bounds.start;
};

export const collectAvailableSeasons = (params: {
  systemActiveSeason: string;
  settings?: LakeSettings | null;
  harvests?: Harvest[];
  transactions?: Transaction[];
  budgetItems?: BudgetItem[];
  huntingLimits?: HuntingLimit[];
  huntingTimes?: HuntingTime[];
  tesserinoEntries?: TesserinoEntry[];
  users?: UserProfile[];
}): string[] => {
  const {
    systemActiveSeason,
    settings,
    harvests = [],
    transactions = [],
    budgetItems = [],
    huntingLimits = [],
    huntingTimes = [],
    tesserinoEntries = [],
    users = []
  } = params;

  const set = new Set<string>([
    systemActiveSeason,
    LEGACY_DEFAULT_SEASON,
    '2025/2026',
    '2024/2025',
    '2023/2024',
    '2022/2023',
    '2016/2017'
  ]);

  if (settings?.seasonConfigs) {
    Object.keys(settings.seasonConfigs).forEach(k => {
      if (isValidSeasonKey(k)) set.add(k);
    });
  }

  harvests.forEach(h => {
    if (h.date) {
      const k = getSeasonKeyFromDate(h.date);
      if (isValidSeasonKey(k)) set.add(k);
    }
  });

  transactions.forEach(t => {
    const k = getTransactionSeason(t, systemActiveSeason);
    if (isValidSeasonKey(k)) set.add(k);
  });

  budgetItems.forEach(b => {
    const k = getBudgetItemSeason(b);
    if (isValidSeasonKey(k)) set.add(k);
  });

  huntingLimits.forEach(l => {
    if (isValidSeasonKey(l.season)) set.add(l.season.trim());
  });

  huntingTimes.forEach(t => {
    const k = isValidSeasonKey(t.season) ? t.season.trim() : getSeasonKeyFromDate(t.startDate);
    if (isValidSeasonKey(k)) set.add(k);
  });

  tesserinoEntries.forEach(e => {
    const k = getTesserinoEntrySeason(e);
    if (isValidSeasonKey(k)) set.add(k);
  });

  users.forEach(u => {
    if (u.seasonalQuotas) {
      Object.keys(u.seasonalQuotas).forEach(k => {
        if (isValidSeasonKey(k)) set.add(k);
      });
    }
  });

  return Array.from(set).sort((a, b) => b.localeCompare(a));
};
