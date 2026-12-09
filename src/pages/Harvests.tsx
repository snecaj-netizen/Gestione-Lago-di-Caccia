import React, { useState, useEffect } from 'react';
import { 
  addHarvest, 
  addHarvestsBatch,
  updateHarvest,
  deleteHarvest,
  subscribeToHarvests,
  subscribeToUsers,
  subscribeToHuntingLimits,
  subscribeToHuntingDays,
  subscribeToSettings,
  getAssignedHuntersForDate
} from '../services';
import { Harvest, UserProfile, HuntingLimit, HuntingDay, LakeSettings, canonicalizeSpecies } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { Plus, Target, Trash2, Search, Filter, X, Edit2, User, ChevronDown, ChevronRight, ShieldAlert, Users, Info, Calendar, Maximize, Trophy, BarChart3 } from 'lucide-react';
import { cn, formatUserName } from '../lib/utils';
import { getSeasonKeyFromDate, getSeasonStartEnd } from '../lib/seasons';
import { format, parseISO, addDays, getDay } from 'date-fns';
import { it } from 'date-fns/locale';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LabelList, Cell, CartesianGrid } from 'recharts';

const safeFormatDate = (dateStr: any, formatStr: string, options?: any) => {
  try {
    if (!dateStr) return '---';
    let parsed: Date;
    if (dateStr && typeof dateStr.toDate === 'function') {
      parsed = dateStr.toDate();
    } else {
      parsed = new Date(dateStr);
    }
    if (isNaN(parsed.getTime())) {
      return typeof dateStr === 'string' ? dateStr : '---';
    }
    return format(parsed, formatStr, options);
  } catch (e) {
    return '---';
  }
};

const formatWithWeekday = (dateStr: any) => {
  try {
    if (!dateStr) return '---';
    let parsed: Date;
    if (dateStr && typeof dateStr.toDate === 'function') {
      parsed = dateStr.toDate();
    } else {
      parsed = new Date(dateStr);
    }
    if (isNaN(parsed.getTime())) {
      return typeof dateStr === 'string' ? dateStr : '---';
    }
    const raw = format(parsed, 'EEE dd MMM', { locale: it });
    return raw
      .split(' ')
      .map(part => part ? part.charAt(0).toUpperCase() + part.slice(1) : '')
      .join(' ');
  } catch (e) {
    return '---';
  }
};

// Complete list of huntable species, including all species from Annotazione Tesserino
export const SPECIES_LIST = [
  'Alzavola',
  'Beccaccino',
  'Canapiglia',
  'Codone',
  'Colombaccio',
  'Fagiano',
  'Fischione',
  'Folaga',
  'Frullino',
  "Gallinella d'acqua",
  'Germano Reale',
  'Lepre',
  'Marzaiola',
  'Mestolone',
  'Moretta',
  'Moriglione',
  'Pavoncella',
  'Porciglione',
  'Stampi',
  'Altro'
].sort();

export const ANATIDAE_SPECIES = new Set([
  'Alzavola',
  'Canapiglia',
  'Codone',
  'Fischione',
  'Germano Reale',
  'Marzaiola',
  'Mestolone',
  'Moretta',
  'Moriglione'
]);

export const isAnatide = (species: string): boolean => {
  if (!species) return false;
  if (ANATIDAE_SPECIES.has(species)) return true;
  const s = species.toLowerCase().trim();
  return (
    s.includes('germano') ||
    s.includes('alzavola') ||
    s.includes('canapiglia') ||
    s.includes('codone') ||
    s.includes('fischione') ||
    s.includes('marzaiola') ||
    s.includes('mestolone') ||
    s.includes('moretta') ||
    s.includes('moriglione')
  );
};

export function Harvests() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Harvest[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [showModalState, setShowModalState] = useState<boolean>(() => searchParams.get('modal') === 'record');
  const [showDeleteConfirmState, setShowDeleteConfirmState] = useState<boolean>(() => searchParams.get('modal') === 'delete');
  const highlightId = searchParams.get('highlight');

  const showModal = showModalState;
  const showDeleteConfirm = showDeleteConfirmState;

  const setShowModal = (val: boolean) => {
    setShowModalState(val);
    if (val) {
      setSearchParams({ modal: 'record' });
    } else {
      setSearchParams({});
    }
  };

  const setShowDeleteConfirm = (val: boolean) => {
    setShowDeleteConfirmState(val);
    if (val) {
      setSearchParams({ modal: 'delete' });
    } else {
      setSearchParams({});
    }
  };

  const [editingItem, setEditingItem] = useState<Harvest | null>(null);
  const [itemToDelete, setItemToDelete] = useState<Harvest | null>(null);
  const [showSpeciesList, setShowSpeciesList] = useState(false);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [limits, setLimits] = useState<HuntingLimit[]>([]);
  const [huntingDays, setHuntingDays] = useState<HuntingDay[]>([]);
  const [settings, setSettings] = useState<LakeSettings | null>(null);
  const [expandedSpecies, setExpandedSpecies] = useState<Record<string, boolean>>({});
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [dailyTrendView, setDailyTrendView] = useState<'tutte' | 'anatidi' | 'altre'>('anatidi');
  const [dailyViewMode, setDailyViewMode] = useState<'days' | 'month'>('days');
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [dailySortMode, setDailySortMode] = useState<'date' | 'top'>('date');
  const [hunterChartView, setHunterChartView] = useState<'tutte' | 'anatidi' | 'altre'>('anatidi');
  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [showDailyChartModal, setShowDailyChartModal] = useState(false);
  const [editingSourceIds, setEditingSourceIds] = useState<string[]>([]);
  const [deleteSourceIds, setDeleteSourceIds] = useState<string[]>([]);

  const toggleSpeciesExpand = (key: string) => {
    setExpandedSpecies(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const toggleDateExpand = (date: string) => {
    setExpandedDates(prev => ({
      ...prev,
      [date]: !prev[date]
    }));
  };

  const [formData, setFormData] = useState<{
    date: string;
    species: string;
    count: string;
    hunterUid: string;
    hunterName: string;
  }>({
    date: format(new Date(), 'yyyy-MM-dd'),
    species: '',
    count: '',
    hunterUid: '',
    hunterName: ''
  });

  useEffect(() => {
    const unsubHarvests = subscribeToHarvests((data) => {
      setItems(data);
      setLoading(false);
    });

    const unsubUsers = subscribeToUsers((data) => {
      const activeHunters = data.filter(u => u.isActive && (u.role === 'admin' || u.role === 'socio' || u.role === 'quotista'));
      setUsers(activeHunters);
    });

    const unsubLimits = subscribeToHuntingLimits(setLimits);
    const unsubHuntingDays = subscribeToHuntingDays(setHuntingDays);
    const unsubSettings = subscribeToSettings(setSettings);
    
    return () => {
      unsubHarvests();
      unsubUsers();
      unsubLimits();
      unsubHuntingDays();
      unsubSettings();
    };
  }, []);

  const canViewPastSeasons = profile?.role === 'admin' || profile?.role === 'socio';

  useEffect(() => {
    if (highlightId && !loading && items.length > 0) {
      const targetItem = items.find(i => i.id === highlightId);
      if (targetItem) {
        if (canViewPastSeasons) {
          setSelectedSeason(getSeasonKeyFromDate(targetItem.date));
        }
        const key = `${targetItem.date}_${canonicalizeSpecies(targetItem.species)}`;
        setExpandedDates(prev => ({ ...prev, [targetItem.date]: true }));
        setExpandedSpecies(prev => ({ ...prev, [key]: true }));
      }
      setTimeout(() => {
        const element = document.getElementById(`harvest-${highlightId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
    }
  }, [highlightId, loading, items, canViewPastSeasons]);

  // Available species list dynamically completed with species from tesserino / hunting_limits
  const availableSpecies = React.useMemo(() => {
    const speciesMap = new Map<string, string>(); // lowerKey -> canonicalDisplayName

    SPECIES_LIST.forEach(s => {
      const canon = canonicalizeSpecies(s);
      speciesMap.set(canon.toLowerCase().trim(), canon);
    });

    limits.forEach(l => {
      if (l.species && l.species.trim()) {
        const canon = canonicalizeSpecies(l.species);
        speciesMap.set(canon.toLowerCase().trim(), canon);
      }
    });

    return Array.from(new Set(Array.from(speciesMap.values()).map(s => canonicalizeSpecies(s))))
      .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
  }, [limits]);

  // Calculate assigned hunters for the selected date
  const assignedHuntersForSelectedDate = getAssignedHuntersForDate(formData.date, huntingDays, users, settings);
  
  // Permission check: Admin can insert for any day; Non-admin can only insert if assigned to that day
  const isUserAssignedToSelectedDate = Boolean(profile && assignedHuntersForSelectedDate.some(h => h.uid === profile.uid));
  const canUserInsertForSelectedDate = profile?.role === 'admin' || isUserAssignedToSelectedDate;

  const handleOpenAdd = () => {
    setEditingItem(null);
    setEditingSourceIds([]);
    setFormData({
      date: format(new Date(), 'yyyy-MM-dd'),
      species: '',
      count: '',
      hunterUid: '',
      hunterName: ''
    });
    setShowModal(true);
  };

  const handleOpenEdit = (item: Harvest & { mergedSourceIds?: string[] }) => {
    setEditingItem(item);
    setEditingSourceIds(item.mergedSourceIds && item.mergedSourceIds.length > 0 ? item.mergedSourceIds : [item.id]);
    setFormData({
      date: item.date,
      species: item.species,
      count: item.count ? item.count.toString() : '',
      hunterUid: item.hunterUid || '',
      hunterName: item.hunterName || ''
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    
    // Check permission for the selected date
    const assignedHunters = getAssignedHuntersForDate(formData.date, huntingDays, users, settings);
    const isAssigned = assignedHunters.some(h => h.uid === profile.uid);

    if (profile.role !== 'admin' && !isAssigned) {
      alert(`Non sei autorizzato a registrare abbattimenti per il ${formData.date}. Possono registrare solo i cacciatori assegnati a questa data o l'amministratore.`);
      return;
    }

    // Non-admins must use the list
    if (profile.role !== 'admin' && !availableSpecies.includes(formData.species)) {
      alert('Per favore, seleziona una specie valida dalla lista.');
      return;
    }

    const parsedCount = parseInt(formData.count, 10);
    if (!formData.count || isNaN(parsedCount) || parsedCount <= 0) {
      alert('Per favore, inserisci un numero valido di capi (minimo 1).');
      return;
    }

    try {
      const canonicalSpecies = canonicalizeSpecies(formData.species);
      if (editingItem) {
        const targetHunterUid = formData.hunterUid ?? editingItem.hunterUid ?? '';
        const targetHunterName = formData.hunterName ?? editingItem.hunterName ?? '';
        const excludedIds = new Set<string>(editingSourceIds.length > 0 ? editingSourceIds : [editingItem.id]);

        // Check if moving/editing onto an existing record of the same date + species + hunter
        const matchingOtherRecords = items.filter(h =>
          !excludedIds.has(h.id) &&
          h.date === formData.date &&
          canonicalizeSpecies(h.species).toLowerCase() === canonicalSpecies.toLowerCase() &&
          (
            (targetHunterUid && h.hunterUid === targetHunterUid) ||
            (!targetHunterUid && !h.hunterUid && (h.hunterName || '').toLowerCase().trim() === targetHunterName.toLowerCase().trim())
          )
        );

        if (matchingOtherRecords.length > 0) {
          const primaryTarget = matchingOtherRecords[0];
          const existingOtherTotal = matchingOtherRecords.reduce((sum, r) => sum + r.count, 0);
          await updateHarvest(primaryTarget.id, {
            date: formData.date,
            species: canonicalSpecies,
            count: existingOtherTotal + parsedCount,
            hunterUid: targetHunterUid,
            hunterName: targetHunterName
          });
          // Clean up edited source records and any duplicate destination records
          const idsToRemove = [
            ...Array.from(excludedIds),
            ...matchingOtherRecords.slice(1).map(r => r.id)
          ];
          await Promise.all(idsToRemove.map(id => deleteHarvest(id)));
        } else {
          // Update primary editing record and remove any duplicate merged records from historical data
          await updateHarvest(editingItem.id, {
            date: formData.date,
            species: canonicalSpecies,
            count: parsedCount,
            hunterUid: targetHunterUid,
            hunterName: targetHunterName
          });
          const extraMergedIds = Array.from(excludedIds).filter(id => id !== editingItem.id);
          if (extraMergedIds.length > 0) {
            await Promise.all(extraMergedIds.map(id => deleteHarvest(id)));
          }
        }
      } else {
        // Adding new harvest: Automatic distribution among assigned hunters for that date
        // If no hunters assigned (e.g. admin inserting on unassigned day), fall back to creator
        const targetHunters = assignedHunters.length > 0 
          ? assignedHunters 
          : [{ uid: profile.uid, displayName: profile.displayName, role: profile.role }];

        const numHunters = targetHunters.length;
        const baseShare = Math.floor(parsedCount / numHunters);
        const remainder = parsedCount % numHunters;

        const harvestsToAdd: Omit<Harvest, 'id'>[] = [];
        const updatePromises: Promise<any>[] = [];

        targetHunters.forEach((hunter, index) => {
          // Distribute remainder 1 by 1 to hunters from index 0 up to remainder - 1
          const hunterCount = baseShare + (index < remainder ? 1 : 0);
          if (hunterCount > 0) {
            // Check if this hunter already has a harvest for the same date and species
            const existingMatches = items.filter(h =>
              h.date === formData.date &&
              canonicalizeSpecies(h.species).toLowerCase() === canonicalSpecies.toLowerCase() &&
              (h.hunterUid === hunter.uid || (!h.hunterUid && (h.hunterName || '').toLowerCase().trim() === hunter.displayName.toLowerCase().trim()))
            );

            if (existingMatches.length > 0) {
              const primaryMatch = existingMatches[0];
              const currentTotal = existingMatches.reduce((sum, m) => sum + m.count, 0);
              updatePromises.push(
                updateHarvest(primaryMatch.id, {
                  count: currentTotal + hunterCount,
                  species: canonicalSpecies,
                  hunterName: hunter.displayName
                })
              );
              // Clean up any pre-existing duplicate docs for the same date+species+hunter
              existingMatches.slice(1).forEach(dup => {
                updatePromises.push(deleteHarvest(dup.id));
              });
            } else {
              harvestsToAdd.push({
                date: formData.date,
                species: canonicalSpecies,
                count: hunterCount,
                hunterUid: hunter.uid,
                hunterName: hunter.displayName
              });
            }
          }
        });

        if (updatePromises.length > 0) {
          await Promise.all(updatePromises);
        }

        if (harvestsToAdd.length === 1) {
          await addHarvest(harvestsToAdd[0]);
        } else if (harvestsToAdd.length > 1) {
          await addHarvestsBatch(harvestsToAdd);
        }
      }
      setShowModal(false);
    } catch (err: any) {
      console.error(err);
      alert("Errore durante il salvataggio: " + (err.message || "Errore sconosciuto"));
    }
  };

  const handleDelete = async () => {
    if (!itemToDelete) return;
    try {
      const idsToDelete = deleteSourceIds.length > 0 ? deleteSourceIds : [itemToDelete.id];
      await Promise.all(idsToDelete.map(id => deleteHarvest(id)));
      setShowDeleteConfirm(false);
      setItemToDelete(null);
      setDeleteSourceIds([]);
    } catch (err: any) {
      console.error(err);
      alert("Errore durante l'eliminazione: " + (err.message || "Errore sconosciuto"));
    }
  };

  // Set of dates where the current user was hunting / assigned to hunt
  // Allows quotisti to see all harvests made on their hunting days
  const userHuntingDateSet = React.useMemo(() => {
    if (!profile) return new Set<string>();
    if (profile.role === 'admin' || profile.role === 'socio') {
      return null; // Admin and socio have access to all harvests
    }

    const huntingDates = new Set<string>();

    // 1. All dates where this quotista registered an abbattimento themselves
    items.forEach(h => {
      if (h.hunterUid === profile.uid) {
        huntingDates.add(h.date);
      }
    });

    // 2. All dates where this quotista has a manual non-excluded assignment in hunting_days
    huntingDays.forEach(hd => {
      if (hd.assignedToUid === profile.uid && !hd.excluded) {
        huntingDates.add(hd.date);
      }
    });

    // 3. All dates present in harvests or hunting days where this quotista was assigned (manual or recurring)
    const candidateDates = new Set<string>();
    items.forEach(h => candidateDates.add(h.date));
    huntingDays.forEach(hd => candidateDates.add(hd.date));

    candidateDates.forEach(dateStr => {
      if (!huntingDates.has(dateStr)) {
        const assigned = getAssignedHuntersForDate(dateStr, huntingDays, users, settings);
        if (assigned.some(h => h.uid === profile.uid)) {
          huntingDates.add(dateStr);
        }
      }
    });

    return huntingDates;
  }, [profile, items, huntingDays, users, settings]);

  const currentSeasonLabel = React.useMemo(() => {
    // 1. Try to extract from limits first
    const years = new Set<number>();
    limits.forEach(l => {
      if (!l.huntingPeriod) return;
      const dateMatches = l.huntingPeriod.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/g);
      if (dateMatches) {
        dateMatches.forEach(match => {
          const parts = match.split(/[\/\-\.]/);
          let year = parseInt(parts[parts.length - 1]);
          if (year < 100) year += 2000;
          years.add(year);
        });
      } else {
        const standaloneYears = l.huntingPeriod.match(/\b(20\d{2})\b/g);
        if (standaloneYears) {
          standaloneYears.forEach(y => years.add(parseInt(y)));
        }
      }
    });

    if (years.size > 0) {
      const sortedYears = Array.from(years).sort((a, b) => a - b);
      const maxY = sortedYears[sortedYears.length - 1];
      return `${maxY - 1}/${maxY}`;
    }

    // 2. Try to extract from settings
    if (settings?.seasonStart && settings?.seasonEnd) {
      try {
        const start = new Date(settings.seasonStart);
        const end = new Date(settings.seasonEnd);
        if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && start.getFullYear() !== end.getFullYear()) {
          return `${start.getFullYear()}/${end.getFullYear()}`;
        }
      } catch (e) {}
    }

    // 3. Fallback based on current date
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    if (currentMonth >= 6) {
      return `${currentYear}/${currentYear + 1}`;
    }
    return `${currentYear - 1}/${currentYear}`;
  }, [limits, settings]);

  const availableSeasons = React.useMemo(() => {
    if (!canViewPastSeasons) {
      return [currentSeasonLabel];
    }
    const seasonSet = new Set<string>([currentSeasonLabel, '2025/2026', '2024/2025', '2023/2024', '2022/2023']);
    items.forEach(item => {
      if (item.date) {
        seasonSet.add(getSeasonKeyFromDate(item.date));
      }
    });
    return Array.from(seasonSet).sort((a, b) => b.localeCompare(a));
  }, [canViewPastSeasons, currentSeasonLabel, items]);

  const activeSeason = canViewPastSeasons && selectedSeason && availableSeasons.includes(selectedSeason)
    ? selectedSeason
    : currentSeasonLabel;

  const seasonLabel = activeSeason;

  const handleSelectSeason = (season: string) => {
    if (!canViewPastSeasons) return;
    setSelectedSeason(season);
    setSelectedMonth(null);
    setExpandedDates({});
    setExpandedSpecies({});
  };

  const filteredItems = items.filter(item => {
    if (!profile) return false;
    if (getSeasonKeyFromDate(item.date) !== activeSeason) return false;

    // Authorization check:
    // - Admin and socio see all harvests across current and past seasons
    // - Quotista sees only the current season harvests made on their hunting days or their own harvests
    const isQuotistaHuntingDay = userHuntingDateSet ? userHuntingDateSet.has(item.date) : false;
    const matchesAuth = canViewPastSeasons
      ? true
      : (item.hunterUid === profile.uid || isQuotistaHuntingDay);

    if (!matchesAuth) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchSpecies = (item.species || '').toLowerCase().includes(q);
      const matchHunter = (item.hunterName || '').toLowerCase().includes(q);
      const matchDate = (item.date || '').includes(q);
      return matchSpecies || matchHunter || matchDate;
    }
    return true;
  });

  const totalBirds = filteredItems.reduce((acc, h) => acc + h.count, 0);
  const anatidaeBirds = filteredItems
    .filter(h => isAnatide(h.species))
    .reduce((acc, h) => acc + h.count, 0);
  const otherBirds = totalBirds - anatidaeBirds;

  // Group items by date, then by species, then consolidate by hunter
  type ConsolidatedHarvestItem = Harvest & {
    mergedSourceIds: string[];
  };

  interface SpeciesGroup {
    species: string;
    totalCount: number;
    items: ConsolidatedHarvestItem[];
  }

  interface DateGroup {
    date: string;
    totalCount: number;
    speciesGroups: SpeciesGroup[];
  }

  const dateGroups: DateGroup[] = React.useMemo(() => {
    // Group all items by date
    const dateMap = new Map<string, Harvest[]>();
    filteredItems.forEach(item => {
      const current = dateMap.get(item.date) || [];
      current.push(item);
      dateMap.set(item.date, current);
    });

    // Sort dates descending (newest first)
    const sortedDates = Array.from(dateMap.keys()).sort((a, b) => b.localeCompare(a));

    return sortedDates.map(dateStr => {
      const dateItems = dateMap.get(dateStr) || [];
      const totalDateCount = dateItems.reduce((sum, i) => sum + i.count, 0);

      // Group by canonical species within this date
      const speciesMap = new Map<string, Harvest[]>();
      dateItems.forEach(item => {
        const canon = canonicalizeSpecies(item.species);
        const list = speciesMap.get(canon) || [];
        list.push(item);
        speciesMap.set(canon, list);
      });

      // Sort species alphabetically
      const sortedSpeciesNames = Array.from(speciesMap.keys()).sort((a, b) => a.localeCompare(b));
      const speciesGroups: SpeciesGroup[] = sortedSpeciesNames.map(speciesName => {
        const speciesItems = speciesMap.get(speciesName) || [];
        const speciesTotal = speciesItems.reduce((s, i) => s + i.count, 0);

        // Consolidate multiple rows for the same hunter within the same day & species
        const hunterMap = new Map<string, ConsolidatedHarvestItem>();
        speciesItems.forEach(item => {
          const cleanName = (item.hunterName || '').trim();
          const hunterKey = item.hunterUid || (cleanName ? cleanName.toLowerCase() : '__anonymous__');
          const existing = hunterMap.get(hunterKey);
          if (existing) {
            existing.count += item.count;
            existing.mergedSourceIds.push(item.id);
          } else {
            hunterMap.set(hunterKey, {
              ...item,
              hunterUid: item.hunterUid || '',
              hunterName: item.hunterName || '',
              species: speciesName,
              mergedSourceIds: [item.id]
            });
          }
        });

        const consolidatedItems = Array.from(hunterMap.values()).sort((a, b) =>
          b.count - a.count || (a.hunterName || '').localeCompare(b.hunterName || '')
        );

        return {
          species: speciesName,
          totalCount: speciesTotal,
          items: consolidatedItems
        };
      });

      return {
        date: dateStr,
        totalCount: totalDateCount,
        speciesGroups
      };
    });
  }, [filteredItems]);

  const averagePerDay = dateGroups.length > 0 ? (totalBirds / dateGroups.length).toFixed(1) : '0.0';

  const dominantSpecies = filteredItems.length > 0 
    ? Array.from(filteredItems.reduce((acc, item) => {
        acc.set(item.species, (acc.get(item.species) || 0) + item.count);
        return acc;
      }, new Map<string, number>()).entries())
      .sort((a, b) => b[1] - a[1])[0][0]
    : 'Nessuna';

  const anatidaeChartData = React.useMemo(() => {
    const map = new Map<string, number>();
    filteredItems.forEach(item => {
      if (isAnatide(item.species)) {
        map.set(item.species, (map.get(item.species) || 0) + item.count);
      }
    });
    return Array.from(map.entries())
      .map(([species, count]) => ({
        species,
        count,
        percentage: anatidaeBirds > 0 ? ((count / anatidaeBirds) * 100).toFixed(1) : '0.0'
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredItems, anatidaeBirds]);

  const otherChartData = React.useMemo(() => {
    const map = new Map<string, number>();
    filteredItems.forEach(item => {
      if (!isAnatide(item.species)) {
        map.set(item.species, (map.get(item.species) || 0) + item.count);
      }
    });
    return Array.from(map.entries())
      .map(([species, count]) => ({
        species,
        count,
        percentage: otherBirds > 0 ? ((count / otherBirds) * 100).toFixed(1) : '0.0'
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredItems, otherBirds]);

  const today = format(new Date(), 'yyyy-MM-dd');

  const availableMonths = React.useMemo(() => {
    const monthSet = new Set<string>();
    const bounds = getSeasonStartEnd(activeSeason, settings);
    filteredItems.forEach(item => {
      if (item.date && item.date.length >= 7) {
        monthSet.add(item.date.slice(0, 7));
      }
    });
    huntingDays.forEach(hd => {
      if (
        hd.date &&
        hd.date.length >= 7 &&
        getSeasonKeyFromDate(hd.date) === activeSeason &&
        hd.date <= today &&
        hd.date <= bounds.end
      ) {
        monthSet.add(hd.date.slice(0, 7));
      }
    });
    if (monthSet.size === 0) {
      const fallbackRef = bounds.end < today ? bounds.end : today;
      monthSet.add(fallbackRef.slice(0, 7));
    }
    return Array.from(monthSet).sort((a, b) => a.localeCompare(b));
  }, [filteredItems, huntingDays, today, activeSeason, settings]);

  const latestHarvestMonth = React.useMemo(() => {
    const harvestMonths = filteredItems
      .map(i => (i.date && i.date.length >= 7 ? i.date.slice(0, 7) : ''))
      .filter(Boolean)
      .sort();
    return harvestMonths.length > 0
      ? harvestMonths[harvestMonths.length - 1]
      : availableMonths[availableMonths.length - 1];
  }, [filteredItems, availableMonths]);

  const activeMonth = selectedMonth ?? latestHarvestMonth;

  const formatMonthShort = (monthKey: string) => {
    try {
      const parsed = parseISO(`${monthKey}-01`);
      const str = format(parsed, 'MMM yy', { locale: it });
      return str.charAt(0).toUpperCase() + str.slice(1);
    } catch {
      return monthKey;
    }
  };

  const formatMonthFull = (monthKey: string) => {
    try {
      const parsed = parseISO(`${monthKey}-01`);
      const str = format(parsed, 'MMMM yyyy', { locale: it });
      return str.charAt(0).toUpperCase() + str.slice(1);
    } catch {
      return monthKey;
    }
  };

  const dailyChartData = React.useMemo(() => {
    const pickValue = (entry: { anatidi: number; altreSpecie: number; total: number }) =>
      dailyTrendView === 'tutte'
        ? entry.total
        : dailyTrendView === 'anatidi'
          ? entry.anatidi
          : entry.altreSpecie;

    // Monthly comparison bar chart ("Confronto Mesi") inside Vista Mese
    if (dailyViewMode === 'month' && activeMonth === 'all') {
      const monthMap = new Map<string, { key: string; anatidi: number; altreSpecie: number; total: number; daysSet: Set<string> }>();
      filteredItems.forEach(item => {
        if (!item.date || item.date.length < 7) return;
        const mKey = item.date.slice(0, 7);
        if (!monthMap.has(mKey)) {
          monthMap.set(mKey, { key: mKey, anatidi: 0, altreSpecie: 0, total: 0, daysSet: new Set() });
        }
        const entry = monthMap.get(mKey)!;
        if (isAnatide(item.species)) {
          entry.anatidi += item.count;
        } else {
          entry.altreSpecie += item.count;
        }
        entry.total += item.count;
        entry.daysSet.add(item.date);
      });

      const list = Array.from(monthMap.values()).map(m => ({
        date: m.key,
        formattedDate: formatMonthShort(m.key),
        fullDate: formatMonthFull(m.key),
        anatidi: m.anatidi,
        altreSpecie: m.altreSpecie,
        total: m.total,
        value: pickValue(m),
        daysCount: m.daysSet.size,
        order: 0
      }));

      return dailySortMode === 'top'
        ? list.filter(x => x.value > 0).sort((a, b) => b.value - a.value || b.date.localeCompare(a.date))
        : list.sort((a, b) => a.date.localeCompare(b.date));
    }

    // Aggregate by day of the week: Lun (1), Mer (3), Gio (4), Sab (6), Dom (0)
    // Filtered to activeMonth if dailyViewMode === 'month'
    const WEEKDAYS_META: Record<number, { short: string; full: string; order: number }> = {
      1: { short: 'Lun', full: 'Lunedì', order: 1 },
      2: { short: 'Mar', full: 'Martedì', order: 2 },
      3: { short: 'Mer', full: 'Mercoledì', order: 3 },
      4: { short: 'Gio', full: 'Giovedì', order: 4 },
      5: { short: 'Ven', full: 'Venerdì', order: 5 },
      6: { short: 'Sab', full: 'Sabato', order: 6 },
      0: { short: 'Dom', full: 'Domenica', order: 7 }
    };

    const weekdayMap = new Map<number, { anatidi: number; altreSpecie: number; total: number; datesSet: Set<string> }>();
    // Always initialize standard hunting weekdays (Lun, Mer, Gio, Sab, Dom)
    [1, 3, 4, 6, 0].forEach(wd => {
      weekdayMap.set(wd, { anatidi: 0, altreSpecie: 0, total: 0, datesSet: new Set() });
    });

    filteredItems.forEach(item => {
      if (!item.date) return;
      if (dailyViewMode === 'month' && activeMonth !== 'all' && !item.date.startsWith(activeMonth)) {
        return;
      }
      try {
        const parsed = parseISO(item.date);
        if (isNaN(parsed.getTime())) return;
        const wd = getDay(parsed);
        if (!weekdayMap.has(wd)) {
          weekdayMap.set(wd, { anatidi: 0, altreSpecie: 0, total: 0, datesSet: new Set() });
        }
        const entry = weekdayMap.get(wd)!;
        if (isAnatide(item.species)) {
          entry.anatidi += item.count;
        } else {
          entry.altreSpecie += item.count;
        }
        entry.total += item.count;
        entry.datesSet.add(item.date);
      } catch {
        // ignore invalid date
      }
    });

    const list = Array.from(weekdayMap.entries()).map(([wd, stats]) => {
      const meta = WEEKDAYS_META[wd] || { short: String(wd), full: String(wd), order: 99 };
      return {
        date: String(wd),
        formattedDate: meta.short,
        fullDate: meta.full,
        anatidi: stats.anatidi,
        altreSpecie: stats.altreSpecie,
        total: stats.total,
        value: pickValue(stats),
        daysCount: stats.datesSet.size,
        order: meta.order
      };
    });

    return dailySortMode === 'top'
      ? list.sort((a, b) => b.value - a.value || a.order - b.order)
      : list.sort((a, b) => a.order - b.order);
  }, [filteredItems, dailyTrendView, dailyViewMode, activeMonth, dailySortMode]);

  const maxDailyValue = React.useMemo(() => {
    return dailyChartData.reduce((max, item) => (item.value > max ? item.value : max), 0);
  }, [dailyChartData]);

  const bestDayInView = React.useMemo(() => {
    if (maxDailyValue <= 0) return null;
    return dailyChartData.find(d => d.value === maxDailyValue) || null;
  }, [dailyChartData, maxDailyValue]);

  const bestWeekdayOverall = React.useMemo(() => {
    const WEEKDAYS_FULL: Record<number, string> = {
      0: 'Domenica',
      1: 'Lunedì',
      2: 'Martedì',
      3: 'Mercoledì',
      4: 'Giovedì',
      5: 'Venerdì',
      6: 'Sabato'
    };
    const wdMap = new Map<number, { label: string; total: number; dates: Set<string> }>();
    filteredItems.forEach(item => {
      if (!item.date) return;
      try {
        const parsed = parseISO(item.date);
        if (isNaN(parsed.getTime())) return;
        const wd = getDay(parsed);
        const existing = wdMap.get(wd) || { label: WEEKDAYS_FULL[wd] || String(wd), total: 0, dates: new Set() };
        existing.total += item.count;
        existing.dates.add(item.date);
        wdMap.set(wd, existing);
      } catch {}
    });
    const sorted = Array.from(wdMap.values()).sort((a, b) => b.total - a.total);
    return sorted[0] || null;
  }, [filteredItems]);

  const bestDayOverall = React.useMemo(() => {
    if (dateGroups.length === 0) return null;
    return [...dateGroups].sort((a, b) => b.totalCount - a.totalCount || b.date.localeCompare(a.date))[0];
  }, [dateGroups]);

  const hunterChartData = React.useMemo(() => {
    const map = new Map<string, {
      uid: string;
      fullName: string;
      anatidi: number;
      altreSpecie: number;
      total: number;
      dates: Set<string>;
    }>();

    filteredItems.forEach(item => {
      const cleanName = (item.hunterName || '').trim();
      if (!item.hunterUid && !cleanName) return; // Omit historical records with no hunter name

      const key = item.hunterUid || cleanName;
      const userObj = users.find(u => u.uid === item.hunterUid);
      const displayName = userObj?.displayName || cleanName;
      if (!displayName) return;

      if (!map.has(key)) {
        map.set(key, {
          uid: key,
          fullName: displayName,
          anatidi: 0,
          altreSpecie: 0,
          total: 0,
          dates: new Set()
        });
      }
      const entry = map.get(key)!;
      if (isAnatide(item.species)) {
        entry.anatidi += item.count;
      } else {
        entry.altreSpecie += item.count;
      }
      entry.total += item.count;
      if (item.date) entry.dates.add(item.date);
    });

    const raw = Array.from(map.values()).map(h => {
      const value = hunterChartView === 'tutte'
        ? h.total
        : hunterChartView === 'anatidi'
          ? h.anatidi
          : h.altreSpecie;
      return {
        uid: h.uid,
        name: formatUserName(h.fullName),
        fullName: h.fullName,
        anatidi: h.anatidi,
        altreSpecie: h.altreSpecie,
        total: h.total,
        value,
        daysCount: h.dates.size
      };
    }).filter(h => h.value > 0);

    const categoryTotal = raw.reduce((sum, h) => sum + h.value, 0);

    return raw
      .map(h => ({
        ...h,
        percentage: categoryTotal > 0 ? ((h.value / categoryTotal) * 100).toFixed(1) : '0.0'
      }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  }, [filteredItems, users, hunterChartView]);

  const maxHunterValue = React.useMemo(() => {
    return hunterChartData.length > 0 ? hunterChartData[0].value : 0;
  }, [hunterChartData]);

  const topHunterOverall = React.useMemo(() => {
    const map = new Map<string, { fullName: string; total: number }>();
    filteredItems.forEach(item => {
      const cleanName = (item.hunterName || '').trim();
      if (!item.hunterUid && !cleanName) return;

      const key = item.hunterUid || cleanName;
      const userObj = users.find(u => u.uid === item.hunterUid);
      const displayName = userObj?.displayName || cleanName;
      if (!displayName) return;

      const existing = map.get(key) || { fullName: displayName, total: 0 };
      existing.total += item.count;
      map.set(key, existing);
    });
    const sorted = Array.from(map.values()).sort((a, b) => b.total - a.total);
    return sorted[0] || null;
  }, [filteredItems, users]);

  const fullScreenTrendData = React.useMemo(() => {
    const bounds = getSeasonStartEnd(activeSeason, settings);
    const effectiveEndStr = bounds.end < today ? bounds.end : today;
    const map = new Map<string, { date: string; anatidi: number; altreSpecie: number; total: number; huntersCount: number }>();

    const seasonHuntingDays = huntingDays.filter(d => getSeasonKeyFromDate(d.date) === activeSeason);
    const activityDates = [
      ...filteredItems.map(i => i.date),
      ...seasonHuntingDays.map(d => d.date)
    ].filter(d => d >= bounds.start && d <= effectiveEndStr).sort();

    const startDateStr = activeSeason !== currentSeasonLabel
      ? bounds.start
      : (activityDates.length > 0 ? activityDates[0] : bounds.start);

    if (startDateStr > effectiveEndStr && activityDates.length === 0) {
      return [];
    }

    try {
      const start = parseISO(startDateStr);
      const end = parseISO(effectiveEndStr);
      let current = start;

      while (current <= end) {
        const dateStr = format(current, 'yyyy-MM-dd');
        const dayOfWeek = getDay(current); // 0=Dom, 1=Lun, 2=Mar, 3=Mer, 4=Gio, 5=Ven, 6=Sab

        // In base alla legge venatoria, Martedì (2) e Venerdì (5) sono giornate di silenzio venatorio
        const isSilenceDay = dayOfWeek === 2 || dayOfWeek === 5;
        const isHuntingDay = !isSilenceDay;

        const assigned = getAssignedHuntersForDate(dateStr, seasonHuntingDays, users, settings);

        if (isHuntingDay || assigned.length > 0) {
          map.set(dateStr, {
            date: dateStr,
            anatidi: 0,
            altreSpecie: 0,
            total: 0,
            huntersCount: assigned.length
          });
        }

        current = addDays(current, 1);
      }
    } catch (e) {
      console.error("Error generating hunting days range:", e);
    }

    filteredItems.forEach(item => {
      if (item.date <= effectiveEndStr && item.date >= startDateStr) {
        if (!map.has(item.date)) {
          const assigned = getAssignedHuntersForDate(item.date, seasonHuntingDays, users, settings);
          map.set(item.date, {
            date: item.date,
            anatidi: 0,
            altreSpecie: 0,
            total: 0,
            huntersCount: assigned.length
          });
        }
        const entry = map.get(item.date)!;
        if (isAnatide(item.species)) {
          entry.anatidi += item.count;
        } else {
          entry.altreSpecie += item.count;
        }
        entry.total += item.count;
      }
    });

    return Array.from(map.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(item => ({
        ...item,
        formattedDate: formatWithWeekday(item.date)
      }));
  }, [filteredItems, huntingDays, users, settings, today, activeSeason, currentSeasonLabel]);

  const canManage = (item: Harvest) => {
    if (!profile) return false;
    return profile.role === 'admin' || (Boolean(item.hunterUid) && item.hunterUid === profile.uid);
  };

  const isMatchingSpecies = (itemSpecies: string, targetSpecies: string): boolean => {
    const s1 = canonicalizeSpecies(itemSpecies).toLowerCase();
    const s2 = canonicalizeSpecies(targetSpecies).toLowerCase();
    if (!s1 || !s2) return false;
    return s1 === s2;
  };

  const currentLimit = limits.find(l => isMatchingSpecies(l.species, formData.species));
  
  // Reference hunter for limit calculation:
  // In edit mode: the item's hunter
  // In add mode: first assigned hunter if available, otherwise current user
  const effectiveHunterUid = editingItem 
    ? (formData.hunterUid || editingItem.hunterUid)
    : (assignedHuntersForSelectedDate.length > 0 ? assignedHuntersForSelectedDate[0].uid : (profile?.uid || ''));

  const formSeasonKey = getSeasonKeyFromDate(formData.date);

  const dailyCount = items
    .filter(h =>
      h.date === formData.date &&
      Boolean(effectiveHunterUid) &&
      h.hunterUid === effectiveHunterUid &&
      isMatchingSpecies(h.species, formData.species) &&
      h.id !== editingItem?.id
    )
    .reduce((acc, h) => acc + h.count, 0);

  const seasonalCount = items
    .filter(h =>
      getSeasonKeyFromDate(h.date) === formSeasonKey &&
      Boolean(effectiveHunterUid) &&
      h.hunterUid === effectiveHunterUid &&
      isMatchingSpecies(h.species, formData.species) &&
      h.id !== editingItem?.id
    )
    .reduce((acc, h) => acc + h.count, 0);

  // Calculate projected counts for limit checking
  const validCount = formData.count ? (parseInt(formData.count, 10) || 0) : 0;
  
  // For new harvest distribution: calculate how much the effective hunter will actually receive
  const effectiveHunterIndex = assignedHuntersForSelectedDate.findIndex(h => h.uid === effectiveHunterUid);
  const numAssigned = assignedHuntersForSelectedDate.length;
  const projectedShareForEffectiveHunter = editingItem
    ? validCount
    : (numAssigned > 0
        ? Math.floor(validCount / numAssigned) + ((effectiveHunterIndex >= 0 && effectiveHunterIndex < (validCount % numAssigned)) ? 1 : 0)
        : validCount);

  const projectedDaily = dailyCount + projectedShareForEffectiveHunter;
  const projectedSeasonal = seasonalCount + projectedShareForEffectiveHunter;

  const isDailyLimitExceeded = currentLimit && currentLimit.dailyLimit > 0 && projectedDaily > currentLimit.dailyLimit;
  const isSeasonalLimitExceeded = currentLimit && currentLimit.seasonalLimit > 0 && projectedSeasonal > currentLimit.seasonalLimit;

  return (
    <div className="space-y-8 pb-24 sm:pb-12">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-serif text-lake-green">Catture & Abbattimenti</h1>
            {profile?.role === 'quotista' && activeSeason === currentSeasonLabel && (
              <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-0.5 rounded-full shadow-xs">
                Tue Giornate di Caccia
              </span>
            )}
          </div>
          <p className="text-slate-gray font-medium">
            {profile?.role === 'quotista' && activeSeason === currentSeasonLabel
              ? 'Registro del prelievo venatorio nelle tue giornate di caccia'
              : `Registro dettagliato del prelievo venatorio • Stagione ${activeSeason}`}
          </p>
        </div>

        {/* Season Selector & Confronto Stagioni (Admin & Soci only) */}
        {canViewPastSeasons && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 shadow-sm">
              <div className="flex items-center gap-1.5 px-2 text-[11px] font-black uppercase tracking-wider text-slate-400">
                <Calendar size={14} className="text-lake-green" />
                <span>Stagione</span>
              </div>
              {availableSeasons.map(season => {
                const isSelected = activeSeason === season;
                const isCurrent = season === currentSeasonLabel;
                return (
                  <button
                    key={season}
                    type="button"
                    onClick={() => handleSelectSeason(season)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5",
                      isSelected
                        ? "bg-lake-green text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    )}
                  >
                    <span>{season}</span>
                    {isCurrent && (
                      <span className={cn(
                        "text-[9px] font-black uppercase px-1.5 py-0.5 rounded",
                        isSelected ? "bg-white/20 text-white" : "bg-lake-green/10 text-lake-green"
                      )}>
                        Attuale
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <Link
              to="/confronto-stagioni"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-lake-green hover:bg-lake-green hover:text-white hover:border-lake-green transition-all shadow-sm whitespace-nowrap shrink-0"
            >
              <BarChart3 size={15} />
              <span>Confronto Stagioni</span>
            </Link>
          </div>
        )}
      </header>

      {/* Summary Stats & Charts */}
      <div className="space-y-6">
        {/* Top KPI Cards (3 columns) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          <div className="card-polish flex flex-col justify-between">
            <div>
              <span className="text-[0.65rem] font-bold text-slate-gray uppercase tracking-[0.2em] mb-2 block">Prelievo Totale</span>
              <div className="flex items-end gap-2">
                <p className="text-4xl font-black text-slate-900 tracking-tighter">{totalBirds}</p>
                <span className="text-xs font-bold text-slate-400 uppercase pb-1.5">Esemplari</span>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 bg-lake-green/10 px-2.5 py-1 rounded-md">
                <span className="text-sm leading-none" role="img" aria-label="Anatidi">🦆</span>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-lake-green block">Anatidi</span>
                  <span className="text-sm font-black text-slate-900 leading-tight">{anatidaeBirds}</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-md">
                <Target size={14} className="text-slate-500 shrink-0" />
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Altre Specie</span>
                  <span className="text-sm font-black text-slate-900 leading-tight">{otherBirds}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card-polish flex flex-col justify-between border-t-4 border-t-accent-gold">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[0.65rem] font-bold text-slate-gray uppercase tracking-[0.2em]">Giornata Migliore</span>
                <Trophy size={16} className="text-accent-gold" />
              </div>
              {bestWeekdayOverall ? (
                <>
                  <p className="text-xl sm:text-2xl font-black text-lake-green tracking-tight leading-tight">
                    {bestWeekdayOverall.label}
                  </p>
                  <p className="text-sm font-extrabold text-slate-700 mt-1">
                    {bestWeekdayOverall.total} {bestWeekdayOverall.total === 1 ? 'capo' : 'capi'} ({bestWeekdayOverall.dates.size} {bestWeekdayOverall.dates.size === 1 ? 'uscita' : 'uscite'})
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-400 italic">Nessuna giornata registrata</p>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">Data record</span>
              <span className="font-black text-slate-800 truncate">
                {bestDayOverall ? `${formatWithWeekday(bestDayOverall.date)} (${bestDayOverall.totalCount})` : `Media: ${averagePerDay}`}
              </span>
            </div>
          </div>

          <div className="card-polish flex flex-col justify-between border-t-4 border-t-lake-green">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[0.65rem] font-bold text-slate-gray uppercase tracking-[0.2em]">Cacciatore Top</span>
                <Trophy size={16} className="text-lake-green" />
              </div>
              {topHunterOverall ? (
                <>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight truncate">
                    {formatUserName(topHunterOverall.fullName)}
                  </p>
                  <p className="text-sm font-extrabold text-lake-green mt-1">
                    {topHunterOverall.total} {topHunterOverall.total === 1 ? 'cattura totale' : 'catture totali'}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-400 italic">
                  {filteredItems.length > 0 ? 'Nomi cacciatori non registrati' : 'Nessun dato disponibile'}
                </p>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Specie più abbattuta</span>
              <span className="font-black text-slate-800 truncate max-w-[140px]">{dominantSpecies}</span>
            </div>
          </div>
        </div>

        {/* Chart 1: Catture per Giornata della Settimana + Pulsante Vista Mese */}
        <div className="card-polish flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Calendar size={18} className="text-lake-green" />
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
                  Catture per Giornata della Settimana
                </h3>
                {bestDayInView && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
                    <Trophy size={11} className="text-amber-600" />
                    Migliore: {bestDayInView.fullDate} ({bestDayInView.value} capi)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                {dailyViewMode === 'month'
                  ? (activeMonth === 'all'
                      ? 'Confronto totale delle catture mese per mese nella stagione'
                      : `Giornate della settimana (Lun, Mer, Gio, Sab, Dom) nel mese di ${formatMonthFull(activeMonth)}`)
                  : 'Confronto tra Lunedì, Mercoledì, Giovedì, Sabato e Domenica su tutta la stagione (oro = giornata migliore)'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Vista Mese Toggle Button */}
              <button
                type="button"
                onClick={() => setDailyViewMode(prev => prev === 'days' ? 'month' : 'days')}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all border cursor-pointer shadow-2xs",
                  dailyViewMode === 'month'
                    ? "bg-accent-gold text-lake-green border-accent-gold shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:border-lake-green hover:text-lake-green"
                )}
              >
                <Calendar size={13} />
                <span>Vista Mese</span>
              </button>

              {/* Sort Toggle: Settimana vs Top */}
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setDailySortMode('date')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    dailySortMode === 'date' ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  {dailyViewMode === 'month' && activeMonth === 'all' ? 'Cronologico' : 'Settimana'}
                </button>
                <button
                  type="button"
                  onClick={() => setDailySortMode('top')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    dailySortMode === 'top' ? "bg-amber-500 text-white shadow-xs" : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  🏆 Classifica
                </button>
              </div>

              {/* Species Filter Switcher */}
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setDailyTrendView('tutte')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    dailyTrendView === 'tutte' ? "bg-lake-green text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Tutte
                </button>
                <button
                  type="button"
                  onClick={() => setDailyTrendView('anatidi')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    dailyTrendView === 'anatidi' ? "bg-lake-green text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  🦆 Anatidi
                </button>
                <button
                  type="button"
                  onClick={() => setDailyTrendView('altre')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    dailyTrendView === 'altre' ? "bg-slate-700 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  🎯 Altre
                </button>
              </div>

              {/* Full Screen Chart Button */}
              <button
                type="button"
                onClick={() => setShowDailyChartModal(true)}
                title={`Visualizza grafico a schermo intero della stagione ${seasonLabel}`}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition-all border bg-white border-slate-200 text-slate-600 hover:border-lake-green hover:text-lake-green cursor-pointer"
              >
                <Maximize size={12} className="text-slate-400" />
                <span>Dettaglio Stagione</span>
              </button>
            </div>
          </div>

          {/* Month Picker Sub-bar when Vista Mese is active */}
          {dailyViewMode === 'month' && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-lg p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {availableMonths.map(mKey => (
                  <button
                    key={mKey}
                    type="button"
                    onClick={() => setSelectedMonth(mKey)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer",
                      activeMonth === mKey
                        ? "bg-accent-gold text-lake-green font-black shadow-xs"
                        : "bg-white text-slate-600 border border-slate-200 hover:border-lake-green"
                    )}
                  >
                    {formatMonthShort(mKey)}
                  </button>
                ))}
                <div className="h-4 w-px bg-slate-200 mx-0.5 hidden sm:block" />
                <button
                  type="button"
                  onClick={() => setSelectedMonth('all')}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer",
                    activeMonth === 'all'
                      ? "bg-lake-green text-white shadow-xs"
                      : "bg-white text-slate-600 border border-slate-200 hover:border-lake-green"
                  )}
                >
                  Confronto Mesi
                </button>
              </div>
              <span className="text-[11px] font-black text-lake-green px-2">
                Totale vista: {dailyChartData.reduce((s, d) => s + d.value, 0)} capi
              </span>
            </div>
          )}

          <div className="h-64 sm:h-72 w-full">
            {dailyChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
                Nessun abbattimento registrato per questa selezione
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData} margin={{ top: 24, right: 12, left: -18, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="formattedDate"
                    tick={{ fontSize: 12, fill: '#334155', fontWeight: 700 }}
                    interval={0}
                    height={32}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(45, 90, 63, 0.06)' }}
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px', boxShadow: '0 8px 20px rgba(0,0,0,0.08)' }}
                    formatter={(_value: any, _name: any, item: any) => {
                      const p = item?.payload;
                      if (!p) return ['0 capi', 'Catture'];
                      const avgStr = p.daysCount > 0 ? ` • media ${(p.value / p.daysCount).toFixed(1)}/uscita su ${p.daysCount}` : '';
                      return [
                        `${p.value} capi (🦆 ${p.anatidi} Anatidi • 🎯 ${p.altreSpecie} Altre${avgStr})`,
                        dailyViewMode === 'month' && activeMonth === 'all' ? 'Totale Mese' : 'Totale Giornata'
                      ];
                    }}
                    labelFormatter={(_label, payload) => {
                      const full = payload?.[0]?.payload?.fullDate;
                      return full || _label;
                    }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={64}>
                    {dailyChartData.map((entry, index) => {
                      const isRecord = maxDailyValue > 0 && entry.value === maxDailyValue;
                      const defaultColor = dailyTrendView === 'altre' ? '#64748b' : '#2d5a3f';
                      return (
                        <Cell
                          key={`cell-day-${entry.date}-${index}`}
                          fill={isRecord ? '#c9a227' : defaultColor}
                        />
                      );
                    })}
                    <LabelList
                      dataKey="value"
                      position="top"
                      formatter={(val: any) => (Number(val) > 0 ? val : '0')}
                      style={{ fontSize: '12px', fill: '#1e293b', fontWeight: 'bold' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Chart 2: Catture per Cacciatore */}
        <div className="card-polish flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Users size={18} className="text-lake-green" />
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
                  Catture per Cacciatore
                </h3>
                {hunterChartData.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
                    <Trophy size={11} className="text-amber-600" />
                    Top: {hunterChartData[0].name} ({hunterChartData[0].value} capi)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                Classifica dei cacciatori ordinata dal maggior numero di catture (colonna oro = #1)
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setHunterChartView('tutte')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    hunterChartView === 'tutte' ? "bg-lake-green text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Tutte
                </button>
                <button
                  type="button"
                  onClick={() => setHunterChartView('anatidi')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    hunterChartView === 'anatidi' ? "bg-lake-green text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  🦆 Anatidi
                </button>
                <button
                  type="button"
                  onClick={() => setHunterChartView('altre')}
                  className={cn(
                    "px-2.5 py-1 rounded transition-all cursor-pointer",
                    hunterChartView === 'altre' ? "bg-slate-700 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  🎯 Altre
                </button>
              </div>
            </div>
          </div>

          <div className="h-68 sm:h-72 w-full">
            {hunterChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs italic text-center px-4">
                {filteredItems.length > 0
                  ? `Dati sui singoli cacciatori non disponibili per la stagione ${activeSeason}`
                  : 'Nessuna cattura registrata per questa selezione'}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hunterChartData} margin={{ top: 22, right: 12, left: -18, bottom: 32 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#334155', fontWeight: 700 }}
                    angle={hunterChartData.length > 5 ? -28 : 0}
                    textAnchor={hunterChartData.length > 5 ? 'end' : 'middle'}
                    interval={0}
                    height={hunterChartData.length > 5 ? 55 : 32}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(45, 90, 63, 0.06)' }}
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px', boxShadow: '0 8px 20px rgba(0,0,0,0.08)' }}
                    formatter={(_value: any, _name: any, item: any) => {
                      const p = item?.payload;
                      if (!p) return ['0 capi', 'Catture'];
                      return [
                        `${p.value} capi (${p.percentage}% • 🦆 ${p.anatidi} / 🎯 ${p.altreSpecie} in ${p.daysCount} giorn.)`,
                        'Catture'
                      ];
                    }}
                    labelFormatter={(_label, payload) => {
                      const full = payload?.[0]?.payload?.fullName;
                      return full || _label;
                    }}
                  />
                  <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={52}>
                    {hunterChartData.map((entry, index) => {
                      const isLeader = maxHunterValue > 0 && entry.value === maxHunterValue;
                      const defaultColor = hunterChartView === 'altre' ? '#64748b' : '#2d5a3f';
                      return (
                        <Cell
                          key={`cell-hunter-${entry.uid}-${index}`}
                          fill={isLeader ? '#c9a227' : defaultColor}
                        />
                      );
                    })}
                    <LabelList
                      dataKey="value"
                      position="top"
                      style={{ fontSize: '11px', fill: '#1e293b', fontWeight: 'bold' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Charts Section: Anatids vs Other Species */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Anatidi Chart */}
          <div className="card-polish">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="text-lg" role="img" aria-label="Anatidi">🦆</span>
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Prelievo Anatidi per Specie</h3>
              </div>
              <span className="text-xs font-bold text-lake-green bg-lake-green/10 px-2.5 py-1 rounded-full">
                Tot: {anatidaeBirds} capi
              </span>
            </div>
            <div className="h-68 w-full">
              {anatidaeChartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
                  Nessun anatide registrato
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={anatidaeChartData} margin={{ top: 22, right: 10, left: -20, bottom: 25 }}>
                    <XAxis dataKey="species" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                      formatter={(value: any, name: any, item: any) => [`${value} capi (${item.payload.percentage}%)`, 'Prelievo']}
                    />
                    <Bar dataKey="count" fill="#2d5a3f" radius={[4, 4, 0, 0]}>
                      <LabelList 
                        dataKey="percentage" 
                        position="top" 
                        formatter={(val: any) => `${val}%`} 
                        style={{ fontSize: '10px', fill: '#2d5a3f', fontWeight: 'bold' }} 
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Other Species Chart */}
          <div className="card-polish">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Target size={18} className="text-slate-600" />
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Prelievo Altre Specie</h3>
              </div>
              <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full">
                Tot: {otherBirds} capi
              </span>
            </div>
            <div className="h-68 w-full">
              {otherChartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
                  Nessuna altra specie registrata
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={otherChartData} margin={{ top: 22, right: 10, left: -20, bottom: 25 }}>
                    <XAxis dataKey="species" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                      formatter={(value: any, name: any, item: any) => [`${value} capi (${item.payload.percentage}%)`, 'Prelievo']}
                    />
                    <Bar dataKey="count" fill="#64748b" radius={[4, 4, 0, 0]}>
                      <LabelList 
                        dataKey="percentage" 
                        position="top" 
                        formatter={(val: any) => `${val}%`} 
                        style={{ fontSize: '10px', fill: '#475569', fontWeight: 'bold' }} 
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Floating Action Button */}
      <button
        onClick={handleOpenAdd}
        className="fixed bottom-6 right-6 w-14 h-14 bg-accent-gold text-lake-green rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-40 border-4 border-white"
      >
        <Plus size={32} />
      </button>

      {/* Modal Tool (Add/Edit) */}
      <AnimatePresence>
        {showModal && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-lake-green/90 backdrop-blur-md"
            onClick={() => setShowModal(false)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-lg p-6 sm:p-8 max-w-xl w-full shadow-2xl border-t-8 border-accent-gold relative my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => setShowModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-lake-green transition-colors"
              >
                <X size={24} />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="bg-off-white p-3 rounded border border-slate-100 text-lake-green">
                  <Target size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-serif text-lake-green leading-none mb-1">
                    {editingItem ? 'Modifica Registrazione' : 'Registra Cattura'}
                  </h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                    {editingItem ? 'Modifica i dati dell\'abbattimento' : 'Inserisci i dati dell\'abbattimento odierno'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Data</label>
                    <input 
                      type="date"
                      required
                      value={formData.date}
                      onChange={e => setFormData({ ...formData, date: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Numero Capi</label>
                    <input 
                      type="number"
                      min="1"
                      required
                      value={formData.count}
                      onChange={e => setFormData({ ...formData, count: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      placeholder="Es. 1, 2..."
                    />
                  </div>
                </div>
                
                {/* Limit Warnings */}
                {currentLimit && (
                  <div className={cn(
                    "p-3 rounded-lg flex gap-3 items-center transition-colors border",
                    (isDailyLimitExceeded || isSeasonalLimitExceeded) 
                      ? "bg-rose-50 border-rose-200 text-rose-800" 
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}>
                    {(isDailyLimitExceeded || isSeasonalLimitExceeded) ? (
                      <ShieldAlert size={20} className="shrink-0 text-rose-600" />
                    ) : (
                      <Target size={20} className="shrink-0 text-slate-400" />
                    )}
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-[10px] font-black uppercase tracking-widest leading-none">Status Carniere Regionale</p>
                        {currentLimit.dailyLimit > 0 && (
                          <span className="text-[9px] font-black bg-white/50 px-1.5 py-0.5 rounded border border-black/5">
                            Max: {currentLimit.dailyLimit} G / {currentLimit.seasonalLimit || '∞'} S
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold leading-tight">
                        {isDailyLimitExceeded 
                          ? `ATTENZIONE: Con questo inserimento si supera il limite giornaliero (${currentLimit.dailyLimit}) per ${currentLimit.species}.` 
                          : isSeasonalLimitExceeded 
                          ? `ATTENZIONE: Con questo inserimento si supera il limite stagionale (${currentLimit.seasonalLimit}) per ${currentLimit.species}.`
                          : (
                            <span>
                              Capi già abbattuti oggi: <span className="font-black text-slate-800">{dailyCount}</span>
                              {currentLimit.dailyLimit > 0 && <span> / {currentLimit.dailyLimit}</span>}
                              {validCount > 0 && (
                                <span className="text-lake-green ml-1">
                                  (+{projectedShareForEffectiveHunter} proposti &rarr; tot. {projectedDaily}{currentLimit.dailyLimit > 0 ? `/${currentLimit.dailyLimit}` : ''})
                                </span>
                              )}
                            </span>
                          )}
                      </p>
                      {currentLimit.notes && (
                        <p className="text-[9px] mt-1 opacity-60 italic">{currentLimit.notes}</p>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2 relative">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Specie</label>
                  <div className="relative">
                    <input 
                      required
                      autoComplete="off"
                      name="species_choice"
                      placeholder="Cerca o seleziona specie..."
                      value={formData.species}
                      onChange={e => {
                        setFormData({ ...formData, species: e.target.value });
                        setShowSpeciesList(true);
                      }}
                      onFocus={() => setShowSpeciesList(true)}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                    />
                    <button 
                      type="button"
                      onClick={() => setShowSpeciesList(!showSpeciesList)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    >
                      <ChevronDown size={16} className={cn("transition-transform", showSpeciesList && "rotate-180")} />
                    </button>
                  </div>

                  {showSpeciesList && (
                    <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded shadow-xl max-h-48 overflow-y-auto py-1">
                      {availableSpecies.filter(s => 
                        s.toLowerCase().includes(formData.species.toLowerCase().trim())
                      ).map(s => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => {
                            setFormData({ ...formData, species: canonicalizeSpecies(s) });
                            setShowSpeciesList(false);
                          }}
                          className="w-full text-left px-4 py-2 text-sm font-bold text-slate-gray hover:bg-lake-green hover:text-white transition-colors"
                        >
                          {s}
                        </button>
                      ))}
                      {profile?.role === 'admin' && formData.species && !availableSpecies.includes(formData.species) && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormData({ ...formData, species: canonicalizeSpecies(formData.species) });
                            setShowSpeciesList(false);
                          }}
                          className="w-full text-left px-4 py-2 text-sm font-black text-lake-green hover:bg-slate-50 transition-colors border-t border-slate-100 italic"
                        >
                          Usa nuovo: "{canonicalizeSpecies(formData.species)}"
                        </button>
                      )}
                      {availableSpecies.filter(s => 
                        s.toLowerCase().includes(formData.species.toLowerCase().trim())
                      ).length === 0 && profile?.role !== 'admin' && (
                        <div className="px-4 py-2 text-xs text-slate-400 italic">Nessun risultato</div>
                      )}
                    </div>
                  )}
                  {profile?.role !== 'admin' && formData.species && !availableSpecies.includes(formData.species) && (
                    <p className="text-[10px] font-bold text-rose-500 italic mt-1">
                      * Devi selezionare una specie dalla lista ufficiale
                    </p>
                  )}
                </div>

                {/* Assigned Hunters & Auto Distribution Info */}
                <div className="p-3.5 rounded-lg border bg-slate-50 border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Users size={16} className="text-lake-green" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-600">
                        Cacciatori Presenti ({assignedHuntersForSelectedDate.length})
                      </span>
                    </div>
                    {canUserInsertForSelectedDate ? (
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                        {profile?.role === 'admin' ? 'Autorizzato (Admin)' : 'Autorizzato (In Turno)'}
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded">
                        Non in turno
                      </span>
                    )}
                  </div>

                  {assignedHuntersForSelectedDate.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {assignedHuntersForSelectedDate.map((hunter, idx) => {
                          const numHunters = assignedHuntersForSelectedDate.length;
                          const base = Math.floor(validCount / numHunters);
                          const rem = validCount % numHunters;
                          const assignedCount = base + (idx < rem ? 1 : 0);

                          return (
                            <span 
                              key={hunter.uid}
                              className={cn(
                                "text-xs font-semibold px-2.5 py-1 rounded-md border inline-flex items-center gap-1.5",
                                hunter.uid === profile?.uid 
                                  ? "bg-lake-green/10 border-lake-green/30 text-lake-green font-bold" 
                                  : "bg-white border-slate-200 text-slate-700"
                              )}
                            >
                              <span>{formatUserName(hunter.displayName)}</span>
                              {validCount > 0 && !editingItem && (
                                <span className={cn(
                                  "text-[10px] px-1.5 py-0.2 rounded font-black",
                                  assignedCount > 0 ? "bg-accent-gold/25 text-slate-900" : "bg-slate-100 text-slate-400"
                                )}>
                                  +{assignedCount}
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>

                      {!editingItem && validCount > 0 && (
                        <p className="text-[10px] text-slate-500 italic pt-1">
                          Ripartizione automatica: {assignedHuntersForSelectedDate.length > 1 
                            ? (validCount % assignedHuntersForSelectedDate.length !== 0 
                                ? `Suddivisione con resto: ${Math.floor(validCount / assignedHuntersForSelectedDate.length) + 1} capi ai primi ${validCount % assignedHuntersForSelectedDate.length} cacciatori, ${Math.floor(validCount / assignedHuntersForSelectedDate.length)} ai restanti.` 
                                : `Divisi equamente (${Math.floor(validCount / assignedHuntersForSelectedDate.length)} per cacciatore).`)
                            : `Assegnati a ${formatUserName(assignedHuntersForSelectedDate[0].displayName)}.`}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 italic">
                      Nessun cacciatore assegnato a questa data nel calendario venatorio.
                      {profile?.role === 'admin' ? ' (In qualità di Admin, i capi registrati verranno intestati al tuo account).' : ''}
                    </div>
                  )}

                  {!canUserInsertForSelectedDate && (
                    <div className="mt-2.5 p-2 bg-rose-50 border border-rose-200 rounded text-xs text-rose-700 font-bold flex items-center gap-2">
                      <ShieldAlert size={16} className="shrink-0 text-rose-600" />
                      <span>Solo i cacciatori assegnati a questa data o l'Admin possono registrare abbattimenti.</span>
                    </div>
                  )}
                </div>

                <div className="flex gap-4 pt-2">
                  <button 
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="flex-1 py-3 px-6 rounded bg-slate-100 text-slate-500 font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                  >
                    Annulla
                  </button>
                  <button 
                    type="submit"
                    disabled={!canUserInsertForSelectedDate}
                    className={cn(
                      "flex-1 py-3 px-6 rounded font-black text-xs uppercase tracking-widest transition-all shadow-lg active:scale-95",
                      canUserInsertForSelectedDate 
                        ? "bg-accent-gold text-lake-green hover:bg-opacity-90 cursor-pointer" 
                        : "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none active:scale-100"
                    )}
                  >
                    {editingItem ? 'Salva Modifiche' : 'Registra Abbattimento'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {showDeleteConfirm && itemToDelete && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-rose-950/50 backdrop-blur-md"
            onClick={() => setShowDeleteConfirm(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-lg p-6 sm:p-8 max-w-sm w-full shadow-2xl border-t-8 border-rose-600 relative my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-xl font-serif text-slate-900 mb-2">Conferma Eliminazione</h3>
              <p className="text-sm text-slate-500 mb-6">
                Sei sicuro di voler eliminare questa registrazione? L'azione non può essere annullata.
              </p>
              <div className="flex gap-4">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-3 px-6 rounded bg-slate-100 text-slate-500 font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                >
                  Annulla
                </button>
                <button
                  onClick={handleDelete}
                  className="flex-1 py-3 px-6 rounded bg-rose-600 text-white font-black text-xs uppercase tracking-widest hover:bg-rose-700 transition-all shadow-lg active:scale-95"
                >
                  Elimina
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtra per specie, cacciatore o data (es. Germano, 2026-09)..."
            className="w-full pl-10 pr-9 py-2 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm font-semibold text-slate-gray placeholder:text-slate-400 focus:outline-none focus:border-lake-green shadow-sm"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="text-xs font-bold text-slate-400 self-end sm:self-center">
          {dateGroups.length} {dateGroups.length === 1 ? 'giornata registrata' : 'giornate registrate'}
        </div>
      </div>

      {/* Grouped Harvest List: Date -> Species -> Hunters */}
      <section className="space-y-4">
        {loading ? (
          <div className="card-polish text-center py-12 text-slate-400 font-medium italic">
            Caricamento registro catture...
          </div>
        ) : dateGroups.length === 0 ? (
          <div className="card-polish text-center py-12 text-slate-400 font-medium italic">
            {profile?.role === 'quotista' 
              ? "Nessun abbattimento registrato nelle tue giornate di caccia" 
              : "Nessun abbattimento trovato"}
          </div>
        ) : (
          dateGroups.map((dateGroup) => {
            const isDateExpanded = Boolean(expandedDates[dateGroup.date]);

            return (
              <div 
                key={dateGroup.date}
                className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden"
              >
                {/* Date Header (Clickable accordion header) */}
                <button
                  type="button"
                  onClick={() => toggleDateExpand(dateGroup.date)}
                  className={cn(
                    "w-full bg-slate-50/90 px-4 sm:px-6 py-3.5 border-b flex items-center justify-between text-left transition-colors hover:bg-slate-100/80",
                    isDateExpanded ? "border-slate-200/70 bg-slate-100/60" : "border-transparent"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      "w-6 h-6 rounded-full flex items-center justify-center transition-transform",
                      isDateExpanded ? "bg-lake-green text-white rotate-90" : "bg-slate-200 text-slate-600"
                    )}>
                      <ChevronRight size={14} />
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="bg-lake-green/10 text-lake-green p-1.5 rounded-md">
                        <Calendar size={16} />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 capitalize">
                          {safeFormatDate(dateGroup.date, 'EEEE d MMMM yyyy', { locale: it })}
                        </h3>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {dateGroup.speciesGroups.length} {dateGroup.speciesGroups.length === 1 ? 'specie prelevata' : 'specie prelevate'} • Clicca per {isDateExpanded ? 'chiudere' : 'aprire'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-2">
                        Totale Giornata:
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-lake-green text-white font-black text-xs sm:text-sm">
                        {dateGroup.totalCount} {dateGroup.totalCount === 1 ? 'capo' : 'capi'}
                      </span>
                    </div>
                  </div>
                </button>

                {/* Species list within Date (Accordion Body) */}
                <AnimatePresence>
                  {isDateExpanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden divide-y divide-slate-100"
                    >
                      {dateGroup.speciesGroups.map((speciesGroup) => {
                        const groupKey = `${dateGroup.date}_${speciesGroup.species}`;
                        const isExpanded = Boolean(expandedSpecies[groupKey]);

                        return (
                          <div key={groupKey} className="transition-colors">
                            {/* Species Row (Clickable accordion header) */}
                            <button
                              type="button"
                              onClick={() => toggleSpeciesExpand(groupKey)}
                              className={cn(
                                "w-full px-4 sm:px-6 py-3.5 flex items-center justify-between text-left transition-colors hover:bg-slate-50/80",
                                isExpanded ? "bg-lake-green/[0.03]" : ""
                              )}
                            >
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-6 h-6 rounded-full flex items-center justify-center transition-transform",
                                  isExpanded ? "bg-lake-green text-white rotate-90" : "bg-slate-100 text-slate-500"
                                )}>
                                  <ChevronRight size={14} />
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <Target size={14} className="text-lake-green opacity-70" />
                                    <span className="text-sm sm:text-base font-bold text-lake-green">
                                      {speciesGroup.species}
                                    </span>
                                  </div>
                                  <span className="text-[11px] font-semibold text-slate-400 ml-5.5">
                                    {speciesGroup.items.some(i => i.hunterName || i.hunterUid)
                                      ? `${speciesGroup.items.length} ${speciesGroup.items.length === 1 ? 'cacciatore coinvolto' : 'cacciatori coinvolti'} • Clicca per visualizzare`
                                      : 'Riepilogo di giornata • Clicca per visualizzare'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-3">
                                <div className="text-right">
                                  <span className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                                    {speciesGroup.totalCount}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1">
                                    {speciesGroup.totalCount === 1 ? 'capo' : 'capi'}
                                  </span>
                                </div>
                              </div>
                            </button>

                            {/* Hunters Breakdown (Accordion Body) */}
                            <AnimatePresence>
                              {isExpanded && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  className="overflow-hidden bg-slate-50/50 border-t border-slate-100 px-4 sm:px-6 py-3"
                                >
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left">
                                      <thead>
                                        <tr className="text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-200/60 pb-1">
                                          <th className="py-1.5 pl-2">Cacciatore</th>
                                          <th className="py-1.5 px-3 text-center">Specie</th>
                                          <th className="py-1.5 pr-2 text-right">Catture Assegnate</th>
                                          <th className="py-1.5 pr-2 text-right w-20">Azioni</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {speciesGroup.items.map((item) => {
                                          const hasHunterName = Boolean(item.hunterName && item.hunterName.trim());
                                          return (
                                            <tr 
                                              key={item.id}
                                              id={`harvest-${item.id}`}
                                              className={cn(
                                                "hover:bg-white/80 transition-colors",
                                                item.mergedSourceIds.includes(highlightId || '') ? "bg-lake-green/10" : ""
                                              )}
                                            >
                                              <td className="py-2.5 pl-2 font-bold text-xs sm:text-sm text-slate-800 flex items-center gap-2">
                                                <div className="w-6 h-6 rounded-full bg-slate-200/80 text-slate-600 flex items-center justify-center text-[10px] font-bold shrink-0">
                                                  {hasHunterName ? item.hunterName.trim().charAt(0).toUpperCase() : <User size={12} />}
                                                </div>
                                                <span className={hasHunterName ? undefined : "text-slate-400 italic font-medium"}>
                                                  {hasHunterName ? formatUserName(item.hunterName) : 'Non specificato'}
                                                </span>
                                                {item.hunterUid && profile?.uid === item.hunterUid && (
                                                  <span className="text-[9px] font-extrabold uppercase tracking-wider text-lake-green bg-lake-green/10 px-1.5 py-0.5 rounded">
                                                    Tu
                                                  </span>
                                                )}
                                              </td>
                                            <td className="py-2.5 px-3 text-center text-xs font-semibold text-slate-500">
                                              {item.species}
                                            </td>
                                            <td className="py-2.5 pr-2 text-right font-black text-sm sm:text-base text-slate-900">
                                              {item.count} <span className="text-[10px] font-bold text-slate-400">{item.count === 1 ? 'capo' : 'capi'}</span>
                                            </td>
                                              <td className="py-2.5 pr-2 text-right whitespace-nowrap">
                                                {canManage(item) ? (
                                                  <div className="flex items-center justify-end gap-1">
                                                    <button 
                                                      onClick={() => handleOpenEdit(item)}
                                                      className="p-1 rounded hover:bg-slate-200/60 text-slate-400 hover:text-lake-green transition-colors"
                                                      title="Modifica quota"
                                                      aria-label="Modifica"
                                                    >
                                                      <Edit2 size={13} />
                                                    </button>
                                                    <button 
                                                      onClick={() => {
                                                        setItemToDelete(item);
                                                        setDeleteSourceIds(item.mergedSourceIds);
                                                        setShowDeleteConfirm(true);
                                                      }}
                                                      className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-colors"
                                                      title="Elimina"
                                                      aria-label="Elimina"
                                                    >
                                                      <Trash2 size={13} />
                                                    </button>
                                                  </div>
                                                ) : (
                                                  <span className="text-[10px] text-slate-300 italic">—</span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        )}
      </section>

      {/* Full Screen Daily Trend Modal */}
      <AnimatePresence>
        {showDailyChartModal && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-hidden flex items-center justify-center bg-slate-900/95 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full h-full md:w-[95vw] md:h-[90vh] bg-white md:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="p-4 md:p-6 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-serif text-lake-green">Andamento Stagionale</h3>
                    <span className="text-[10px] font-bold text-lake-green bg-lake-green/10 px-2 py-0.5 rounded border border-lake-green/20">
                      Stagione {seasonLabel}
                    </span>
                  </div>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Tutti i giorni di caccia conclusi
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  {/* View Switcher in Modal */}
                  <div className="hidden sm:flex items-center gap-1 bg-slate-100 p-0.5 rounded text-[10px] font-bold">
                    <button
                      onClick={() => setDailyTrendView('tutte')}
                      className={cn(
                        "px-3 py-1 rounded transition-all",
                        dailyTrendView === 'tutte' ? "bg-lake-green text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      Tutte
                    </button>
                    <button
                      onClick={() => setDailyTrendView('anatidi')}
                      className={cn(
                        "px-3 py-1 rounded transition-all",
                        dailyTrendView === 'anatidi' ? "bg-lake-green text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      🦆 Anatidi
                    </button>
                    <button
                      onClick={() => setDailyTrendView('altre')}
                      className={cn(
                        "px-3 py-1 rounded transition-all",
                        dailyTrendView === 'altre' ? "bg-slate-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      🎯 Altre
                    </button>
                  </div>

                  <button 
                    onClick={() => setShowDailyChartModal(false)}
                    className="p-2 text-slate-400 hover:text-lake-green transition-colors bg-slate-50 rounded-full"
                  >
                    <X size={24} />
                  </button>
                </div>
              </div>

              {/* Mobile View Switcher */}
              <div className="sm:hidden p-4 border-b border-slate-50 flex justify-center">
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded text-xs font-bold w-full">
                  <button
                    onClick={() => setDailyTrendView('tutte')}
                    className={cn(
                      "flex-1 py-2 rounded transition-all",
                      dailyTrendView === 'tutte' ? "bg-lake-green text-white shadow-sm" : "text-slate-600"
                    )}
                  >
                    Tutte
                  </button>
                  <button
                    onClick={() => setDailyTrendView('anatidi')}
                    className={cn(
                      "flex-1 py-2 rounded transition-all",
                      dailyTrendView === 'anatidi' ? "bg-lake-green text-white shadow-sm" : "text-slate-600"
                    )}
                  >
                    🦆 Anatidi
                  </button>
                  <button
                    onClick={() => setDailyTrendView('altre')}
                    className={cn(
                      "flex-1 py-2 rounded transition-all",
                      dailyTrendView === 'altre' ? "bg-slate-700 text-white shadow-sm" : "text-slate-600"
                    )}
                  >
                    🎯 Altre
                  </button>
                </div>
              </div>

              {/* Modal Body / Chart */}
              <div className="flex-1 p-4 md:p-8 overflow-hidden min-h-0">
                {fullScreenTrendData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-slate-400 italic">
                    Nessun dato disponibile per il periodo concluso
                  </div>
                ) : (
                  <div className="h-full w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={fullScreenTrendData} margin={{ top: 20, right: 20, left: 0, bottom: 75 }}>
                        <XAxis 
                          dataKey="formattedDate" 
                          interval={0}
                          tick={(tickProps: any) => {
                            const { x, y, payload } = tickProps;
                            const entry = fullScreenTrendData[payload?.index] || fullScreenTrendData.find(d => d.formattedDate === payload?.value);
                            const isNoHunter = Boolean(entry && entry.huntersCount === 0 && entry.total === 0);
                            return (
                              <g transform={`translate(${x},${y})`}>
                                <text
                                  x={0}
                                  y={0}
                                  dy={12}
                                  textAnchor="end"
                                  fill={isNoHunter ? '#dc2626' : '#64748b'}
                                  fontSize={11}
                                  fontWeight={isNoHunter ? 800 : 700}
                                  transform="rotate(-45)"
                                >
                                  {payload?.value}
                                </text>
                              </g>
                            );
                          }}
                        />
                        <YAxis 
                          tick={{ fontSize: 12, fill: '#64748b' }} 
                          allowDecimals={false}
                          label={{ value: 'Capi Abbattuti', angle: -90, position: 'insideLeft', offset: 10, style: { textAnchor: 'middle', fontSize: 12, fill: '#94a3b8', fontWeight: 'bold' } }}
                        />
                        <Tooltip 
                          cursor={{ fill: 'rgba(45, 90, 63, 0.05)' }}
                          contentStyle={{ 
                            backgroundColor: '#fff', 
                            borderRadius: '12px', 
                            border: 'none', 
                            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                            fontSize: '13px' 
                          }}
                          formatter={(value: any, _name: any, item: any) => {
                            const hunters = item?.payload?.huntersCount ?? 0;
                            const totalDay = item?.payload?.total ?? 0;
                            const note = hunters === 0 && totalDay === 0
                              ? ' (Nessun cacciatore — non si è cacciato)'
                              : value === 0
                                ? ` (${hunters} presenz${hunters === 1 ? 'a' : 'e'})`
                                : '';
                            return [
                              `${value} esemplari${note}`, 
                              dailyTrendView === 'tutte' ? 'Totale Catture' : dailyTrendView === 'anatidi' ? '🦆 Anatidi' : '🎯 Altre Specie'
                            ];
                          }}
                          labelFormatter={(label) => `Data: ${label}`}
                        />
                        {(() => {
                          const renderNoHunterBackground = (bgProps: any) => {
                            const { x, y, width, height, index, payload } = bgProps;
                            const entry = payload || fullScreenTrendData[index];
                            const isNoHunter = Boolean(entry && entry.huntersCount === 0 && entry.total === 0);
                            if (!isNoHunter) {
                              return <rect x={x} y={y} width={width} height={height} fill="transparent" />;
                            }
                            return (
                              <rect
                                x={x}
                                y={y}
                                width={width}
                                height={height}
                                rx={6}
                                ry={6}
                                fill="#ef4444"
                                fillOpacity={0.18}
                                stroke="#dc2626"
                                strokeOpacity={0.45}
                                strokeWidth={1}
                                strokeDasharray="3 3"
                              />
                            );
                          };

                          return dailyTrendView === 'tutte' ? (
                            <Bar dataKey="total" name="total" fill="#2d5a3f" radius={[6, 6, 0, 0]} barSize={32} background={renderNoHunterBackground}>
                              <LabelList 
                                dataKey="total" 
                                position="top" 
                                formatter={(val: any) => Number(val) > 0 ? val : ''}
                                style={{ fontSize: '10px', fill: '#2d5a3f', fontWeight: 'bold' }} 
                              />
                            </Bar>
                          ) : dailyTrendView === 'anatidi' ? (
                            <Bar dataKey="anatidi" name="anatidi" fill="#2d5a3f" radius={[6, 6, 0, 0]} barSize={32} background={renderNoHunterBackground}>
                              <LabelList 
                                dataKey="anatidi" 
                                position="top" 
                                formatter={(val: any) => Number(val) > 0 ? val : ''}
                                style={{ fontSize: '10px', fill: '#2d5a3f', fontWeight: 'bold' }} 
                              />
                            </Bar>
                          ) : (
                            <Bar dataKey="altreSpecie" name="altreSpecie" fill="#64748b" radius={[6, 6, 0, 0]} barSize={32} background={renderNoHunterBackground}>
                              <LabelList 
                                dataKey="altreSpecie" 
                                position="top" 
                                formatter={(val: any) => Number(val) > 0 ? val : ''}
                                style={{ fontSize: '10px', fill: '#475569', fontWeight: 'bold' }} 
                              />
                            </Bar>
                          );
                        })()}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
                <div className="flex flex-wrap gap-4">
                  <span className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-lake-green"></div>
                    Anatidi
                  </span>
                  <span className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-slate-500"></div>
                    Altre Specie
                  </span>
                  <span className="flex items-center gap-1.5 text-red-600">
                    <div className="w-2.5 h-2.5 rounded-xs bg-red-500/20 border border-red-500"></div>
                    Nessun cacciatore (non si è cacciato)
                  </span>
                </div>
                <span>Stagione Venatoria {seasonLabel}</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
