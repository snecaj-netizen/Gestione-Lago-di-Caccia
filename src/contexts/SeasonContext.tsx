import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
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
import {
  subscribeToBudgetItems,
  subscribeToHarvests,
  subscribeToHuntingLimits,
  subscribeToHuntingTimes,
  subscribeToSettings,
  subscribeToTesserinoEntries,
  subscribeToTransactions,
  subscribeToUsers
} from '../services';
import { useAuth } from './AuthContext';
import {
  LEGACY_DEFAULT_SEASON,
  collectAvailableSeasons,
  getHuntingTimesForSeason,
  getLimitsForSeason,
  getSeasonStartEnd,
  isValidSeasonKey,
  resolveSystemActiveSeason
} from '../lib/seasons';

interface SeasonContextValue {
  systemActiveSeason: string;
  selectedSeason: string;
  setSelectedSeason: (season: string) => void;
  resetToSystemSeason: () => void;
  availableSeasons: string[];
  canSwitchSeason: boolean;
  isViewingSystemSeason: boolean;
  settings: LakeSettings | null;
  limits: HuntingLimit[];
  huntingTimes: HuntingTime[];
  seasonLimits: HuntingLimit[];
  seasonHuntingTimes: HuntingTime[];
  seasonBounds: { start: string; end: string };
  systemSeasonBounds: { start: string; end: string };
}

const SeasonContext = createContext<SeasonContextValue | null>(null);

const STORAGE_PREFIX = 'lago_selected_season_';

export function SeasonProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const canSwitchSeason = profile?.role === 'admin' || profile?.role === 'socio';

  const [settings, setSettings] = useState<LakeSettings | null>(null);
  const [limits, setLimits] = useState<HuntingLimit[]>([]);
  const [huntingTimes, setHuntingTimes] = useState<HuntingTime[]>([]);
  const [harvests, setHarvests] = useState<Harvest[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  const [tesserinoEntries, setTesserinoEntries] = useState<TesserinoEntry[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);

  useEffect(() => {
    const unsubSettings = subscribeToSettings(setSettings);
    const unsubLimits = subscribeToHuntingLimits(setLimits);
    const unsubTimes = subscribeToHuntingTimes(setHuntingTimes);
    return () => {
      unsubSettings();
      unsubLimits();
      unsubTimes();
    };
  }, []);

  useEffect(() => {
    if (!canSwitchSeason) {
      setHarvests([]);
      setTransactions([]);
      setBudgetItems([]);
      setTesserinoEntries([]);
      setUsers([]);
      return;
    }

    const unsubHarvests = subscribeToHarvests(setHarvests);
    const unsubTx = subscribeToTransactions(setTransactions);
    const unsubBudget = subscribeToBudgetItems(setBudgetItems);
    const unsubTesserino = subscribeToTesserinoEntries(setTesserinoEntries);
    const unsubUsers = subscribeToUsers(setUsers);

    return () => {
      unsubHarvests();
      unsubTx();
      unsubBudget();
      unsubTesserino();
      unsubUsers();
    };
  }, [canSwitchSeason]);

  const systemActiveSeason = useMemo(() => {
    return resolveSystemActiveSeason(settings, limits) || LEGACY_DEFAULT_SEASON;
  }, [settings, limits]);

  const availableSeasons = useMemo(() => {
    if (!canSwitchSeason) {
      return [systemActiveSeason];
    }
    return collectAvailableSeasons({
      systemActiveSeason,
      settings,
      harvests,
      transactions,
      budgetItems,
      huntingLimits: limits,
      huntingTimes,
      tesserinoEntries,
      users
    });
  }, [
    canSwitchSeason,
    systemActiveSeason,
    settings,
    harvests,
    transactions,
    budgetItems,
    limits,
    huntingTimes,
    tesserinoEntries,
    users
  ]);

  const [storedSeason, setStoredSeason] = useState<string | null>(null);

  useEffect(() => {
    if (!canSwitchSeason || !profile?.uid) {
      setStoredSeason(null);
      return;
    }
    try {
      const saved = sessionStorage.getItem(`${STORAGE_PREFIX}${profile.uid}`);
      if (saved && isValidSeasonKey(saved)) {
        setStoredSeason(saved);
      } else {
        setStoredSeason(null);
      }
    } catch {
      setStoredSeason(null);
    }
  }, [canSwitchSeason, profile?.uid]);

  const selectedSeason = useMemo(() => {
    if (!canSwitchSeason) {
      return systemActiveSeason;
    }
    if (storedSeason && availableSeasons.includes(storedSeason)) {
      return storedSeason;
    }
    return systemActiveSeason;
  }, [canSwitchSeason, storedSeason, availableSeasons, systemActiveSeason]);

  const setSelectedSeason = (nextSeason: string) => {
    if (!canSwitchSeason || !isValidSeasonKey(nextSeason)) return;
    setStoredSeason(nextSeason);
    if (profile?.uid) {
      try {
        sessionStorage.setItem(`${STORAGE_PREFIX}${profile.uid}`, nextSeason);
      } catch {
        // ignore storage errors
      }
    }
  };

  const resetToSystemSeason = () => {
    setStoredSeason(systemActiveSeason);
    if (profile?.uid) {
      try {
        sessionStorage.setItem(`${STORAGE_PREFIX}${profile.uid}`, systemActiveSeason);
      } catch {
        // ignore storage errors
      }
    }
  };

  const seasonLimits = useMemo(
    () => getLimitsForSeason(limits, selectedSeason),
    [limits, selectedSeason]
  );

  const seasonHuntingTimes = useMemo(
    () => getHuntingTimesForSeason(huntingTimes, selectedSeason),
    [huntingTimes, selectedSeason]
  );

  const seasonBounds = useMemo(
    () => getSeasonStartEnd(selectedSeason, settings),
    [selectedSeason, settings]
  );

  const systemSeasonBounds = useMemo(
    () => getSeasonStartEnd(systemActiveSeason, settings),
    [systemActiveSeason, settings]
  );

  const isViewingSystemSeason = selectedSeason === systemActiveSeason;

  const value: SeasonContextValue = {
    systemActiveSeason,
    selectedSeason,
    setSelectedSeason,
    resetToSystemSeason,
    availableSeasons,
    canSwitchSeason,
    isViewingSystemSeason,
    settings,
    limits,
    huntingTimes,
    seasonLimits,
    seasonHuntingTimes,
    seasonBounds,
    systemSeasonBounds
  };

  return <SeasonContext.Provider value={value}>{children}</SeasonContext.Provider>;
}

export function useSeason(): SeasonContextValue {
  const ctx = useContext(SeasonContext);
  if (!ctx) {
    throw new Error('useSeason must be used within a SeasonProvider');
  }
  return ctx;
}
