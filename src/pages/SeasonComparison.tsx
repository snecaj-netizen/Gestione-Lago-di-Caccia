import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Minus,
  Search,
  Trophy,
  X
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { parseISO, getDay } from 'date-fns';
import { subscribeToHarvests } from '../services';
import { Harvest, canonicalizeSpecies } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { getSeasonKeyFromDate } from '../lib/seasons';
import { cn } from '../lib/utils';
import { isAnatide } from './Harvests';

type CategoryFilter = 'tutte' | 'anatidi' | 'altre';

const SEASON_COLORS = [
  '#0284c7', // oldest / sky blue
  '#7c3aed', // violet
  '#ea580c', // warm orange
  '#c9a227', // accent gold
  '#2d5a3f', // lake green (most recent)
  '#0f766e'  // teal
];

const SEASON_MONTHS = [
  { monthNum: 9, short: 'Set', full: 'Settembre' },
  { monthNum: 10, short: 'Ott', full: 'Ottobre' },
  { monthNum: 11, short: 'Nov', full: 'Novembre' },
  { monthNum: 12, short: 'Dic', full: 'Dicembre' },
  { monthNum: 1, short: 'Gen', full: 'Gennaio' }
];

const WEEKDAYS = [
  { wd: 1, short: 'Lun', full: 'Lunedì' },
  { wd: 3, short: 'Mer', full: 'Mercoledì' },
  { wd: 4, short: 'Gio', full: 'Giovedì' },
  { wd: 6, short: 'Sab', full: 'Sabato' },
  { wd: 0, short: 'Dom', full: 'Domenica' }
];

export function SeasonComparison() {
  const { profile } = useAuth();
  const [harvests, setHarvests] = useState<Harvest[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<CategoryFilter>('anatidi');
  const [hiddenSeasons, setHiddenSeasons] = useState<Set<string>>(new Set());
  const [speciesSearch, setSpeciesSearch] = useState('');

  const isPrivileged = profile?.role === 'admin' || profile?.role === 'socio';

  useEffect(() => {
    if (!isPrivileged) {
      setLoading(false);
      return;
    }
    const unsub = subscribeToHarvests((data) => {
      setHarvests(data);
      setLoading(false);
    });
    return () => unsub();
  }, [isPrivileged]);

  const allSeasons = useMemo(() => {
    const seasonSet = new Set<string>(['2016/2017', '2022/2023', '2023/2024', '2024/2025', '2025/2026']);
    harvests.forEach((h) => {
      if (h.date) {
        const key = getSeasonKeyFromDate(h.date);
        // Include any additional season only if it actually has recorded harvests
        if (h.count > 0) {
          seasonSet.add(key);
        }
      }
    });
    return Array.from(seasonSet).sort((a, b) => a.localeCompare(b));
  }, [harvests]);

  const selectedSeasons = useMemo(() => {
    const active = allSeasons.filter((s) => !hiddenSeasons.has(s));
    return active.length > 0 ? active : allSeasons;
  }, [allSeasons, hiddenSeasons]);

  const toggleSeason = (season: string) => {
    setHiddenSeasons((prev) => {
      const next = new Set(prev);
      if (next.has(season)) {
        next.delete(season);
      } else {
        const remainingCount = allSeasons.filter((s) => !next.has(s)).length;
        if (remainingCount <= 1) return prev; // keep at least 1 season active
        next.add(season);
      }
      return next;
    });
  };

  const resetAllSeasons = () => {
    setHiddenSeasons(new Set());
  };

  const seasonColorMap = useMemo(() => {
    const map = new Map<string, string>();
    allSeasons.forEach((s, idx) => {
      const offset = Math.max(0, SEASON_COLORS.length - allSeasons.length);
      map.set(s, SEASON_COLORS[(idx + offset) % SEASON_COLORS.length]);
    });
    return map;
  }, [allSeasons]);

  const filteredByCategory = useMemo(() => {
    return harvests.filter((h) => {
      if (!h.date || h.count <= 0) return false;
      const season = getSeasonKeyFromDate(h.date);
      if (!selectedSeasons.includes(season)) return false;
      if (category === 'anatidi') return isAnatide(h.species);
      if (category === 'altre') return !isAnatide(h.species);
      return true;
    });
  }, [harvests, selectedSeasons, category]);

  const seasonSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        season: string;
        anatidi: number;
        altreSpecie: number;
        total: number;
        selectedValue: number;
        activeDaysSet: Set<string>;
      }
    >();

    selectedSeasons.forEach((s) => {
      map.set(s, {
        season: s,
        anatidi: 0,
        altreSpecie: 0,
        total: 0,
        selectedValue: 0,
        activeDaysSet: new Set()
      });
    });

    harvests.forEach((h) => {
      if (!h.date || h.count <= 0) return;
      const s = getSeasonKeyFromDate(h.date);
      const entry = map.get(s);
      if (!entry) return;
      const anatide = isAnatide(h.species);
      if (anatide) {
        entry.anatidi += h.count;
      } else {
        entry.altreSpecie += h.count;
      }
      entry.total += h.count;

      const matchesCat =
        category === 'tutte' ||
        (category === 'anatidi' && anatide) ||
        (category === 'altre' && !anatide);
      if (matchesCat) {
        entry.selectedValue += h.count;
        entry.activeDaysSet.add(h.date);
      }
    });

    return selectedSeasons.map((s) => {
      const item = map.get(s)!;
      const daysWithCaptures = item.activeDaysSet.size;
      return {
        season: item.season,
        anatidi: item.anatidi,
        altreSpecie: item.altreSpecie,
        total: item.total,
        selectedValue: item.selectedValue,
        daysWithCaptures,
        avgPerCaptureDay: daysWithCaptures > 0 ? Number((item.selectedValue / daysWithCaptures).toFixed(1)) : 0
      };
    });
  }, [harvests, selectedSeasons, category]);

  const recordSeason = useMemo(() => {
    if (seasonSummaries.length === 0) return null;
    return [...seasonSummaries].sort((a, b) => b.selectedValue - a.selectedValue)[0];
  }, [seasonSummaries]);

  const latestComparison = useMemo(() => {
    if (seasonSummaries.length < 2) return null;
    const latest = seasonSummaries[seasonSummaries.length - 1];
    const previous = seasonSummaries[seasonSummaries.length - 2];
    const diff = latest.selectedValue - previous.selectedValue;
    const pct =
      previous.selectedValue > 0
        ? ((diff / previous.selectedValue) * 100).toFixed(1)
        : latest.selectedValue > 0
          ? '100.0'
          : '0.0';
    return { latest, previous, diff, pct };
  }, [seasonSummaries]);

  const seasonalAverage = useMemo(() => {
    if (seasonSummaries.length === 0) return { perSeason: '0', perDay: '0.0', grandTotal: 0 };
    const grandTotal = seasonSummaries.reduce((sum, s) => sum + s.selectedValue, 0);
    const totalDays = seasonSummaries.reduce((sum, s) => sum + s.daysWithCaptures, 0);
    return {
      perSeason: (grandTotal / seasonSummaries.length).toFixed(0),
      perDay: totalDays > 0 ? (grandTotal / totalDays).toFixed(1) : '0.0',
      grandTotal
    };
  }, [seasonSummaries]);

  const topSpeciesOverall = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;
    filteredByCategory.forEach((h) => {
      const canon = canonicalizeSpecies(h.species);
      map.set(canon, (map.get(canon) || 0) + h.count);
      total += h.count;
    });
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return null;
    return {
      species: sorted[0][0],
      count: sorted[0][1],
      pct: total > 0 ? ((sorted[0][1] / total) * 100).toFixed(1) : '0.0'
    };
  }, [filteredByCategory]);

  const monthlyComparisonData = useMemo(() => {
    const rows = SEASON_MONTHS.map((m) => {
      const row: Record<string, any> = {
        monthNum: m.monthNum,
        month: m.short,
        fullMonth: m.full
      };
      selectedSeasons.forEach((s) => {
        row[s] = 0;
      });
      return row;
    });

    filteredByCategory.forEach((h) => {
      if (!h.date || h.date.length < 7) return;
      const monthNum = parseInt(h.date.slice(5, 7), 10);
      const season = getSeasonKeyFromDate(h.date);
      const row = rows.find((r) => r.monthNum === monthNum);
      if (row && selectedSeasons.includes(season)) {
        row[season] = (row[season] || 0) + h.count;
      }
    });

    return rows;
  }, [filteredByCategory, selectedSeasons]);

  const weekdayComparisonData = useMemo(() => {
    const rows = WEEKDAYS.map((w) => {
      const row: Record<string, any> = {
        wd: w.wd,
        day: w.short,
        fullDay: w.full
      };
      selectedSeasons.forEach((s) => {
        row[s] = 0;
      });
      return row;
    });

    filteredByCategory.forEach((h) => {
      try {
        const parsed = parseISO(h.date);
        if (isNaN(parsed.getTime())) return;
        const wd = getDay(parsed);
        const season = getSeasonKeyFromDate(h.date);
        const row = rows.find((r) => r.wd === wd);
        if (row && selectedSeasons.includes(season)) {
          row[season] = (row[season] || 0) + h.count;
        }
      } catch {
        // skip invalid dates
      }
    });

    return rows;
  }, [filteredByCategory, selectedSeasons]);

  const speciesMatrix = useMemo(() => {
    const map = new Map<string, { species: string; isAnatide: boolean; counts: Record<string, number>; total: number }>();

    filteredByCategory.forEach((h) => {
      const species = canonicalizeSpecies(h.species);
      const season = getSeasonKeyFromDate(h.date);
      if (!map.has(species)) {
        map.set(species, {
          species,
          isAnatide: isAnatide(species),
          counts: {},
          total: 0
        });
      }
      const entry = map.get(species)!;
      entry.counts[season] = (entry.counts[season] || 0) + h.count;
      entry.total += h.count;
    });

    const query = speciesSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((row) => !query || row.species.toLowerCase().includes(query))
      .sort((a, b) => b.total - a.total || a.species.localeCompare(b.species, 'it'));
  }, [filteredByCategory, speciesSearch]);

  if (!isPrivileged) {
    return (
      <div className="flex flex-col items-center justify-center p-10 text-center">
        <AlertCircle size={64} className="text-rose-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-900">Accesso Negato</h1>
        <p className="text-slate-500 mt-1">Sezione riservata ai Soci e all'Amministratore.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-serif text-lake-green text-balance">Confronto Stagioni Venatorie</h1>
          <div className="flex items-center gap-2 text-sm text-slate-500 font-medium mt-1">
            <span>Analisi comparativa pluriennale</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{selectedSeasons.length} stagioni selezionate</span>
          </div>
        </div>

        <Link
          to="/abbattimenti"
          className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:border-lake-green hover:text-lake-green transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <ArrowLeft size={14} />
          <span>Registro Abbattimenti</span>
        </Link>
      </header>

      {/* Filters Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1.5 whitespace-nowrap">
            <Calendar size={14} className="text-lake-green" />
            Stagioni:
          </span>
          {allSeasons.map((season) => {
            const isActive = selectedSeasons.includes(season);
            const color = seasonColorMap.get(season) || '#2d5a3f';
            return (
              <button
                key={season}
                type="button"
                onClick={() => toggleSeason(season)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border flex items-center gap-2 tabular-nums',
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                )}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: isActive ? color : '#cbd5e1' }}
                />
                <span>{season}</span>
              </button>
            );
          })}
          {hiddenSeasons.size > 0 && (
            <button
              type="button"
              onClick={resetAllSeasons}
              className="px-2.5 py-1.5 text-xs font-semibold text-lake-green hover:underline cursor-pointer whitespace-nowrap"
            >
              Seleziona tutte
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setCategory('tutte')}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0',
              category === 'tutte' ? 'bg-lake-green text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Tutte
          </button>
          <button
            type="button"
            onClick={() => setCategory('anatidi')}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0',
              category === 'anatidi' ? 'bg-lake-green text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Anatidi
          </button>
          <button
            type="button"
            onClick={() => setCategory('altre')}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0',
              category === 'altre' ? 'bg-slate-800 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Altre Specie
          </button>
        </div>
      </section>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-32 animate-pulse" />
          ))}
        </div>
      ) : selectedSeasons.length === 0 || harvests.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <BarChart3 size={40} className="mx-auto text-slate-300 mb-3" />
          <p className="text-slate-700 font-bold">Nessun dato disponibile per il confronto</p>
          <p className="text-xs text-slate-400 mt-1 mb-5">
            Registra o seleziona almeno una stagione con abbattimenti salvati.
          </p>
          <Link
            to="/abbattimenti"
            className="inline-flex items-center gap-2 px-4 py-2 bg-lake-green text-white rounded-lg text-xs font-bold hover:bg-lake-green/90 transition-colors"
          >
            Vai ad Abbattimenti
          </Link>
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Stagione Record</span>
                <Trophy size={16} className="text-accent-gold" />
              </div>
              <div>
                <p className="text-2xl font-black text-slate-900 tabular-nums">
                  {recordSeason ? `${recordSeason.season}` : '—'}
                </p>
                <p className="text-sm font-bold text-lake-green tabular-nums mt-0.5">
                  {recordSeason ? `${recordSeason.selectedValue} capi` : '0 capi'}
                </p>
              </div>
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 tabular-nums flex items-center gap-1.5">
                <span>{recordSeason?.anatidi ?? 0} Anatidi</span>
                <span aria-hidden="true">·</span>
                <span>{recordSeason?.altreSpecie ?? 0} Altre</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Trend Ultime 2 Stagioni</span>
                {latestComparison ? (
                  latestComparison.diff > 0 ? (
                    <ArrowUpRight size={16} className="text-emerald-600" />
                  ) : latestComparison.diff < 0 ? (
                    <ArrowDownRight size={16} className="text-rose-600" />
                  ) : (
                    <Minus size={16} className="text-slate-400" />
                  )
                ) : null}
              </div>
              {latestComparison ? (
                <>
                  <div>
                    <p
                      className={cn(
                        'text-2xl font-black tabular-nums',
                        latestComparison.diff > 0
                          ? 'text-emerald-700'
                          : latestComparison.diff < 0
                            ? 'text-rose-700'
                            : 'text-slate-800'
                      )}
                    >
                      {latestComparison.diff > 0 ? `+${latestComparison.diff}` : latestComparison.diff} capi
                    </p>
                    <p className="text-sm font-bold text-slate-600 tabular-nums mt-0.5">
                      {latestComparison.diff > 0 ? `+${latestComparison.pct}%` : `${latestComparison.pct}%`}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 tabular-nums">
                    {latestComparison.latest.season} ({latestComparison.latest.selectedValue}) vs{' '}
                    {latestComparison.previous.season} ({latestComparison.previous.selectedValue})
                  </div>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold text-slate-400">Seleziona 2+ stagioni</p>
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-400">
                    Confronto automatico tra le ultime due
                  </div>
                </>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Media Stagionale</span>
                <BarChart3 size={16} className="text-lake-green" />
              </div>
              <div>
                <p className="text-2xl font-black text-slate-900 tabular-nums">
                  {seasonalAverage.perSeason} capi
                </p>
                <p className="text-sm font-bold text-slate-600 tabular-nums mt-0.5">
                  {seasonalAverage.grandTotal} totali nel periodo
                </p>
              </div>
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 tabular-nums">
                Media di {seasonalAverage.perDay} capi per giornata con catture
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Specie Più Prelevata</span>
              </div>
              <div>
                <p className="text-2xl font-black text-slate-900 truncate">
                  {topSpeciesOverall ? topSpeciesOverall.species : 'Nessuna'}
                </p>
                <p className="text-sm font-bold text-lake-green tabular-nums mt-0.5">
                  {topSpeciesOverall ? `${topSpeciesOverall.count} capi (${topSpeciesOverall.pct}%)` : '0 capi'}
                </p>
              </div>
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 tabular-nums">
                {speciesMatrix.length} specie rilevate nella selezione
              </div>
            </div>
          </div>

          {/* Charts Grid: Totals Comparison + Monthly Overlay */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Season Totals */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Totale Prelievo per Stagione</h2>
                  <p className="text-xs text-slate-500">
                    {category === 'tutte'
                      ? 'Confronto diretto con dettaglio Anatidi e Altre Specie'
                      : category === 'anatidi'
                        ? 'Solo Anatidi per stagione (oro = stagione record)'
                        : 'Solo Altre Specie per stagione (oro = stagione record)'}
                  </p>
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={seasonSummaries} margin={{ top: 24, right: 12, left: -16, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="season" tick={{ fontSize: 12, fill: '#334155', fontWeight: 700 }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(45, 90, 63, 0.06)' }}
                      contentStyle={{
                        backgroundColor: '#fff',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px'
                      }}
                      formatter={(value: any, name: any, item: any) => {
                        const p = item?.payload;
                        if (category === 'tutte') {
                          return [
                            `${value} capi`,
                            name === 'anatidi' ? 'Anatidi' : 'Altre Specie'
                          ];
                        }
                        return [
                          `${value} capi (media ${p?.avgPerCaptureDay ?? 0}/giorno su ${p?.daysWithCaptures ?? 0} gg)`,
                          category === 'anatidi' ? 'Anatidi' : 'Altre Specie'
                        ];
                      }}
                    />
                    {category === 'tutte' ? (
                      <>
                        <Legend
                          formatter={(val) => (val === 'anatidi' ? 'Anatidi' : 'Altre Specie')}
                          wrapperStyle={{ fontSize: '12px' }}
                        />
                        <Bar dataKey="anatidi" stackId="tot" fill="#2d5a3f" maxBarSize={68} />
                        <Bar dataKey="altreSpecie" stackId="tot" fill="#94a3b8" radius={[6, 6, 0, 0]} maxBarSize={68}>
                          <LabelList
                            dataKey="total"
                            position="top"
                            style={{ fontSize: '12px', fill: '#0f172a', fontWeight: 800 }}
                          />
                        </Bar>
                      </>
                    ) : (
                      <Bar dataKey="selectedValue" radius={[6, 6, 0, 0]} maxBarSize={68}>
                        {seasonSummaries.map((entry) => {
                          const isBest = recordSeason && entry.season === recordSeason.season && entry.selectedValue > 0;
                          const defaultFill = category === 'anatidi' ? '#2d5a3f' : '#64748b';
                          return <Cell key={`season-bar-${entry.season}`} fill={isBest ? '#c9a227' : defaultFill} />;
                        })}
                        <LabelList
                          dataKey="selectedValue"
                          position="top"
                          style={{ fontSize: '12px', fill: '#0f172a', fontWeight: 800 }}
                        />
                      </Bar>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Chart 2: Monthly Trajectory Overlay */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Andamento Mensile Comparato</h2>
                <p className="text-xs text-slate-500">
                  Curve stagionali sovrapposte mese per mese (Settembre – Gennaio)
                </p>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyComparisonData} margin={{ top: 18, right: 16, left: -16, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#334155', fontWeight: 700 }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#fff',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px'
                      }}
                      labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullMonth || _label}
                      formatter={(value: any, name: any) => [`${value} capi`, `Stagione ${name}`]}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {selectedSeasons.map((season, idx) => {
                      const color = seasonColorMap.get(season) || '#2d5a3f';
                      const isLatest = idx === selectedSeasons.length - 1;
                      return (
                        <Line
                          key={season}
                          type="monotone"
                          dataKey={season}
                          name={season}
                          stroke={color}
                          strokeWidth={isLatest ? 3 : 2}
                          dot={{ r: isLatest ? 4 : 3, fill: color }}
                          activeDot={{ r: 6 }}
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Chart 3: Weekday Comparison Across Seasons */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Confronto Giornate della Settimana</h2>
              <p className="text-xs text-slate-500">
                Rendimento di Lunedì, Mercoledì, Giovedì, Sabato e Domenica nelle diverse stagioni
              </p>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekdayComparisonData} margin={{ top: 18, right: 16, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#334155', fontWeight: 700 }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(45, 90, 63, 0.06)' }}
                    contentStyle={{
                      backgroundColor: '#fff',
                      borderRadius: '10px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px'
                    }}
                    labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullDay || _label}
                    formatter={(value: any, name: any) => [`${value} capi`, `Stagione ${name}`]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {selectedSeasons.map((season) => {
                    const color = seasonColorMap.get(season) || '#2d5a3f';
                    return (
                      <Bar
                        key={season}
                        dataKey={season}
                        name={season}
                        fill={color}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                      />
                    );
                  })}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Species x Season Comparative Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Tabella Comparativa per Specie</h2>
                <p className="text-xs text-slate-500">
                  Valori annuali a confronto con evidenziazione della stagione migliore per ogni specie
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={speciesSearch}
                  onChange={(e) => setSpeciesSearch(e.target.value)}
                  placeholder="Cerca specie..."
                  className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-lake-green"
                />
                {speciesSearch && (
                  <button
                    type="button"
                    onClick={() => setSpeciesSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500">
                    <th className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200/70">Specie</th>
                    <th className="py-3 px-3 text-slate-400 font-semibold">Gruppo</th>
                    {selectedSeasons.map((s) => (
                      <th key={s} className="py-3 px-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {s}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right tabular-nums text-slate-900">Totale</th>
                    {selectedSeasons.length >= 2 && (
                      <th className="py-3 px-4 text-right tabular-nums text-slate-500 whitespace-nowrap">
                        Var. Ultima
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {speciesMatrix.length === 0 ? (
                    <tr>
                      <td
                        colSpan={selectedSeasons.length + (selectedSeasons.length >= 2 ? 4 : 3)}
                        className="py-10 text-center text-slate-400 text-xs italic"
                      >
                        Nessuna specie corrisponde ai filtri selezionati.
                      </td>
                    </tr>
                  ) : (
                    speciesMatrix.map((row) => {
                      const values = selectedSeasons.map((s) => row.counts[s] || 0);
                      const maxVal = Math.max(...values);
                      const lastVal = selectedSeasons.length >= 2 ? row.counts[selectedSeasons[selectedSeasons.length - 1]] || 0 : 0;
                      const prevVal = selectedSeasons.length >= 2 ? row.counts[selectedSeasons[selectedSeasons.length - 2]] || 0 : 0;
                      const delta = lastVal - prevVal;

                      return (
                        <tr key={row.species} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-4 font-bold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-100 whitespace-nowrap">
                            {row.species}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                            {row.isAnatide ? 'Anatidi' : 'Altre'}
                          </td>
                          {selectedSeasons.map((s) => {
                            const val = row.counts[s] || 0;
                            const isPeak = maxVal > 0 && val === maxVal;
                            return (
                              <td
                                key={s}
                                className={cn(
                                  'py-2.5 px-4 text-right tabular-nums',
                                  val === 0
                                    ? 'text-slate-300'
                                    : isPeak
                                      ? 'font-black text-amber-900 bg-amber-50/60'
                                      : 'font-semibold text-slate-700'
                                )}
                              >
                                {val}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-4 text-right font-black text-lake-green tabular-nums">
                            {row.total}
                          </td>
                          {selectedSeasons.length >= 2 && (
                            <td
                              className={cn(
                                'py-2.5 px-4 text-right text-xs font-bold tabular-nums whitespace-nowrap',
                                delta > 0
                                  ? 'text-emerald-700'
                                  : delta < 0
                                    ? 'text-rose-700'
                                    : 'text-slate-400'
                              )}
                            >
                              {delta > 0 ? `+${delta}` : delta === 0 ? '0' : delta}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {speciesMatrix.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900 text-sm">
                      <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200/70">
                        Totale Selezione
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-500 font-semibold">
                        {category === 'tutte' ? 'Tutte' : category === 'anatidi' ? 'Anatidi' : 'Altre'}
                      </td>
                      {seasonSummaries.map((s) => (
                        <td key={s.season} className="py-3 px-4 text-right tabular-nums">
                          {s.selectedValue}
                        </td>
                      ))}
                      <td className="py-3 px-4 text-right text-lake-green tabular-nums">
                        {seasonalAverage.grandTotal}
                      </td>
                      {selectedSeasons.length >= 2 && latestComparison && (
                        <td
                          className={cn(
                            'py-3 px-4 text-right text-xs tabular-nums',
                            latestComparison.diff > 0
                              ? 'text-emerald-700'
                              : latestComparison.diff < 0
                                ? 'text-rose-700'
                                : 'text-slate-500'
                          )}
                        >
                          {latestComparison.diff > 0 ? `+${latestComparison.diff}` : latestComparison.diff}
                        </td>
                      )}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
