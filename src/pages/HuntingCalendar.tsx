import React, { useState, useEffect } from 'react';
import { 
  subscribeToHuntingDays, 
  subscribeToUsers, 
  assignHuntingDay,
  unassignHuntingDay,
  subscribeToSettings,
  subscribeToTransactions,
  subscribeToHuntingTimes,
  subscribeToHuntingLimits
} from '../services';
import { HuntingDay, UserProfile, LakeSettings, Transaction, HuntingTime, HuntingLimit } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { motion, AnimatePresence } from 'motion/react';
import { 
  format, 
  addMonths, 
  subMonths, 
  startOfMonth, 
  endOfMonth, 
  eachDayOfInterval, 
  isSameMonth, 
  isSameDay, 
  getDay,
  startOfWeek,
  endOfWeek,
  isWithinInterval,
  parseISO,
  differenceInSeconds
} from 'date-fns';
import { it } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, User as UserIcon, Calendar as CalendarIcon, Info, Plus, X, Clock, Trash2, Filter, ArrowRight, ArrowLeftRight, ChevronDown, ShieldAlert, Target, Bird, Search, FileText } from 'lucide-react';
import { cn, formatUserName } from '../lib/utils';
import { Link, useLocation } from 'react-router-dom';
import { useWeather } from '../hooks/useWeather';
import { BirthdayBanner } from '../components/BirthdayBanner';
import { authFetch } from '../lib/authSession';

const normalizeDateStr = (d: any): string => {
  if (!d) return '';
  if (typeof d === 'string') {
    if (d.includes('/') || d.includes('.')) {
      const parts = d.split(/[\/\.]/);
      if (parts.length === 3) {
        let year = parts[2].trim();
        if (year.length === 2) year = '20' + year;
        const month = parts[1].trim().padStart(2, '0');
        const day = parts[0].trim().padStart(2, '0');
        return `${year}-${month}-${day}`;
      }
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
      return d.substring(0, 10);
    }
  }
  try {
    const parsed = new Date(d);
    if (!isNaN(parsed.getTime())) {
      return format(parsed, 'yyyy-MM-dd');
    }
  } catch (e) {}
  return String(d);
};

const safeFormatDate = (dateStr: any, formatStr: string, options?: any) => {
  try {
    if (!dateStr) return '---';
    let parsed: Date;
    if (dateStr && typeof dateStr.toDate === 'function') {
      parsed = dateStr.toDate();
    } else if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-').map(Number);
      parsed = new Date(y, m - 1, d);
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

function DuckHuntAI({ latitude, longitude }: { latitude?: number, longitude?: number }) {
  const { profile } = useAuth();
  const { weather, loading: weatherLoading } = useWeather(latitude, longitude);
  const [prediction, setPrediction] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  if (profile?.role !== 'admin' && profile?.role !== 'socio') {
    return null;
  }

  useEffect(() => {
    if (isOpen && weather.length >= 3 && !prediction && !loading) {
      const getPrediction = async () => {
        setLoading(true);
        try {
          const summary = weather
            .filter(d => {
              const day = getDay(new Date(d.date));
              return day !== 2 && day !== 5; // Skip Tue and Fri
            })
            .slice(0, 3)
            .map(d => ({
            date: d.date,
            temp: d.temp,
            wind: d.windSpeed,
            windDir: d.windDirection,
            rainSum: d.rainAmount,
            prob: d.rainProb,
            condition: d.condition
          }));
          
          const response = await authFetch('/api/ai/hunt-prediction', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ weatherSummary: summary })
          });
          
          if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || "Failed to fetch prediction");
          }

          const data = await response.json();
          setPrediction(data);
        } catch (e: any) {
          console.error(e);
          setPrediction({ error: e.message });
        } finally {
          setLoading(false);
        }
      };
      getPrediction();
    }
  }, [weather, prediction, loading, isOpen]);

  return (
    <div className="bg-slate-900 text-white rounded-xl overflow-hidden border border-slate-800 shadow-lg animate-in fade-in slide-in-from-top-2 duration-500 mb-6 group">
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-3 py-2.5 bg-gradient-to-r from-accent-gold/20 to-transparent border-b border-white/5 flex items-center justify-between hover:bg-white/5 transition-colors"
      >
        <div className="flex items-center gap-2">
          <div className="bg-accent-gold p-1 rounded-sm shadow-lg shadow-accent-gold/20">
            <Target size={12} className="text-slate-900" />
          </div>
          <span className="text-[9px] font-black uppercase tracking-[0.2em] text-accent-gold">IA Previsione Caccia</span>
        </div>
        <div className="flex items-center gap-3">
          {(!prediction && !loading) && <span className="text-[7px] font-bold uppercase text-slate-500 animate-pulse">Analisi disponibile</span>}
          <div className={cn("transition-transform duration-300", isOpen ? "rotate-180" : "")}>
            <ChevronDown size={14} className="text-slate-500" />
          </div>
        </div>
      </button>
      
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3">
              {loading || weatherLoading ? (
                <div className="flex flex-col items-center justify-center py-6 gap-3">
                  <div className="w-6 h-6 border-2 border-accent-gold border-t-transparent rounded-full animate-spin" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-accent-gold/50">Consultando l'Intelligenza Artificiale...</span>
                </div>
              ) : prediction && prediction.days ? (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
                  <div className="md:col-span-1 border-b md:border-b-0 md:border-r border-white/10 pb-2 md:pb-0 md:pr-4">
                    <p className="text-[10px] font-bold italic text-slate-200 leading-tight mb-2">
                      "{prediction.prediction}"
                    </p>
                    <div className="flex items-center gap-1 opacity-60">
                      <Bird size={10} className="text-accent-gold" />
                      <span className="text-[7px] font-black uppercase tracking-widest text-slate-400">Analisi Fenologica (ISPRA)</span>
                    </div>
                  </div>
                  
                  <div className="md:col-span-3">
                    <div className="flex justify-between gap-1 sm:gap-4 overflow-x-auto scrollbar-hide">
                      {prediction.days.map((day: any) => (
                        <div key={day.date} className="flex flex-1 items-center gap-2 sm:gap-3 min-w-max px-2 py-1 bg-white/5 rounded-lg border border-white/5">
                          <div className="flex flex-col items-center min-w-[30px]">
                            <span className="text-[8px] font-black text-slate-500 uppercase tracking-tighter">
                              {safeFormatDate(day.date, 'EEE', { locale: it })}
                            </span>
                            <span className="text-[10px] font-bold text-white leading-none">
                              {safeFormatDate(day.date, 'dd')}
                            </span>
                          </div>
                          
                          <div className="flex flex-col items-center">
                            <div className={cn(
                              "text-base font-black tabular-nums drop-shadow-[0_0_8px_rgba(255,255,255,0.2)]",
                              day.probability > 70 ? "text-emerald-400" : day.probability > 40 ? "text-accent-gold" : "text-rose-400"
                            )}>
                              {day.probability}%
                            </div>
                          </div>

                          <div className="hidden sm:flex flex-col">
                            <p className={cn(
                              "text-[8px] font-black uppercase tracking-tight leading-none mb-0.5",
                              day.probability > 70 ? "text-emerald-400" : day.probability > 40 ? "text-accent-gold" : "text-rose-400"
                            )}>{day.label}</p>
                            <p className="text-[8px] text-slate-300 font-medium leading-none truncate max-w-[90px]">{day.reason}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-[10px] text-rose-400 font-bold uppercase whitespace-pre-wrap px-4">
                  {prediction?.error ? `Errore: ${prediction.error}` : "Impossibile ottenere la previsione"}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Countdown({ targetDate }: { targetDate: Date | string }) {
  const [timeLeft, setTimeLeft] = useState<{ d: number, h: number, m: number, s: number } | null>(null);

  useEffect(() => {
    const calculate = () => {
      const target = typeof targetDate === 'string' ? parseISO(targetDate) : targetDate;
      const now = new Date();
      const diff = differenceInSeconds(target, now);

      if (diff <= 0) {
        setTimeLeft(null);
        return;
      }

      setTimeLeft({
        d: Math.floor(diff / (24 * 3600)),
        h: Math.floor((diff % (24 * 3600)) / 3600),
        m: Math.floor((diff % 3600) / 60),
        s: diff % 60
      });
    };

    calculate();
    const timer = setInterval(calculate, 1000);
    return () => clearInterval(timer);
  }, [targetDate]);

  if (!timeLeft) return null;

  return (
    <div className="flex items-center gap-3 sm:gap-4 bg-lake-green text-accent-gold p-4 sm:p-6 rounded-lg shadow-xl border-t-4 border-accent-gold animate-in fade-in zoom-in duration-500">
      <div className="bg-white/10 p-2 sm:p-3 rounded-full shrink-0">
        <Clock size={24} className="sm:w-8 sm:h-8 text-white animate-pulse" />
      </div>
      <div className="min-w-0">
        <p className="text-[8px] sm:text-[10px] font-black uppercase tracking-[0.2em] sm:tracking-[0.3em] text-white/60 mb-1 truncate">Apertura Stagione Venatoria</p>
        <div className="flex gap-2 sm:gap-4">
          <div className="flex flex-col items-center">
            <span className="text-xl sm:text-3xl font-black tabular-nums">{timeLeft.d}</span>
            <span className="text-[7px] sm:text-[8px] font-bold uppercase tracking-widest text-white/40">Giorni</span>
          </div>
          <div className="text-xl sm:text-3xl font-black text-white/20">:</div>
          <div className="flex flex-col items-center">
            <span className="text-xl sm:text-3xl font-black tabular-nums">{timeLeft.h.toString().padStart(2, '0')}</span>
            <span className="text-[7px] sm:text-[8px] font-bold uppercase tracking-widest text-white/40">Ore</span>
          </div>
          <div className="text-xl sm:text-3xl font-black text-white/20">:</div>
          <div className="flex flex-col items-center">
            <span className="text-xl sm:text-3xl font-black tabular-nums">{timeLeft.m.toString().padStart(2, '0')}</span>
            <span className="text-[7px] sm:text-[8px] font-bold uppercase tracking-widest text-white/40">Min</span>
          </div>
          <div className="text-xl sm:text-3xl font-black text-white/20">:</div>
          <div className="flex flex-col items-center">
            <span className="text-xl sm:text-3xl font-black tabular-nums">{timeLeft.s.toString().padStart(2, '0')}</span>
            <span className="text-[7px] sm:text-[8px] font-bold uppercase tracking-widest text-white/40">Sec</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function TodayInfo({ day, assignments, isSilenced, title }: { day: Date, assignments: HuntingDay[], isSilenced: boolean, title?: string }) {
  const dayName = format(day, 'EEEE', { locale: it });
  const dateStr = format(day, 'dd', { locale: it });
  const monthStr = format(day, 'MMMM', { locale: it });

  if (isSilenced) {
    return (
      <div className="flex items-center gap-3 sm:gap-4 bg-rose-600 text-white p-4 sm:p-6 rounded-lg shadow-xl border-t-4 border-rose-800 animate-in fade-in zoom-in duration-500">
        <div className="bg-white/10 p-2 sm:p-3 rounded-full shrink-0">
          <ShieldAlert size={24} className="sm:w-8 sm:h-8 text-white" />
        </div>
        <div className="min-w-0">
          <p className="text-[8px] sm:text-[10px] font-black uppercase tracking-[0.2em] sm:tracking-[0.3em] text-white/50 mb-0.5 truncate">{title || "Stato Attuale"}</p>
          <h3 className="text-xl sm:text-3xl font-black tabular-nums leading-none mb-1 capitalize">
            {dayName} <span className="opacity-60">{dateStr}</span> {monthStr}
          </h3>
          <p className="text-[10px] sm:text-xs font-black uppercase tracking-widest opacity-80 italic">Silenzio Venatorio - Chiuso</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 sm:gap-4 bg-lake-green text-accent-gold p-4 sm:p-6 rounded-lg shadow-xl border-t-4 border-accent-gold animate-in fade-in zoom-in duration-500">
      <div className="bg-white/10 p-2 sm:p-3 rounded-full shrink-0">
        <UserIcon size={24} className="sm:w-8 sm:h-8 text-white transition-transform" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[8px] sm:text-[10px] font-black uppercase tracking-[0.2em] sm:tracking-[0.3em] text-white/40 mb-0.5 truncate">{title || "Cacciatori di Oggi"}</p>
        <h3 className="text-xl sm:text-3xl font-black tabular-nums text-white leading-none mb-2 capitalize">
          {dayName} <span className="opacity-40">{dateStr}</span> {monthStr}
        </h3>
        <div className="flex flex-wrap gap-2">
          {assignments.length > 0 ? (
            assignments.map(a => (
              <span key={a.id} className="bg-white/10 px-3 py-1 rounded border border-white/20 text-[10px] sm:text-xs font-black text-accent-gold uppercase tracking-widest whitespace-nowrap">
                {formatUserName(a.assignedToName)}
              </span>
            ))
          ) : (
            <span className="text-white/40 italic text-[10px] sm:text-xs font-bold uppercase tracking-widest">Nessun cacciatore assegnato</span>
          )}
        </div>
      </div>
    </div>
  );
}

export function HuntingCalendar() {
  const { profile } = useAuth();
  const location = useLocation();
  const isPrivilegedCalendar = profile?.role === 'admin' || profile?.role === 'socio';
  const [currentDate, setCurrentDate] = useState(new Date());
  const [huntingDays, setHuntingDays] = useState<HuntingDay[]>([]);
  const [availableUsers, setAvailableUsers] = useState<UserProfile[]>([]);
  const [settings, setSettings] = useState<LakeSettings | null>(null);
  const [huntingTimes, setHuntingTimes] = useState<HuntingTime[]>([]);
  const [huntingLimits, setHuntingLimits] = useState<HuntingLimit[]>([]);
  const [showAllTimes, setShowAllTimes] = useState(false);
  const [showAllLimits, setShowAllLimits] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [hideSilence, setHideSilence] = useState(true);
  const [selectedDay, setSelectedDay] = useState<Date | null>(new Date());

  // Reset calendar to current month and day when landing on Home
  useEffect(() => {
    if (location.pathname === '/') {
      setCurrentDate(new Date());
      setSelectedDay(new Date());
    }
  }, [location.key, location.pathname]);
  const [isAssigning, setIsAssigning] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [swapTargetDate, setSwapTargetDate] = useState<string>('');
  const [hunterToRemove, setHunterToRemove] = useState<any | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const handleDownload = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    try {
      const res = await authFetch(`/api/admin/check-regulation?t=${Date.now()}`);
      const data = await res.json();
      if (res.ok && data && data.exists) {
        const pdfRes = await authFetch('/api/regulation/download');
        if (!pdfRes.ok) {
          throw new Error('Download non autorizzato o file non disponibile');
        }
        const blob = await pdfRes.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'regulation.pdf';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        alert("Il calendario venatorio PDF non è stato ancora caricato dall'amministratore nel Pannello di Controllo.");
      }
    } catch (err) {
      alert("Errore durante il download del file.");
    }
  };

  useEffect(() => {
    // Auto-toggle based on initial screen size
    if (window.innerWidth > 1024) {
      setHideSilence(false);
    }
  }, []);

  useEffect(() => {
    const unsubs = [
      subscribeToHuntingDays(setHuntingDays),
      subscribeToUsers(setAvailableUsers),
      subscribeToSettings(setSettings),
      subscribeToHuntingTimes(setHuntingTimes),
      subscribeToHuntingLimits(setHuntingLimits)
    ];
    return () => unsubs.forEach(u => u());
  }, []);

  const formatShortPeriod = (period: string | undefined): string => {
    if (!period) return '-';
    let p = period
      .toLowerCase()
      .replace(/dal|al/gi, '')
      .replace(/gennaio/gi, '/01')
      .replace(/febbraio/gi, '/02')
      .replace(/marzo/gi, '/03')
      .replace(/aprile/gi, '/04')
      .replace(/maggio/gi, '/05')
      .replace(/giugno/gi, '/06')
      .replace(/luglio/gi, '/07')
      .replace(/agosto/gi, '/08')
      .replace(/settembre/gi, '/09')
      .replace(/ottobre/gi, '/10')
      .replace(/novembre/gi, '/11')
      .replace(/dicembre/gi, '/12')
      .replace(/\s+/g, ' ')
      .trim();

    // Remove "20" from years like 2026 -> 26
    p = p.replace(/\/20(\d{2})/g, '/$1').replace(/\b20(\d{2})\b/g, '/$1');

    // Clean up spaces around slashes
    p = p.replace(/\s*\/\s*/g, '/');

    // Extract potential date blocks (e.g., 01/09, 31/01/25)
    // We look for patterns like DD/MM or DD/MM/YY
    const dateRegex = /\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/g;
    const dates = p.match(dateRegex);

    if (dates && dates.length >= 2) {
      // Just take the first and last date found and join them with a dash
      return `${dates[0]} - ${dates[dates.length - 1]}`;
    }

    // Fallback: just ensure dashes are formatted nicely if they exist
    return p.replace(/\s*[-–]\s*/g, ' - ');
  };

  const getSpeciesHuntingStatus = (period: string | undefined): 'open' | 'future' | 'closed' => {
    if (!period) return 'open';
    try {
      const now = new Date();
      const parts = period.split('-').map(p => p.trim());
      if (parts.length !== 2) return 'open';

      const [startDay, startMonth] = parts[0].split('/').map(Number);
      const [endDay, endMonth] = parts[1].split('/').map(Number);

      const seasonLabel = getSeasonLabel();
      const seasonParts = seasonLabel.split('/');
      let startYear = now.getFullYear();
      let endYear = now.getFullYear();

      if (seasonParts.length === 2) {
        startYear = Number(seasonParts[0]);
        endYear = Number(seasonParts[1]);
      } else if (seasonParts.length === 1 && !isNaN(Number(seasonParts[0]))) {
        startYear = Number(seasonParts[0]);
        endYear = startYear + 1;
      }

      const sYear = startMonth >= 6 ? startYear : endYear;
      const eYear = endMonth < 6 ? endYear : startYear;

      const startDate = new Date(sYear, startMonth - 1, startDay, 0, 0, 0);
      const endDate = new Date(eYear, endMonth - 1, endDay, 23, 59, 59);

      if (now >= startDate && now <= endDate) {
        return 'open';
      } else if (now < startDate) {
        return 'future';
      } else {
        return 'closed';
      }
    } catch (e) {
      return 'open';
    }
  };

  const isSpeciesHuntable = (period: string | undefined): boolean => {
    return getSpeciesHuntingStatus(period) === 'open';
  };

  const WATERFOWL_KEYWORDS = [
    'alzavola', 'canapiglia', 'codone', 'fischione', 'germano', 
    'marzaiola', 'mestolone', 'moriglione', 'moretta', 'folaga', 
    'gallinella', 'porciglione', 'beccaccino', 'frullino', 'pavoncella', 
    'volpoca', 'anatra'
  ];

  const isWaterfowl = (species: string) => {
    const s = species.toLowerCase();
    return WATERFOWL_KEYWORDS.some(w => s.includes(w));
  };

  const filteredSpecies = huntingLimits
    .filter(l => l.species.toLowerCase().includes(searchTerm.toLowerCase()))
    .sort((a, b) => {
      const aWater = isWaterfowl(a.species);
      const bWater = isWaterfowl(b.species);
      if (aWater && !bWater) return -1;
      if (!aWater && bWater) return 1;
      return a.species.localeCompare(b.species);
    });

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const isHuntingDay = (date: Date) => {
    const day = getDay(date);
    // Martedì(2) e Venerdì(5) sono Silenzio Venatorio
    return day !== 2 && day !== 5;
  };

  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const allDays = eachDayOfInterval({ start: calendarStart, end: calendarEnd });
  const visibleDays = hideSilence ? allDays.filter(isHuntingDay) : allDays;

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));

  const itDays = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM'];
  const visibleHeaders = hideSilence ? itDays.filter((_, i) => i !== 1 && i !== 4) : itDays;

  const isInSeason = (date: Date) => {
    const defaultStart = '2026-09-01';
    const defaultEnd = '2027-01-31';
    const sStart = settings?.seasonStart || defaultStart;
    const sEnd = settings?.seasonEnd || defaultEnd;
    try {
      const start = parseISO(sStart);
      const end = parseISO(sEnd);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        return isWithinInterval(date, { start: parseISO(defaultStart), end: parseISO(defaultEnd) });
      }
      return isWithinInterval(date, { start, end });
    } catch (e) {
      return isWithinInterval(date, { start: parseISO(defaultStart), end: parseISO(defaultEnd) });
    }
  };

  const [assignQuotaInput, setAssignQuotaInput] = useState<Record<string, number>>({});

  const dayAssignments = (date: Date): (HuntingDay & { isRecurring?: boolean; isFuoriTurno?: boolean })[] => {
    if (!isInSeason(date)) return [];
    const list: (HuntingDay & { isRecurring?: boolean; isFuoriTurno?: boolean })[] = [];
    const dateStr = format(date, 'yyyy-MM-dd');
    const dayOfWeek = getDay(date);
    const dateHuntingDays = huntingDays.filter(d => d.date === dateStr);
    
    // 1. Manual assignments (not excluded)
    const manuals = dateHuntingDays.filter(d => !d.excluded);
    manuals.forEach(m => {
      const userObj = availableUsers.find(u => u.uid === m.assignedToUid);
      const isProfileDay = Boolean(userObj && (userObj.assignedDaysOfWeek || []).includes(dayOfWeek));
      // Quota applies only if the hunter has this day in their profile. Otherwise, quota is 0 (fuori turno).
      const effectiveQuota = isProfileDay ? (userObj?.seasonalQuota || 0) : 0;
      list.push({
        ...m,
        overrideQuota: effectiveQuota,
        isRecurring: isProfileDay,
        isFuoriTurno: !isProfileDay
      });
    });

    // 2. Automatic recurring assignments
    const recurringUsers = availableUsers.filter(u => u.isActive && (u.assignedDaysOfWeek || []).includes(dayOfWeek));
    
    recurringUsers.forEach(u => {
      const isExcluded = dateHuntingDays.some(m => m.assignedToUid === u.uid && m.excluded);
      const hasActiveManual = manuals.some(m => m.assignedToUid === u.uid);

      if (!isExcluded && !hasActiveManual) {
        list.push({
          id: `recurring-${u.uid}-${dateStr}`,
          date: dateStr,
          assignedToUid: u.uid,
          assignedToName: u.displayName,
          type: u.role === "quotista" ? "quotista" : "socio",
          isRecurring: true,
          isFuoriTurno: false,
          overrideQuota: u.seasonalQuota || 0
        });
      }
    });
    return list;
  };

  const getDayTotalQuota = (date: Date) => {
    const dayOfWeek = getDay(date);
    // Quota is set EXCLUSIVELY by the profile indications of hunters assigned to this day of week
    const recurringUsers = availableUsers.filter(u => u.isActive && (u.role === 'quotista' || (u.seasonalQuota && u.seasonalQuota > 0)) && (u.assignedDaysOfWeek || []).includes(dayOfWeek));
    return recurringUsers.reduce((acc, u) => acc + (u.seasonalQuota || 0), 0);
  };

  const handleRemoveHunter = async (uid: string, name: string, type: string, isRecurring: boolean) => {
    if (!selectedDay) return;
    const dateStr = format(selectedDay, 'yyyy-MM-dd');
    const recordId = `${dateStr}_${uid}`;

    if (isRecurring) {
      await assignHuntingDay({
        id: recordId,
        date: dateStr,
        assignedToUid: uid,
        assignedToName: name,
        type: type as any,
        excluded: true
      });
    } else {
      await unassignHuntingDay(recordId);
      const existing = huntingDays.find(d => d.date === dateStr && d.assignedToUid === uid);
      if (existing) {
        await unassignHuntingDay(existing.id);
      }
    }
  };

  const handleAddHunter = async (user: UserProfile, customQuota?: number) => {
    if (!selectedDay) return;
    const dateStr = format(selectedDay, 'yyyy-MM-dd');
    const dayOfWeek = getDay(selectedDay);
    const isProfileDay = (user.assignedDaysOfWeek || []).includes(dayOfWeek);
    const recordId = `${dateStr}_${user.uid}`;

    // If added on a day outside profile, quota is 0 so the day's quota is never altered
    const quotaToSet = typeof customQuota === 'number'
      ? customQuota
      : (isProfileDay ? (user.seasonalQuota || 0) : 0);

    const existingRecord = huntingDays.find(d => d.date === dateStr && d.assignedToUid === user.uid);
    if (existingRecord && existingRecord.excluded) {
      await unassignHuntingDay(existingRecord.id);
    } else {
      await assignHuntingDay({
        id: recordId,
        date: dateStr,
        assignedToUid: user.uid,
        assignedToName: user.displayName,
        type: user.role === 'admin' || user.role === 'socio' ? 'socio' : 'quotista',
        excluded: false,
        overrideQuota: quotaToSet
      });
    }
  };

  const onAssign = async (userId: string, customQuota?: number) => {
    const user = availableUsers.find(u => u.uid === userId);
    if (!user) return;
    await handleAddHunter(user, customQuota);
  };

  const onUnassign = (a: any) => {
    setHunterToRemove(a);
  };

  const confirmRemoveHunter = async () => {
    if (!hunterToRemove) return;
    setIsRemoving(true);
    try {
      await handleRemoveHunter(
        hunterToRemove.assignedToUid,
        hunterToRemove.assignedToName,
        hunterToRemove.type,
        Boolean(hunterToRemove.isRecurring)
      );
      setHunterToRemove(null);
    } catch (error) {
      console.error("Error removing hunter:", error);
    } finally {
      setIsRemoving(false);
    }
  };

  const onSwap = async () => {
    if (!selectedDay || !swapTargetDate) return;
    
    const date1 = format(selectedDay, 'yyyy-MM-dd');
    const date2 = swapTargetDate;

    const assignments1 = huntingDays.filter(d => d.date === date1);
    const assignments2 = huntingDays.filter(d => d.date === date2);

    // Swap date1 to date2
    const promises: Promise<any>[] = [];

    // Remove existing ones
    assignments1.forEach(a => promises.push(unassignHuntingDay(a.id)));
    assignments2.forEach(a => promises.push(unassignHuntingDay(a.id)));

    await Promise.all(promises);

    const newPromises: Promise<any>[] = [];
    // Move 1 to 2
    assignments1.forEach(a => {
      newPromises.push(assignHuntingDay({ ...a, date: date2, id: `${date2}_${a.assignedToUid}` }));
    });
    // Move 2 to 1
    assignments2.forEach(a => {
      newPromises.push(assignHuntingDay({ ...a, date: date1, id: `${date1}_${a.assignedToUid}` }));
    });

    await Promise.all(newPromises);

    setShowSwapModal(false);
    setIsAssigning(false);
    setSelectedDay(null);
  };

  const getSeasonLabel = () => {
    // 1. Try to extract from limits first (this is the most accurate for the current PDF)
    const years = new Set<number>();
    huntingLimits.forEach(l => {
      if (!l.huntingPeriod) return;
      // Match dd/mm/yyyy or dd/mm/yy (supports 2 to 4 digit years)
      const dateMatches = l.huntingPeriod.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/g);
      if (dateMatches) {
        dateMatches.forEach(match => {
          const parts = match.split(/[\/\-\.]/);
          let year = parseInt(parts[parts.length - 1]);
          if (year < 100) year += 2000;
          years.add(year);
        });
      } else {
        // Fallback: search for stand-alone 4-digit years
        const standaloneYears = l.huntingPeriod.match(/\b(20\d{2})\b/g);
        if (standaloneYears) {
          standaloneYears.forEach(y => years.add(parseInt(y)));
        }
      }
    });

    if (years.size > 0) {
      const sortedYears = Array.from(years).sort((a, b) => a - b);
      const maxY = sortedYears[sortedYears.length - 1];
      // Since a hunting season is typically YYYY/YYYY+1, we find the highest year (maxY) which represents
      // the end of the latest season, and return `${maxY - 1}/${maxY}` (e.g. 2026/2027 if maxY is 2027).
      return `${maxY - 1}/${maxY}`;
    }

    // 2. Try to extract from settings
    if (settings?.seasonStart && settings?.seasonEnd) {
      try {
        const start = parseISO(settings.seasonStart);
        const end = parseISO(settings.seasonEnd);
        if (start.getFullYear() !== end.getFullYear()) {
          return `${format(start, 'yyyy')}/${format(end, 'yyyy')}`;
        }
        return format(start, 'yyyy');
      } catch (e) {}
    }

    // 3. Default fallback based on current date
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth(); // 0-indexed (0=Jan, 4=May)
    // Most hunting seasons start in September (8) or August (7)
    // If we are before August, we are in the tail of the previous-year/current-year season
    if (currentMonth >= 7) return `${currentYear}/${currentYear + 1}`;
    return `${currentYear - 1}/${currentYear}`;
  };

  const seasonLabel = getSeasonLabel();

  const getCountdownTargetDate = (): Date | null => {
    if (!settings?.seasonStart) return null;
    try {
      const baseDate = parseISO(settings.seasonStart);
      if (baseDate.toString() === 'Invalid Date') return null;

      // 1. Find a huntingTime that covers settings.seasonStart
      const matchingTime = huntingTimes.find(t => {
        return settings.seasonStart >= t.startDate && settings.seasonStart <= t.endDate;
      });

      let startTime = '00:00';
      if (matchingTime?.startTime) {
        startTime = matchingTime.startTime;
      } else if (huntingTimes.length > 0) {
        // Sort and get the first one's startTime as a fallback
        const sortedTimes = [...huntingTimes].sort((a, b) => a.startDate.localeCompare(b.startDate));
        startTime = sortedTimes[0].startTime;
      }

      const [year, month, day] = settings.seasonStart.split('-').map(Number);
      const [hours, minutes] = startTime.split(':').map(Number);
      return new Date(year, month - 1, day, hours, minutes, 0);
    } catch (e) {
      return parseISO(settings.seasonStart);
    }
  };

  const countdownTarget = getCountdownTargetDate();

  return (
    <div className="space-y-6">
      <BirthdayBanner users={availableUsers} />

      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-serif text-lake-green">Oggi al Lago</h1>
        </div>
        <div className="flex flex-col items-end gap-2">
          <a 
            href="#regulation-download"
            onClick={handleDownload}
            className="text-[0.7rem] bg-white px-4 py-2 rounded-lg border border-slate-200 font-bold text-slate-gray shadow-sm hover:border-lake-green hover:text-lake-green transition-all flex items-center gap-2 group whitespace-nowrap cursor-pointer"
          >
            <FileText size={14} className="text-slate-400 group-hover:text-lake-green transition-colors" />
            Scarica Calendario Venatorio {seasonLabel}
          </a>
        </div>
      </header>
      

      {/* Countdown or Today's Status based on season start */}
      {countdownTarget && (
        <div className="space-y-6">
          {countdownTarget > new Date() ? (
            <Countdown targetDate={countdownTarget} />
          ) : (
            <TodayInfo 
              day={new Date()} 
              assignments={dayAssignments(new Date())} 
              isSilenced={!isHuntingDay(new Date())} 
            />
          )}

          {/* AI Hunting Prediction element */}
          {(profile?.role === 'admin' || profile?.role === 'socio') && (
            <DuckHuntAI latitude={settings?.latitude} longitude={settings?.longitude} />
          )}
          
          {huntingTimes.length > 0 && (() => {
            const todayStr = format(new Date(), 'yyyy-MM-dd');
            const sortedTimes = [...huntingTimes].sort((a, b) => {
              const sa = normalizeDateStr(a.startDate);
              const sb = normalizeDateStr(b.startDate);
              return sa.localeCompare(sb);
            });
            const activePeriodIndex = sortedTimes.findIndex(t => {
              const s = normalizeDateStr(t.startDate);
              const e = normalizeDateStr(t.endDate);
              return Boolean(s && e && todayStr >= s && todayStr <= e);
            });
            const activePeriod = activePeriodIndex !== -1 ? sortedTimes[activePeriodIndex] : null;
            const timesToRender = showAllTimes ? sortedTimes : (activePeriod ? [activePeriod] : sortedTimes.slice(0, 1));

            return (
              <div className="card-polish overflow-hidden !p-0 border-t-4 border-lake-green shadow-sm">
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="p-4 bg-off-white border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <Clock size={16} className="text-lake-green shrink-0" />
                    <h3 className="text-xs font-black text-slate-gray uppercase tracking-widest">Tabella Orari e Periodi di Caccia</h3>
                  </div>
                  {activePeriod && (
                    <div className="flex items-center gap-1.5 self-start sm:self-auto">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-[9px] font-black uppercase text-lake-green bg-emerald-100/60 border border-emerald-300/60 px-2 py-0.5 rounded-full tracking-wider">
                        Periodo Attivo: {safeFormatDate(activePeriod.startDate, 'dd/MM/yy')} - {safeFormatDate(activePeriod.endDate, 'dd/MM/yy')}
                      </span>
                    </div>
                  )}
                </motion.div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse table-fixed min-w-[320px]">
                    <thead className="bg-white border-b border-slate-100">
                      <tr className="text-[0.55rem] font-black text-slate-400 uppercase tracking-widest">
                        <th className="px-2 py-3 w-[28%] text-center">Dal</th>
                        <th className="px-2 py-3 w-[26%] text-center">Al</th>
                        <th className="px-2 py-3 w-[23%] text-center">Alba</th>
                        <th className="px-2 py-3 w-[23%] text-center">Tramonto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {timesToRender.map((time) => {
                        const s = normalizeDateStr(time.startDate);
                        const e = normalizeDateStr(time.endDate);
                        const isCurrent = Boolean(s && e && todayStr >= s && todayStr <= e);
                        return (
                          <tr 
                            key={time.id} 
                            className={cn(
                              "transition-all duration-300",
                              isCurrent 
                                ? "bg-emerald-50/90 ring-2 ring-inset ring-lake-green relative z-10 shadow-sm font-semibold" 
                                : "hover:bg-slate-50/50 border-b border-slate-50 last:border-0"
                            )}
                          >
                            <td className="px-1 py-3 whitespace-nowrap text-center align-middle">
                              <div className="flex flex-col items-center justify-center">
                                {isCurrent && (
                                  <span className="inline-flex items-center gap-1 text-[7px] font-black text-white bg-lake-green px-1.5 py-0.5 rounded-sm uppercase tracking-wider mb-1 shadow-xs animate-pulse">
                                    IN CORSO
                                  </span>
                                )}
                                <span className={cn(
                                  "leading-none",
                                  isCurrent ? "text-xs font-black text-lake-green" : "text-[10px] font-bold text-slate-700"
                                )}>
                                  {safeFormatDate(time.startDate, 'dd/MM/yy', { locale: it })}
                                </span>
                              </div>
                            </td>
                            <td className="px-1 py-3 whitespace-nowrap align-middle text-center">
                              <div className="flex flex-col items-center justify-center">
                                <span className={cn(
                                  "leading-none",
                                  isCurrent ? "text-xs font-black text-slate-900" : "text-[10px] font-bold text-slate-600"
                                )}>
                                  {safeFormatDate(time.endDate, 'dd/MM/yy', { locale: it })}
                                </span>
                              </div>
                            </td>
                            <td className="px-1 py-3 whitespace-nowrap align-middle text-center">
                              <span className={cn(
                                "font-black text-white px-2 py-1 rounded shadow-sm inline-block min-w-[42px]",
                                isCurrent ? "bg-lake-green text-[11px] ring-2 ring-lake-green/30" : "bg-lake-green/50 text-[9px]"
                              )}>
                                {time.startTime}
                              </span>
                            </td>
                            <td className="px-1 py-3 whitespace-nowrap align-middle text-center">
                              <span className={cn(
                                "font-black text-white px-2 py-1 rounded shadow-sm inline-block min-w-[42px]",
                                isCurrent ? "bg-rose-600 text-[11px] ring-2 ring-rose-300" : "bg-rose-600/50 text-[9px]"
                              )}>
                                {time.endTime}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                
                {sortedTimes.length > 1 && (
                  <button
                    onClick={() => setShowAllTimes(!showAllTimes)}
                    className="w-full py-3 bg-white hover:bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-2 transition-colors group cursor-pointer"
                  >
                    <span className="text-[10px] font-black text-slate-400 group-hover:text-lake-green uppercase tracking-[0.2em]">
                      {showAllTimes ? 'Mostra solo il periodo attivo' : `Mostra tutti i ${sortedTimes.length} periodi`}
                    </span>
                    <div className={cn("transition-transform duration-300", showAllTimes ? "rotate-180" : "")}>
                      <ChevronDown size={14} className="text-slate-300 group-hover:text-lake-green" />
                    </div>
                  </button>
                )}
              </div>
            );
          })()}

          {huntingLimits.length > 0 || searchTerm ? (
            <div className="card-polish overflow-hidden !p-0 border-t-4 border-earth-brown animate-in fade-in slide-in-from-bottom-4 duration-700">
              <div className="p-4 bg-off-white border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <Bird size={16} className="text-earth-brown" />
                  <h3 className="text-xs font-black text-slate-gray uppercase tracking-widest">Periodi e Specie Cacciabili (Stagione {seasonLabel})</h3>
                </div>
                
                <div className="flex items-center gap-3">
                  <div className="relative group">
                    <input 
                      type="text"
                      placeholder="Cerca specie..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-1 focus:ring-earth-brown focus:border-earth-brown transition-all w-full sm:w-48"
                    />
                    <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                      <Search size={14} className="group-focus-within:text-earth-brown transition-colors" />
                    </div>
                    {searchTerm && (
                      <button 
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-300 hover:text-earth-brown transition-colors"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-white border-b border-slate-100">
                    <tr className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">
                      <th className="px-4 py-3">Specie</th>
                      <th className="px-2 py-3 text-center">Periodo</th>
                      <th className="px-2 py-3 text-center">In Giorno</th>
                      <th className="px-2 py-3 text-center">In Stagione</th>
                      <th className="px-4 py-3 text-right">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filteredSpecies.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center">
                          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest italic">Nessuna specie trovata per "{searchTerm}"</p>
                        </td>
                      </tr>
                    )}
                    {(showAllLimits ? filteredSpecies : filteredSpecies.slice(0, 5)).map((limit) => {
                      const status = getSpeciesHuntingStatus(limit.huntingPeriod);
                      const isInactive = status === 'closed' || status === 'future';
                      return (
                        <tr key={limit.id} className={cn(
                          "transition-colors",
                          status === 'open' && "hover:bg-emerald-50/30",
                          isInactive && "opacity-55 hover:bg-slate-50/50"
                        )}>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className={cn(
                                "text-xs font-bold uppercase tracking-tight",
                                isInactive 
                                  ? "text-slate-400 font-medium" 
                                  : (isWaterfowl(limit.species) ? "text-lake-green" : "text-slate-900")
                              )}>
                                {limit.species}
                              </span>
                              {status === 'open' && (
                                <span className="text-[7px] font-black text-emerald-600 uppercase tracking-widest">Cacciabile Oggi</span>
                              )}
                              {status === 'future' && (
                                <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest">Apertura Futura</span>
                              )}
                              {status === 'closed' && (
                                <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest">Periodo Concluso</span>
                              )}
                            </div>
                          </td>
                        <td className="px-2 py-3 text-center">
                          <span className={cn(
                            "text-[9px] font-bold whitespace-nowrap",
                            isInactive ? "text-slate-400" : "text-slate-500"
                          )}>
                            {formatShortPeriod(limit.huntingPeriod)}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-center">
                          <span className={cn(
                            "text-xs font-black px-2 py-1 rounded inline-block min-w-[30px]",
                            limit.dailyLimit > 0 
                              ? (isInactive ? "bg-slate-200 text-slate-500" : "bg-earth-brown text-white")
                              : "bg-slate-100 text-slate-400"
                          )}>
                            {limit.dailyLimit > 0 ? limit.dailyLimit : '∞'}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-center">
                          <span className={cn(
                            "text-xs font-black px-2 py-1 rounded inline-block min-w-[30px]",
                            limit.seasonalLimit > 0 
                              ? (isInactive ? "bg-slate-200 text-slate-500" : "bg-accent-gold text-white")
                              : "bg-slate-100 text-slate-400"
                          )}>
                            {limit.seasonalLimit > 0 ? limit.seasonalLimit : '∞'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="text-[9px] font-medium text-slate-400 italic block leading-tight">
                            {limit.notes || '-'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
              
                  {filteredSpecies.length > 5 && (
                <button
                  onClick={() => setShowAllLimits(!showAllLimits)}
                  className="w-full py-3 bg-white hover:bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-2 transition-colors group"
                >
                  <span className="text-[10px] font-black text-slate-400 group-hover:text-earth-brown uppercase tracking-[0.2em]">
                    {showAllLimits ? 'Mostra meno specie' : `Mostra altre ${filteredSpecies.length - 5} specie`}
                  </span>
                  <div className={cn("transition-transform duration-300", showAllLimits ? "rotate-180" : "")}>
                    <ChevronDown size={14} className="text-slate-300 group-hover:text-earth-brown" />
                  </div>
                </button>
              )}
            </div>
          ) : null}
        </div>
      )}


      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 card-polish !p-0 overflow-hidden shadow-sm self-start">
          {/* Header */}
          <div className="flex items-center justify-between p-4 bg-off-white border-b border-slate-100">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-black text-slate-gray uppercase tracking-widest">
                {format(currentDate, 'MMMM yyyy', { locale: it })}
              </h2>
            </div>
            <div className="flex gap-1">
              <button onClick={prevMonth} className="p-1.5 hover:bg-slate-200 rounded transition-colors text-lake-green">
                <ChevronLeft size={16} />
              </button>
              <button onClick={nextMonth} className="p-1.5 hover:bg-slate-200 rounded transition-colors text-lake-green">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          {/* Days of week */}
          <div className="overflow-x-auto scrollbar-hide">
            <div className="min-w-[280px]">
              <div className="grid grid-cols-7 border-b border-slate-50">
                {itDays.map(d => (
                  <div key={d} className="py-2 text-center text-[0.5rem] font-black text-slate-400 uppercase tracking-widest">
                    {d}
                  </div>
                ))}
              </div>

              {/* Calendar Grid */}
              <div className="grid grid-cols-7">
                {allDays.map((day, idx) => {
                  const assignments = dayAssignments(day);
                  const canHunt = isHuntingDay(day);
                  const inSeason = isInSeason(day);
                  const isCurrentMonth = isSameMonth(day, monthStart);
                  const isToday = isSameDay(day, new Date());
                  const isSelected = selectedDay && isSameDay(day, selectedDay);

                  const isSilenced = !canHunt;
                  const isOutOfSeason = !inSeason;

                  return (
                    <div 
                      key={day.toString()}
                      onClick={() => setSelectedDay(day)}
                      className={cn(
                        "min-h-[64px] sm:min-h-[72px] p-1 border-r border-b border-slate-100 transition-all cursor-pointer relative flex flex-col justify-between",
                        !isCurrentMonth && "opacity-25",
                        isSelected && "ring-2 ring-inset ring-accent-gold z-10",
                        isOutOfSeason ? "bg-slate-100/70 opacity-60" : isSilenced ? "bg-rose-50/30" : "bg-white hover:bg-slate-50/80"
                      )}
                    >
                      <div className="flex justify-between items-center px-0.5 mb-1">
                        <span className={cn(
                          "text-[9px] font-bold h-4 w-4 flex items-center justify-center rounded-xs",
                          isToday ? "bg-accent-gold text-white font-black" : "text-slate-500",
                          isSilenced && !isToday && !isOutOfSeason && "text-rose-400 font-normal",
                          isOutOfSeason && "text-slate-400"
                        )}>
                          {format(day, 'd')}
                        </span>
                        {isOutOfSeason ? (
                          <span className="text-[6px] font-black uppercase tracking-tighter text-slate-400">Fuori Stagione</span>
                        ) : isSilenced ? (
                          <span className="text-[7px] font-black uppercase tracking-tighter text-rose-400">Silenzio</span>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-0.5 overflow-hidden">
                        {!isOutOfSeason && assignments.slice(0, 2).map(a => (
                          <div 
                            key={a.id} 
                            className={cn(
                              "hidden sm:flex items-center gap-1 px-1 py-0.5 rounded text-[8px] font-bold truncate leading-none",
                              a.type === 'socio' ? "bg-blue-50 text-blue-800 border border-blue-100" : "bg-purple-50 text-purple-800 border border-purple-100"
                            )}
                            title={`${a.assignedToName} (${a.type})`}
                          >
                            <span className={cn("w-1 h-1 rounded-full shrink-0", a.type === 'socio' ? "bg-blue-500" : "bg-purple-500")} />
                            <span className="truncate">{formatUserName(a.assignedToName)}</span>
                          </div>
                        ))}
                        {!isOutOfSeason && assignments.length > 2 && (
                          <span className="hidden sm:inline text-[7px] font-bold text-slate-400 text-center">
                            +{assignments.length - 2}
                          </span>
                        )}
                        <div className="flex sm:hidden flex-wrap justify-center gap-0.5 py-0.5">
                          {!isOutOfSeason && assignments.map(a => (
                            <div 
                              key={a.id} 
                              className={cn(
                                "w-1.5 h-1.5 rounded-full",
                                a.type === 'socio' ? "bg-blue-500" : "bg-purple-500"
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Hunters area (Right) */}
        <section className="lg:col-span-5 flex flex-col gap-4">
          <div className="card-polish bg-white p-4 h-full min-h-[300px]">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div>
                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cacciatori del Giorno</h3>
                <p className="text-sm font-bold text-lake-green capitalize">
                  {selectedDay ? format(selectedDay, 'EEEE dd MMMM', { locale: it }) : 'Seleziona una data'}
                </p>
              </div>
              {selectedDay && isHuntingDay(selectedDay) && isInSeason(selectedDay) && (profile?.role === 'admin' || profile?.role === 'socio') && (
                <button 
                  onClick={() => setIsAssigning(true)}
                  className="bg-lake-green text-white p-2 rounded-lg hover:bg-lake-green/90 active:scale-95 transition-all shadow-sm"
                  title="Assegna Cacciatore"
                >
                  <Plus size={16} />
                </button>
              )}
            </div>

            {selectedDay ? (
              <div className="space-y-3">
                {!isInSeason(selectedDay) ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="bg-amber-100 p-3 rounded-full text-amber-700 mb-2">
                      <ShieldAlert size={24} />
                    </div>
                    <p className="text-xs font-black uppercase tracking-widest text-amber-800">Fuori dalla Stagione Venatoria</p>
                    <p className="text-[10px] text-slate-500 mt-1 max-w-[220px]">
                      La stagione venatoria 2026/2027 va dal {settings?.seasonStart ? format(parseISO(settings.seasonStart), 'dd/MM/yyyy') : '01/09/2026'} al {settings?.seasonEnd ? format(parseISO(settings.seasonEnd), 'dd/MM/yyyy') : '31/01/2027'}. Non è consentita la caccia.
                    </p>
                  </div>
                ) : !isHuntingDay(selectedDay) ? (
                  <div className="flex flex-col items-center justify-center py-10 opacity-40">
                    <ShieldAlert size={32} className="text-rose-500 mb-2" />
                    <p className="text-[10px] font-black uppercase tracking-widest text-rose-500">Silenzio Venatorio (Martedì e Venerdì)</p>
                  </div>
                ) : (
                  dayAssignments(selectedDay).length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 opacity-30">
                      <UserIcon size={32} className="text-slate-300 mb-2" />
                      <p className="text-xs font-bold uppercase tracking-widest">Nessun cacciatore</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Day Total Quota Box */}
                      {isPrivilegedCalendar && (
                        <div className="p-3 bg-gradient-to-r from-emerald-50 to-off-white border border-emerald-100 rounded-lg flex items-center justify-between shadow-xs">
                          <div>
                            <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block">Quota Giornaliera</span>
                            <p className="text-[10px] text-slate-500 font-medium">Quote profili dei cacciatori di turno</p>
                          </div>
                          <div className="text-right">
                            <p className="text-base font-black text-lake-green leading-none">
                              €{getDayTotalQuota(selectedDay).toLocaleString()}
                            </p>
                            {getDay(selectedDay) === 3 || getDay(selectedDay) === 6 ? (
                              <span className="text-[7px] font-black uppercase text-blue-600 bg-blue-50 px-1 py-0.5 rounded border border-blue-100 mt-1 inline-block">
                                Giornata Soci
                              </span>
                            ) : null}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2">
                        {dayAssignments(selectedDay).map(a => {
                          const hunterObj = availableUsers.find(u => u.uid === a.assignedToUid);
                          const dayOfWeek = getDay(selectedDay);
                          const isProfileDay = hunterObj && (hunterObj.assignedDaysOfWeek || []).includes(dayOfWeek);
                          const hunterQuota = isProfileDay ? (hunterObj?.seasonalQuota || 0) : 0;

                          return (
                            <div key={a.id} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-100 rounded-lg group">
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-2 h-2 rounded-full",
                                  a.type === 'socio' ? "bg-blue-500" : "bg-purple-500"
                                )} />
                                <div>
                                  <span className="text-sm font-black text-slate-800 uppercase tracking-tight block">
                                    {formatUserName(a.assignedToName)}
                                  </span>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    <span className={cn(
                                      "text-[8px] font-bold uppercase",
                                      !isProfileDay ? "text-amber-700 font-black" : "text-slate-400"
                                    )}>
                                      {a.isRecurring ? 'Fisso' : (isProfileDay ? 'Manuale' : 'Fuori Turno')}
                                    </span>
                                    {isPrivilegedCalendar && (
                                      isProfileDay ? (
                                        hunterQuota > 0 && (
                                          <span className="text-[8px] font-black text-lake-green bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-100">
                                            Quota: €{hunterQuota.toLocaleString()}
                                          </span>
                                        )
                                      ) : (
                                        <span className="text-[8px] font-black text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                          Fuori Turno
                                        </span>
                                      )
                                    )}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {a.isRecurring ? (
                                  <span className="text-[8px] font-black text-accent-gold uppercase tracking-widest mr-1">FISSO</span>
                                ) : !isProfileDay ? (
                                  <span className="text-[7px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded uppercase tracking-tighter mr-1">OSPITE</span>
                                ) : null}
                                {(profile?.role === 'admin' || profile?.role === 'socio') && (
                                  <button 
                                    onClick={() => onUnassign(a)}
                                    className="text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 p-1.5 rounded-lg transition-all flex items-center justify-center shadow-xs active:scale-95 cursor-pointer shrink-0"
                                    title="Rimuovi dalla giornata"
                                    aria-label="Rimuovi cacciatore dalla giornata"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic text-center py-10">Tocca un giorno sul calendario per vedere i cacciatori.</p>
            )}
          </div>
        </section>
      </div>

      {/* Assignment Modal */}
      <AnimatePresence>
        {isAssigning && selectedDay && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-lake-green/80 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white rounded-lg p-6 sm:p-8 max-w-lg w-full shadow-2xl border-t-8 border-accent-gold max-h-[90vh] overflow-y-auto relative"
            >
            <button 
              onClick={() => setIsAssigning(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-lake-green transition-colors"
            >
              <X size={24} />
            </button>
            <h3 className="text-xl font-serif text-lake-green mb-1">
              Dettaglio Giornata
            </h3>
            <p className="text-slate-gray text-sm mb-6 font-medium capitalize">
              {format(selectedDay, 'EEEE dd MMMM yyyy', { locale: it })}
            </p>

            {/* Current Assignments Summary (Viewable by everyone) */}
            <div className="mb-8 space-y-4">
               <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                 <div>
                   <h4 className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Cacciatori Presenti</h4>
                   {isPrivilegedCalendar && (
                     <p className="text-[10px] text-slate-600 font-bold mt-0.5">
                       Quota Totale Giornata: <strong className="text-lake-green font-black text-xs">€{getDayTotalQuota(selectedDay).toLocaleString()}</strong>
                       <span className="text-[9px] text-slate-400 font-normal ml-1">
                         (da profili cacciatori di turno)
                       </span>
                       {(getDay(selectedDay) === 3 || getDay(selectedDay) === 6) && (
                         <span className="ml-1 text-[8px] font-black uppercase text-blue-600 bg-blue-50 px-1 py-0.5 rounded border border-blue-100">
                           Giornata Soci
                         </span>
                       )}
                     </p>
                   )}
                 </div>
                 {dayAssignments(selectedDay).length > 0 && (
                   <span className={cn(
                     "text-[8px] font-bold px-2 py-0.5 rounded",
                     dayAssignments(selectedDay).length > 4 
                       ? "bg-rose-500 text-white font-black animate-pulse" 
                       : (dayAssignments(selectedDay).length === 4 ? "bg-rose-50 text-rose-600" : "text-lake-green bg-emerald-50")
                   )}>
                     {dayAssignments(selectedDay).length} / 4 POSTI
                   </span>
                 )}
               </div>
               
               {dayAssignments(selectedDay).length === 0 ? (
                 <p className="text-xs text-slate-400 italic">Nessun cacciatore assegnato per oggi.</p>
               ) : (
                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                   {dayAssignments(selectedDay).map(a => {
                      const hunterObj = availableUsers.find(u => u.uid === a.assignedToUid);
                      const dayOfWeek = getDay(selectedDay);
                      const isProfileDay = hunterObj && (hunterObj.assignedDaysOfWeek || []).includes(dayOfWeek);
                      const hunterQuota = isProfileDay ? (hunterObj?.seasonalQuota || 0) : 0;

                      return (
                       <div key={a.id} className="p-3 bg-off-white rounded-lg border border-slate-100 flex flex-col gap-2 group">
                         <div className="flex items-center justify-between">
                           <div className="flex items-center gap-2">
                             <div className={cn(
                               "w-2 h-2 rounded-full",
                               a.type === 'socio' ? "bg-blue-500" : "bg-purple-500"
                             )} />
                             <span className="text-sm font-bold text-slate-800">{formatUserName(a.assignedToName)}</span>
                           </div>
                           <div className="flex items-center gap-2">
                             {a.isRecurring ? (
                               <span className="text-[7px] font-black text-accent-gold uppercase tracking-tighter mr-1">FISSO</span>
                             ) : !isProfileDay ? (
                               <span className="text-[7px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded uppercase tracking-tighter mr-1">FUORI TURNO</span>
                             ) : null}
                             {(profile?.role === 'admin' || profile?.role === 'socio') && (
                               <button 
                                 onClick={() => onUnassign(a)}
                                 className="text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 p-1.5 rounded-lg transition-all flex items-center justify-center shadow-xs active:scale-95 cursor-pointer shrink-0"
                                 title="Rimuovi dalla giornata"
                                 aria-label="Rimuovi cacciatore"
                               >
                                 <Trash2 size={13} />
                               </button>
                             )}
                             <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest">
                               {a.type === 'socio' ? 'Socio' : 'Quotista'}
                             </span>
                           </div>
                         </div>

                         {/* Quota details and incassa quick link (only for soci/admin) */}
                         {isPrivilegedCalendar && (
                           <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/60 text-[10px]">
                             {isProfileDay ? (
                               <>
                                 <span className="font-bold text-slate-600">
                                   Quota: <strong className="text-lake-green font-black">€{hunterQuota.toLocaleString()}</strong>
                                 </span>
                                 {hunterQuota > 0 && (
                                   <Link
                                     to={`/accounting?modal=add&type=entrata&payerUid=${a.assignedToUid}&payerName=${encodeURIComponent(a.assignedToName)}&amount=${hunterQuota}&huntingDayId=${format(selectedDay, 'yyyy-MM-dd')}`}
                                     className="text-[9px] font-black text-lake-green hover:underline flex items-center gap-0.5 uppercase tracking-tight"
                                     title="Registra incasso quota in contabilità"
                                   >
                                     INCASSA <ArrowRight size={9} />
                                   </Link>
                                 )}
                               </>
                             ) : (
                               <span className="text-[9px] font-bold text-amber-700 italic">
                                 Ospite fuori turno (quota conteggiata nei suoi giorni di profilo)
                               </span>
                             )}
                           </div>
                         )}
                       </div>
                      );
                   })}
                 </div>
               )}
            </div>

            {/* Admin/Socio Controls */}
            {(profile?.role === 'admin' || profile?.role === 'socio') && (
              <div className="border-t border-slate-100 pt-6 space-y-6">
                <div className="flex justify-between items-center mb-2">
                  <p className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">Azioni Rapide</p>
                  <div className="flex items-center gap-3">
                    <button 
                      onClick={() => setShowSwapModal(true)}
                      className="text-[9px] font-bold text-accent-gold hover:underline flex items-center gap-1"
                    >
                      <ArrowLeftRight size={10} /> SCAMBIA GIORNATA
                    </button>
                    <Link 
                      to="/accounting"
                      className="text-[9px] font-bold text-lake-green hover:underline flex items-center gap-1"
                    >
                      REGISTRA QUOTA <ArrowRight size={10} />
                    </Link>
                  </div>
                </div>

                {showSwapModal && (
                  <div className="p-4 bg-accent-gold/5 border border-accent-gold/20 rounded-lg animate-in fade-in slide-in-from-top-2">
                    <p className="text-[10px] font-black text-accent-gold uppercase tracking-widest mb-3">Seleziona data con cui scambiare</p>
                    <div className="flex gap-2">
                      <input 
                        type="date"
                        value={swapTargetDate}
                        onChange={e => setSwapTargetDate(e.target.value)}
                        className="flex-1 bg-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-accent-gold"
                      />
                      <button 
                        onClick={onSwap}
                        disabled={!swapTargetDate}
                        className="bg-accent-gold text-white px-4 py-2 rounded font-black text-[10px] uppercase tracking-widest shadow-sm hover:bg-opacity-90 disabled:opacity-50"
                      >
                        Conferma
                      </button>
                      <button 
                        onClick={() => setShowSwapModal(false)}
                        className="text-[10px] font-bold text-slate-400 px-2"
                      >
                        X
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest mb-1">Aggiungi Cacciatore (Manuale)</p>
                    {dayAssignments(selectedDay).length > 4 ? (
                      <span className="text-[9px] font-black text-rose-600 bg-rose-50 px-2 py-0.5 rounded uppercase tracking-tight italic animate-pulse">Superato limite (4+)</span>
                    ) : dayAssignments(selectedDay).length === 4 ? (
                      <span className="text-[9px] font-bold text-amber-600 uppercase tracking-tight italic">Limite raggiunto (4)</span>
                    ) : null}
                  </div>
                  <div className="max-h-56 overflow-y-auto pr-2 custom-scrollbar">
                    {availableUsers
                      .filter(u => u.isActive)
                      .filter(u => !dayAssignments(selectedDay).some(a => a.assignedToUid === u.uid))
                      .map(user => {
                        const isProfileDay = Boolean(selectedDay && (user.assignedDaysOfWeek || []).includes(getDay(selectedDay)));

                        return (
                          <div
                            key={user.uid}
                            className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-lg border border-slate-100 hover:border-accent-gold/40 hover:bg-slate-50/50 transition-all mb-2 gap-2"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className={cn(
                                "w-7 h-7 rounded flex items-center justify-center text-[9px] font-bold uppercase shrink-0",
                                user.role === 'admin' ? "bg-lake-green text-white" : "bg-slate-100 text-slate-gray"
                              )}>
                                {user.displayName[0]}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="font-bold text-slate-800 text-xs">{formatUserName(user.displayName)}</p>
                                  {!isProfileDay && (
                                    <span className="text-[8px] bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.2 rounded font-black uppercase tracking-tight">
                                      Fuori Turno
                                    </span>
                                  )}
                                </div>
                                <p className="text-[9px] text-slate-400 uppercase font-bold tracking-widest leading-tight">
                                  {user.role} {isPrivilegedCalendar && (
                                    isProfileDay && user.seasonalQuota 
                                      ? `• Quota: €${user.seasonalQuota.toLocaleString()}` 
                                      : `• Fuori turno (totale quote invariato)`
                                  )}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                              <button
                                type="button"
                                onClick={() => onAssign(user.uid)}
                                className="bg-lake-green hover:bg-lake-green/90 text-white text-[10px] font-black uppercase px-2.5 py-1.5 rounded transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                                title={isProfileDay ? "Assegna a questa giornata" : "Inserisci come fuori turno (non altera il totale quote)"}
                              >
                                <Plus size={12} /> Assegna
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}

            <button 
              onClick={() => setIsAssigning(false)}
              className="mt-8 w-full py-2 text-slate-gray font-bold text-xs uppercase tracking-widest hover:text-lake-green transition-colors"
            >
              Chiudi
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>

    {/* Hunter Removal Confirmation Dialog */}
    <AnimatePresence>
      {hunterToRemove && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 15 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.92, opacity: 0, y: 15 }}
            className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-slate-100 space-y-4 relative"
          >
            <button
              onClick={() => setHunterToRemove(null)}
              disabled={isRemoving}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3">
              <div className="p-3 bg-rose-50 text-rose-600 rounded-xl">
                <Trash2 size={24} />
              </div>
              <div>
                <h4 className="text-lg font-black text-slate-800 leading-tight">Conferma Rimozione</h4>
                <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Cacciatori del Giorno</p>
              </div>
            </div>

            <div className="text-sm text-slate-600 leading-relaxed space-y-2">
              <p>
                Sei sicuro di voler rimuovere <strong className="text-slate-900 font-black">{formatUserName(hunterToRemove.assignedToName)}</strong> dalla giornata di{' '}
                <strong className="text-slate-900 font-bold capitalize">
                  {selectedDay ? format(selectedDay, 'EEEE dd MMMM yyyy', { locale: it }) : ''}
                </strong>?
              </p>
              {hunterToRemove.isRecurring && (
                <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200 text-xs text-amber-900 leading-relaxed font-medium">
                  <span className="font-black uppercase tracking-wider block text-[9px] text-amber-800 mb-1">
                    Nota Quota Fissa:
                  </span>
                  Questa azione registrerà l'assenza del cacciatore per questa specifica giornata nel conteggio presenze, senza modificare le sue altre giornate fisse della stagione.
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setHunterToRemove(null)}
                disabled={isRemoving}
                className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors uppercase tracking-wider cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={confirmRemoveHunter}
                disabled={isRemoving}
                className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-black uppercase tracking-wider rounded-xl shadow-md shadow-rose-600/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isRemoving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Rimozione...
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    Sì, Rimuovi
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
}
