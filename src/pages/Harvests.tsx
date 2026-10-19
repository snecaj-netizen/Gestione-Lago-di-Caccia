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
import { Plus, Target, Trash2, Search, Filter, X, Edit2, User, ChevronDown, ChevronRight, ShieldAlert, Users, Info, Calendar, Maximize } from 'lucide-react';
import { cn, formatUserName } from '../lib/utils';
import { format, parseISO, addDays, getDay } from 'date-fns';
import { it } from 'date-fns/locale';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LabelList } from 'recharts';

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
  const [dailyTrendView, setDailyTrendView] = useState<'anatidi' | 'altre'>('anatidi');
  const [includeEmptyDays, setIncludeEmptyDays] = useState(false);
  const [showDailyChartModal, setShowDailyChartModal] = useState(false);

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

  useEffect(() => {
    if (highlightId && !loading && items.length > 0) {
      const targetItem = items.find(i => i.id === highlightId);
      if (targetItem) {
        const key = `${targetItem.date}_${targetItem.species}`;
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
  }, [highlightId, loading, items]);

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
    setFormData({
      date: format(new Date(), 'yyyy-MM-dd'),
      species: '',
      count: '',
      hunterUid: '',
      hunterName: ''
    });
    setShowModal(true);
  };

  const handleOpenEdit = (item: Harvest) => {
    setEditingItem(item);
    setFormData({
      date: item.date,
      species: item.species,
      count: item.count ? item.count.toString() : '',
      hunterUid: item.hunterUid,
      hunterName: item.hunterName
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
        // Editing an existing single record
        await updateHarvest(editingItem.id, {
          date: formData.date,
          species: canonicalSpecies,
          count: parsedCount,
          hunterUid: formData.hunterUid || editingItem.hunterUid,
          hunterName: formData.hunterName || editingItem.hunterName
        });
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

        targetHunters.forEach((hunter, index) => {
          // Distribute remainder 1 by 1 to hunters from index 0 up to remainder - 1
          const hunterCount = baseShare + (index < remainder ? 1 : 0);
          if (hunterCount > 0) {
            harvestsToAdd.push({
              date: formData.date,
              species: canonicalSpecies,
              count: hunterCount,
              hunterUid: hunter.uid,
              hunterName: hunter.displayName
            });
          }
        });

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
      await deleteHarvest(itemToDelete.id);
      setShowDeleteConfirm(false);
      setItemToDelete(null);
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

  const filteredItems = items.filter(item => {
    if (!profile) return false;
    // Authorization check:
    // - Admin and socio see all harvests
    // - Quotista sees all harvests made on their hunting days (as well as their own harvests)
    const isQuotistaHuntingDay = userHuntingDateSet ? userHuntingDateSet.has(item.date) : false;
    const matchesAuth = (profile.role === 'admin' || profile.role === 'socio')
      ? true
      : (item.hunterUid === profile.uid || isQuotistaHuntingDay);

    if (!matchesAuth) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchSpecies = item.species.toLowerCase().includes(q);
      const matchHunter = item.hunterName.toLowerCase().includes(q);
      const matchDate = item.date.includes(q);
      return matchSpecies || matchHunter || matchDate;
    }
    return true;
  });

  const totalBirds = filteredItems.reduce((acc, h) => acc + h.count, 0);
  const anatidaeBirds = filteredItems
    .filter(h => isAnatide(h.species))
    .reduce((acc, h) => acc + h.count, 0);
  const otherBirds = totalBirds - anatidaeBirds;

  // Group items by date, then by species
  interface SpeciesGroup {
    species: string;
    totalCount: number;
    items: Harvest[];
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

      // Group by species within this date
      const speciesMap = new Map<string, Harvest[]>();
      dateItems.forEach(item => {
        const list = speciesMap.get(item.species) || [];
        list.push(item);
        speciesMap.set(item.species, list);
      });

      // Sort species alphabetically or by count desc
      const sortedSpeciesNames = Array.from(speciesMap.keys()).sort((a, b) => a.localeCompare(b));
      const speciesGroups: SpeciesGroup[] = sortedSpeciesNames.map(speciesName => {
        const speciesItems = speciesMap.get(speciesName) || [];
        const speciesTotal = speciesItems.reduce((s, i) => s + i.count, 0);
        return {
          species: speciesName,
          totalCount: speciesTotal,
          items: speciesItems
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

  const dailyTrendData = React.useMemo(() => {
    const map = new Map<string, { date: string; anatidi: number; altreSpecie: number; total: number }>();
    
    // Always include days with harvests from filteredItems
    filteredItems.forEach(item => {
      const d = item.date;
      if (!map.has(d)) {
        map.set(d, { date: d, anatidi: 0, altreSpecie: 0, total: 0 });
      }
      const entry = map.get(d)!;
      if (isAnatide(item.species)) {
        entry.anatidi += item.count;
      } else {
        entry.altreSpecie += item.count;
      }
      entry.total += item.count;
    });

    // If includeEmptyDays is true, add hunting days that are not already in the map
    if (includeEmptyDays) {
      huntingDays.forEach(hd => {
        if (!map.has(hd.date)) {
          map.set(hd.date, { date: hd.date, anatidi: 0, altreSpecie: 0, total: 0 });
        }
      });
    }

    return Array.from(map.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(item => ({
        ...item,
        formattedDate: safeFormatDate(item.date, 'dd MMM', { locale: it })
      }));
  }, [filteredItems, includeEmptyDays, huntingDays]);

  const getSeasonLabel = React.useCallback(() => {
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
      const startY = maxY - 1;
      return `${startY}/${maxY}`;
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
    const currentMonth = now.getMonth(); // 0-indexed (0=Jan, 9=Oct)
    if (currentMonth >= 6) {
      return `${currentYear}/${currentYear + 1}`;
    }
    return `${currentYear - 1}/${currentYear}`;
  }, [limits, settings]);

  const seasonLabel = getSeasonLabel();

  const fullScreenTrendData = React.useMemo(() => {
    const defaultSeasonStart = (new Date().getMonth() >= 6 
      ? `${new Date().getFullYear()}-09-01` 
      : `${new Date().getFullYear() - 1}-09-01`);
    const seasonStart = settings?.seasonStart || defaultSeasonStart;
    const map = new Map<string, { date: string; anatidi: number; altreSpecie: number; total: number; huntersCount: number }>();
    
    // 1. Determine the actual start date for the chart
    // It should be the first day that has either a harvest or an assignment, or the season start
    const activityDates = [
      ...filteredItems.map(i => i.date),
      ...huntingDays.map(d => d.date)
    ].filter(d => d >= seasonStart).sort();

    // If we have any activity, start from the first one. Otherwise fallback to seasonStart.
    const startDateStr = activityDates.length > 0 ? activityDates[0] : seasonStart;

    // 2. Identify all hunting days from the start date to today
    try {
      const start = parseISO(startDateStr);
      const end = parseISO(today);
      let current = start;
      
      while (current <= end) {
        const dateStr = format(current, 'yyyy-MM-dd');
        const dayOfWeek = getDay(current); // 0=Dom, 1=Lun, 2=Mar, 3=Mer, 4=Gio, 5=Ven, 6=Sab
        
        // In base alla legge venatoria, Martedì (2) e Venerdì (5) sono giornate di silenzio venatorio
        const isSilenceDay = dayOfWeek === 2 || dayOfWeek === 5;
        const isHuntingDay = !isSilenceDay;

        // Recupera i cacciatori assegnati per informazione
        const assigned = getAssignedHuntersForDate(dateStr, huntingDays, users, settings);

        // Include tutti i giorni di caccia autorizzati (anche se senza cacciatori presenti),
        // oppure giorni speciali con cacciatori assegnati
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

    // 3. Add harvests from filteredItems 
    // This ensures that even if a day wasn't "officially" a hunting day but has data, it shows up
    filteredItems.forEach(item => {
      if (item.date <= today && item.date >= startDateStr) {
        if (!map.has(item.date)) {
          const assigned = getAssignedHuntersForDate(item.date, huntingDays, users, settings);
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
  }, [filteredItems, huntingDays, users, settings, today]);

  const canManage = (item: Harvest) => {
    if (!profile) return false;
    return profile.role === 'admin' || item.hunterUid === profile.uid;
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

  const dailyCount = items
    .filter(h => h.date === formData.date && h.hunterUid === effectiveHunterUid && isMatchingSpecies(h.species, formData.species) && h.id !== editingItem?.id)
    .reduce((acc, h) => acc + h.count, 0);

  const seasonalCount = items
    .filter(h => h.hunterUid === effectiveHunterUid && isMatchingSpecies(h.species, formData.species) && h.id !== editingItem?.id)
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
            {profile?.role === 'quotista' && (
              <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-0.5 rounded-full shadow-xs">
                Tue Giornate di Caccia
              </span>
            )}
          </div>
          <p className="text-slate-gray font-medium">
            {profile?.role === 'quotista'
              ? 'Registro del prelievo venatorio nelle tue giornate di caccia'
              : 'Registro dettagliato del prelievo venatorio'}
          </p>
        </div>
      </header>

      {/* Summary Stats & Charts */}
      <div className="space-y-6">
        {/* Top KPI Cards (2 columns) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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

          <div className="card-polish flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
              <span className="text-[0.65rem] font-bold text-lake-green uppercase tracking-[0.2em] block">Abbattimenti per Giornata</span>
              <div className="flex items-center gap-2">
                {/* Full Screen Chart Button */}
                <button
                  onClick={() => setShowDailyChartModal(true)}
                  title={`Visualizza grafico a schermo intero della stagione ${seasonLabel}`}
                  className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition-all border bg-white border-slate-200 text-slate-500 hover:border-lake-green hover:text-lake-green"
                >
                  <Maximize size={12} className="text-slate-400" />
                  <span>Dettaglio Stagione</span>
                </button>

                {/* View Switcher */}
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded text-[10px] font-bold">
                  <button
                    onClick={() => setDailyTrendView('anatidi')}
                    className={cn(
                      "px-2 py-0.5 rounded transition-all",
                      dailyTrendView === 'anatidi' ? "bg-lake-green text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    🦆 Anatidi
                  </button>
                  <button
                    onClick={() => setDailyTrendView('altre')}
                    className={cn(
                      "px-2 py-0.5 rounded transition-all",
                      dailyTrendView === 'altre' ? "bg-slate-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    🎯 Altre
                  </button>
                </div>
              </div>
            </div>
            <div className="h-44 w-full">
              {dailyTrendData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
                  Nessun dato giornaliero
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTrendData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <XAxis dataKey="formattedDate" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '11px' }}
                      formatter={(value: any) => [`${value} capi`, dailyTrendView === 'anatidi' ? '🦆 Anatidi' : '🎯 Altre Specie']}
                      labelFormatter={(label) => `Data: ${label}`}
                    />
                    {dailyTrendView === 'anatidi' ? (
                      <Bar dataKey="anatidi" name="anatidi" fill="#2d5a3f" radius={[4, 4, 0, 0]} />
                    ) : (
                      <Bar dataKey="altreSpecie" name="altreSpecie" fill="#64748b" radius={[4, 4, 0, 0]} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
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
                                    {speciesGroup.items.length} {speciesGroup.items.length === 1 ? 'cacciatore coinvolto' : 'cacciatori coinvolti'} • Clicca per visualizzare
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
                                        {speciesGroup.items.map((item) => (
                                          <tr 
                                            key={item.id}
                                            id={`harvest-${item.id}`}
                                            className={cn(
                                              "hover:bg-white/80 transition-colors",
                                              item.id === highlightId ? "bg-lake-green/10" : ""
                                            )}
                                          >
                                            <td className="py-2.5 pl-2 font-bold text-xs sm:text-sm text-slate-800 flex items-center gap-2">
                                              <div className="w-6 h-6 rounded-full bg-slate-200/80 text-slate-600 flex items-center justify-center text-[10px] font-bold shrink-0">
                                                {item.hunterName.charAt(0).toUpperCase()}
                                              </div>
                                              <span>{formatUserName(item.hunterName)}</span>
                                              {profile?.uid === item.hunterUid && (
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
                                        ))}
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
                      <BarChart data={fullScreenTrendData} margin={{ top: 20, right: 20, left: 0, bottom: 70 }}>
                        <XAxis 
                          dataKey="formattedDate" 
                          tick={{ fontSize: 11, fill: '#64748b', fontWeight: 'bold' }} 
                          angle={-45} 
                          textAnchor="end"
                          interval={0}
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
                            const note = value === 0 
                              ? (hunters === 0 ? ' (Nessun cacciatore)' : ` (${hunters} presenz${hunters === 1 ? 'a' : 'e'})`)
                              : '';
                            return [
                              `${value} esemplari${note}`, 
                              dailyTrendView === 'anatidi' ? '🦆 Anatidi' : '🎯 Altre Specie'
                            ];
                          }}
                          labelFormatter={(label) => `Data: ${label}`}
                        />
                        {dailyTrendView === 'anatidi' ? (
                          <Bar dataKey="anatidi" name="anatidi" fill="#2d5a3f" radius={[6, 6, 0, 0]} barSize={32}>
                            <LabelList 
                              dataKey="anatidi" 
                              position="top" 
                              formatter={(val: number) => val > 0 ? val : ''}
                              style={{ fontSize: '10px', fill: '#2d5a3f', fontWeight: 'bold' }} 
                            />
                          </Bar>
                        ) : (
                          <Bar dataKey="altreSpecie" name="altreSpecie" fill="#64748b" radius={[6, 6, 0, 0]} barSize={32}>
                            <LabelList 
                              dataKey="altreSpecie" 
                              position="top" 
                              formatter={(val: number) => val > 0 ? val : ''}
                              style={{ fontSize: '10px', fill: '#475569', fontWeight: 'bold' }} 
                            />
                          </Bar>
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-400">
                <div className="flex gap-4">
                  <span className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-lake-green"></div>
                    Anatidi
                  </span>
                  <span className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-slate-500"></div>
                    Altre Specie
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
