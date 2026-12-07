import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  Users,
  ArrowRightLeft,
  Coins,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Plus,
  BarChart3
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  Cell,
  ReferenceLine
} from 'recharts';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import { BudgetItem, Transaction, UserProfile } from '../types';
import { cn, formatUserName } from '../lib/utils';

export interface QuotistaSummaryItem extends UserProfile {
  targetQuota: number;
  paid: number;
  balance: number;
  payments: Transaction[];
}

export interface SocioCassaItem extends UserProfile {
  income: number;
  expenses: number;
  contributionsGiven: number;
  balance: number;
}

interface CashOverviewViewProps {
  seasonLabel: string;
  txs: Transaction[];
  budgetItems: BudgetItem[];
  totalIncome: number;
  totalExpense: number;
  totalBalance: number;
  budgetExpense: number;
  totalExpectedQuotas: number;
  quotistiSummary: QuotistaSummaryItem[];
  sociCassa: SocioCassaItem[];
}

const safeFormatDate = (dateStr: any, formatStr: string) => {
  try {
    if (!dateStr) return '---';
    const parsed =
      typeof dateStr?.toDate === 'function' ? dateStr.toDate() : new Date(dateStr);
    if (isNaN(parsed.getTime())) {
      return typeof dateStr === 'string' ? dateStr : '---';
    }
    return format(parsed, formatStr, { locale: it });
  } catch {
    return '---';
  }
};

const formatEuro = (amount: number, showSign = false) => {
  const abs = Math.abs(Math.round(amount)).toLocaleString('it-IT');
  if (amount < 0) return `-€${abs}`;
  if (showSign && amount > 0) return `+€${abs}`;
  return `€${abs}`;
};

export function CashOverviewView({
  seasonLabel,
  txs,
  budgetItems,
  totalIncome,
  totalExpense,
  totalBalance,
  budgetExpense,
  totalExpectedQuotas,
  quotistiSummary,
  sociCassa
}: CashOverviewViewProps) {
  const [quotistiFilter, setQuotistiFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [expandedBudgetKey, setExpandedBudgetKey] = useState<string | null>(null);
  const [expandedQuotistaUid, setExpandedQuotistaUid] = useState<string | null>(null);

  // Quotisti aggregates
  const quotistiPaidTotal = useMemo(
    () => quotistiSummary.reduce((acc, q) => acc + q.paid, 0),
    [quotistiSummary]
  );

  const quotistiRemainingToCollect = useMemo(
    () => quotistiSummary.reduce((acc, q) => acc + Math.max(0, q.balance), 0),
    [quotistiSummary]
  );

  const quotistiPaidCount = useMemo(
    () => quotistiSummary.filter(q => q.balance <= 0 && q.targetQuota > 0).length,
    [quotistiSummary]
  );

  const quotistiUnpaidCount = useMemo(
    () => quotistiSummary.filter(q => q.balance > 0).length,
    [quotistiSummary]
  );

  const otherIncome = Math.max(0, totalIncome - quotistiPaidTotal);

  // Merge budgeted expense items + actual expense categories
  const budgetVsActualRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        budgetAmount: number | null;
        actualAmount: number;
        transactions: Transaction[];
      }
    >();

    budgetItems
      .filter(b => (b.type || 'uscita') === 'uscita')
      .forEach(b => {
        const label = (b.label || 'Altro').trim();
        const key = label.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.budgetAmount = (existing.budgetAmount || 0) + b.amount;
        } else {
          map.set(key, {
            key,
            label,
            budgetAmount: b.amount,
            actualAmount: 0,
            transactions: []
          });
        }
      });

    txs
      .filter(t => t.type === 'uscita')
      .forEach(t => {
        const label = (t.category || 'Altro').trim();
        const key = label.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.actualAmount += t.amount;
          existing.transactions.push(t);
        } else {
          map.set(key, {
            key,
            label,
            budgetAmount: null,
            actualAmount: t.amount,
            transactions: [t]
          });
        }
      });

    return Array.from(map.values())
      .map(row => ({
        ...row,
        transactions: [...row.transactions].sort((a, b) =>
          (b.date || '').localeCompare(a.date || '')
        )
      }))
      .sort((a, b) => {
        const weightA = Math.max(a.budgetAmount || 0, a.actualAmount);
        const weightB = Math.max(b.budgetAmount || 0, b.actualAmount);
        return weightB - weightA;
      });
  }, [budgetItems, txs]);

  // Sum of remaining budgeted expenses not yet spent across budgeted categories
  const remainingBudgetedExpense = useMemo(() => {
    return budgetVsActualRows.reduce((acc, row) => {
      if (row.budgetAmount === null) return acc;
      return acc + Math.max(0, row.budgetAmount - row.actualAmount);
    }, 0);
  }, [budgetVsActualRows]);

  const unbudgetedExpense = useMemo(() => {
    return budgetVsActualRows.reduce((acc, row) => {
      if (row.budgetAmount !== null) return acc;
      return acc + row.actualAmount;
    }, 0);
  }, [budgetVsActualRows]);

  const budgetOverrunTotal = useMemo(() => {
    return budgetVsActualRows.reduce((acc, row) => {
      if (row.budgetAmount === null) return acc;
      return acc + Math.max(0, row.actualAmount - row.budgetAmount);
    }, 0);
  }, [budgetVsActualRows]);

  // Soci cash reconciliation
  const sociTotalBalance = useMemo(
    () => sociCassa.reduce((acc, s) => acc + s.balance, 0),
    [sociCassa]
  );
  const unassignedCashDelta = Math.round(totalBalance - sociTotalBalance);

  // Projected end-of-season balance:
  // Current cash + remaining quotas to collect from quotisti - remaining budgeted expenses
  const projectedEndBalance =
    totalBalance + quotistiRemainingToCollect - remainingBudgetedExpense;

  const filteredQuotisti = useMemo(() => {
    if (quotistiFilter === 'unpaid') return quotistiSummary.filter(q => q.balance > 0);
    if (quotistiFilter === 'paid') return quotistiSummary.filter(q => q.balance <= 0);
    return quotistiSummary;
  }, [quotistiSummary, quotistiFilter]);

  const comparisonChartData = useMemo(
    () => [
      { name: 'Entrate Incassate', value: totalIncome, color: '#047857' },
      { name: 'Quote Totali', value: totalExpectedQuotas, color: '#10b981' },
      { name: 'Uscite Sostenute', value: totalExpense, color: '#be123c' },
      { name: 'Budget Spese', value: budgetExpense, color: '#f59e0b' },
      {
        name: 'Saldo Attuale',
        value: totalBalance,
        color: totalBalance >= 0 ? '#2d4739' : '#e11d48'
      },
      {
        name: 'Stima Fine Stag.',
        value: projectedEndBalance,
        color: projectedEndBalance >= 0 ? '#0f766e' : '#be123c'
      }
    ],
    [
      totalIncome,
      totalExpectedQuotas,
      totalExpense,
      budgetExpense,
      totalBalance,
      projectedEndBalance
    ]
  );

  const budgetSpentPct =
    budgetExpense > 0 ? Math.round((totalExpense / budgetExpense) * 100) : 0;
  const quotaPct =
    totalExpectedQuotas > 0
      ? Math.round((quotistiPaidTotal / totalExpectedQuotas) * 100)
      : 100;

  return (
    <div className="space-y-6">
      {/* 1. Primary Cash Summary & Season Bridge */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-serif text-slate-900">
              Quadro Finanziario Completo · Stagione {seasonLabel}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Riepilogo unificato di entrate, uscite reali, budget preventivo, casse soci e saldi quotisti
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/spese?modal=add"
              className="px-3.5 py-2 bg-lake-green hover:bg-lake-green/90 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={14} /> Nuovo Movimento
            </Link>
            <Link
              to="/spese?modal=budget"
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Gestisci Budget
            </Link>
          </div>
        </div>

        {/* 4 Clean Core KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          {/* Saldo Cassa Attuale */}
          <div className="p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Saldo Cassa Attuale</span>
                <Wallet
                  size={16}
                  className={totalBalance < 0 ? 'text-rose-600' : 'text-lake-green'}
                />
              </div>
              <p
                className={cn(
                  'text-xl sm:text-2xl lg:text-2xl font-bold tracking-tight tabular-nums mt-2',
                  totalBalance < 0 ? 'text-rose-600' : 'text-slate-900'
                )}
              >
                {formatEuro(totalBalance)}
              </p>
            </div>
            <p className="text-xs text-slate-500 mt-3 tabular-nums">
              {totalBalance < 0 ? 'Disavanzo attuale' : 'Disponibilità netta'} · Casse soci:{' '}
              <span className="font-semibold text-slate-700">
                {formatEuro(sociTotalBalance)}
              </span>
            </p>
          </div>

          {/* Entrate vs Da Incassare */}
          <div className="p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Entrate Incassate</span>
                <TrendingUp size={16} className="text-emerald-700" />
              </div>
              <p className="text-xl sm:text-2xl lg:text-2xl font-bold tracking-tight text-emerald-700 tabular-nums mt-2">
                {formatEuro(totalIncome)}
              </p>
            </div>
            <div className="mt-3 space-y-1 text-xs text-slate-500 tabular-nums">
              <div className="flex justify-between">
                <span>Da quotisti ({quotaPct}%):</span>
                <span className="font-semibold text-slate-800">
                  {formatEuro(quotistiPaidTotal)}
                </span>
              </div>
              {otherIncome > 0 && (
                <div className="flex justify-between">
                  <span>Contributi / Altre entrate:</span>
                  <span className="font-semibold text-slate-800">
                    {formatEuro(otherIncome)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Uscite Reali vs Budget */}
          <div className="p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Uscite Sostenute</span>
                <TrendingDown size={16} className="text-rose-700" />
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <p className="text-xl sm:text-2xl lg:text-2xl font-bold tracking-tight text-rose-700 tabular-nums">
                  {formatEuro(totalExpense)}
                </p>
                {budgetExpense > 0 && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    / {formatEuro(budgetExpense)} budget
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 space-y-1.5">
              {budgetExpense > 0 && (
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      totalExpense > budgetExpense ? 'bg-rose-600' : 'bg-amber-500'
                    )}
                    style={{ width: `${Math.min(budgetSpentPct, 100)}%` }}
                  />
                </div>
              )}
              <p className="text-xs text-slate-500 tabular-nums">
                {budgetExpense === 0
                  ? 'Nessun budget spese impostato'
                  : remainingBudgetedExpense > 0
                  ? `Ancora previste da budget: ${formatEuro(remainingBudgetedExpense)}`
                  : `Budget spese raggiunto (${budgetSpentPct}%)`}
              </p>
            </div>
          </div>

          {/* Pagamenti Quotisti Residuo */}
          <div className="p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Quote Ancora da Incassare</span>
                <Users size={16} className="text-amber-600" />
              </div>
              <p
                className={cn(
                  'text-xl sm:text-2xl lg:text-2xl font-bold tracking-tight tabular-nums mt-2',
                  quotistiRemainingToCollect > 0 ? 'text-amber-700' : 'text-emerald-700'
                )}
              >
                {formatEuro(quotistiRemainingToCollect)}
              </p>
            </div>
            <p className="text-xs text-slate-500 mt-3 tabular-nums">
              {quotistiPaidCount} saldati · {quotistiUnpaidCount} da saldare · Su{' '}
              <span className="font-semibold text-slate-700">
                {formatEuro(totalExpectedQuotas)}
              </span>
            </p>
          </div>
        </div>

        {/* Ponte Previsionale (Cash Bridge Equation) */}
        <div className="bg-off-white border-t border-slate-200 px-5 py-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="text-xs font-semibold text-slate-600">
              Proiezione Fine Stagione (Saldo attuale + Quote da incassare − Uscite budget ancora previste)
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm tabular-nums">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500">Saldo attuale</span>
                <span
                  className={cn(
                    'font-bold',
                    totalBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                  )}
                >
                  {formatEuro(totalBalance)}
                </span>
              </div>
              <span className="text-slate-400 font-bold">+</span>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500">Da incassare</span>
                <span className="font-bold text-emerald-700">
                  {formatEuro(quotistiRemainingToCollect)}
                </span>
              </div>
              <span className="text-slate-400 font-bold">−</span>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500">Budget residuo</span>
                <span className="font-bold text-amber-700">
                  {formatEuro(remainingBudgetedExpense)}
                </span>
              </div>
              <span className="text-slate-400 font-bold">=</span>
              <div className="flex items-center gap-2 pl-1">
                <span className="text-xs font-semibold text-slate-600">Stima Finale</span>
                <span
                  className={cn(
                    'text-base font-extrabold px-2.5 py-0.5 rounded border',
                    projectedEndBalance >= 0
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  )}
                >
                  {formatEuro(projectedEndBalance)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Chart + Cassa dei Soci */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Confronto Visivo Flussi & Budget */}
        <section className="lg:col-span-7 bg-white rounded-lg border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
            <div>
              <h3 className="text-base font-serif text-slate-900 flex items-center gap-2">
                <BarChart3 size={18} className="text-lake-green" />
                Confronto Entrate, Uscite e Budget
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Visione immediata tra incassi reali, quote attese, spese sostenute e previsionale
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={comparisonChartData}
                margin={{ top: 24, right: 12, left: -8, bottom: 24 }}
              >
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  interval={0}
                  angle={-15}
                  textAnchor="end"
                  height={48}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={val => `€${val}`}
                  allowDecimals={false}
                />
                <ReferenceLine y={0} stroke="#cbd5e1" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#fff',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px'
                  }}
                  formatter={(val: any) => [formatEuro(Number(val)), 'Importo']}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={46}>
                  {comparisonChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="top"
                    formatter={(val: any) => formatEuro(Number(val))}
                    style={{ fontSize: '10px', fill: '#0f172a', fontWeight: 700 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Cassa dei Soci (Riconciliazione Tasche) */}
        <section className="lg:col-span-5 bg-white rounded-lg border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-3">
              <div>
                <h3 className="text-base font-serif text-slate-900 flex items-center gap-2">
                  <Wallet size={18} className="text-lake-green" />
                  Cassa dei Soci
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fondi detenuti o spese anticipate per socio
                </p>
              </div>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                Tot: {formatEuro(sociTotalBalance)}
              </span>
            </div>

            {sociCassa.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">
                Nessun socio attivo registrato.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {sociCassa.map(socio => (
                  <div
                    key={socio.uid}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {formatUserName(socio.displayName)}
                        </span>
                        <span className="text-[11px] text-slate-400 capitalize">
                          · {socio.role}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        Incassi {formatEuro(socio.income)} · Spese{' '}
                        {formatEuro(socio.expenses)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right tabular-nums">
                        <p
                          className={cn(
                            'text-base font-bold leading-tight',
                            socio.balance < 0
                              ? 'text-rose-600'
                              : socio.balance > 0
                              ? 'text-emerald-700'
                              : 'text-slate-700'
                          )}
                        >
                          {formatEuro(socio.balance)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {socio.balance < 0
                            ? 'In negativo'
                            : socio.balance > 0
                            ? 'Disponibili'
                            : 'In pari'}
                        </p>
                      </div>

                      {socio.balance < 0 ? (
                        <Link
                          to={`/spese?modal=contributo&targetUid=${socio.uid}`}
                          className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                          title="Ripiana spese anticipate"
                        >
                          <Coins size={12} /> Ripiana
                        </Link>
                      ) : socio.balance > 0 ? (
                        <Link
                          to={`/spese?modal=transfer&fromUid=${socio.uid}`}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                          title="Trasferisci cassa ad altro socio"
                        >
                          <ArrowRightLeft size={12} /> Gira
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {unassignedCashDelta !== 0 && (
            <div className="mt-3 pt-3 border-t border-slate-100 flex justify-between items-center text-xs text-amber-700 tabular-nums">
              <span>Movimenti senza socio assegnato</span>
              <span className="font-bold">{formatEuro(unassignedCashDelta, true)}</span>
            </div>
          )}
        </section>
      </div>

      {/* 3. Uscite Previste da Budget vs Uscite Reali */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-serif text-slate-900">
              Budget Uscite vs Spese Effettive
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Confronto per singola voce tra spesa prevista a budget, spesa sostenuta e residuo disponibile
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="text-slate-600">
              Budget: <strong className="text-slate-900">{formatEuro(budgetExpense)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-600">
              Speso: <strong className="text-rose-700">{formatEuro(totalExpense)}</strong>
            </span>
            {(budgetOverrunTotal > 0 || unbudgetedExpense > 0) && (
              <>
                <span className="text-slate-300">|</span>
                <span className="text-rose-700 font-semibold">
                  Extra/Fuori budget: {formatEuro(budgetOverrunTotal + unbudgetedExpense)}
                </span>
              </>
            )}
          </div>
        </div>

        {budgetVsActualRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Nessuna voce di budget o uscita registrata per questa stagione.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 text-left">
                  <th className="py-3 px-5 font-semibold">Voce di Spesa</th>
                  <th className="py-3 px-4 font-semibold text-right">Previsto Budget</th>
                  <th className="py-3 px-4 font-semibold text-right">Speso Reale</th>
                  <th className="py-3 px-4 font-semibold text-right">Residuo / Scostamento</th>
                  <th className="py-3 px-5 font-semibold w-44 hidden md:table-cell">Avanzamento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {budgetVsActualRows.map(row => {
                  const hasBudget = row.budgetAmount !== null;
                  const diff = hasBudget ? (row.budgetAmount as number) - row.actualAmount : null;
                  const pct =
                    hasBudget && (row.budgetAmount as number) > 0
                      ? Math.round((row.actualAmount / (row.budgetAmount as number)) * 100)
                      : row.actualAmount > 0
                      ? 100
                      : 0;
                  const isExpanded = expandedBudgetKey === row.key;

                  return (
                    <React.Fragment key={row.key}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-slate-900">{row.label}</span>
                              <div className="text-xs text-slate-500">
                                {row.transactions.length === 0
                                  ? 'Nessun pagamento effettuato'
                                  : `${row.transactions.length} ${
                                      row.transactions.length === 1 ? 'movimento' : 'movimenti'
                                    }`}
                                {!hasBudget && ' · Non a budget'}
                              </div>
                            </div>
                            {row.transactions.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedBudgetKey(isExpanded ? null : row.key)
                                }
                                className="text-xs font-semibold text-slate-500 hover:text-lake-green flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100 transition-colors shrink-0"
                              >
                                Dettagli
                                <ChevronDown
                                  size={14}
                                  className={cn(
                                    'transition-transform',
                                    isExpanded && 'rotate-180'
                                  )}
                                />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-700">
                          {hasBudget ? formatEuro(row.budgetAmount as number) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold text-rose-700">
                          {formatEuro(row.actualAmount)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {!hasBudget ? (
                            <span className="text-xs font-semibold text-amber-700">
                              Fuori budget ({formatEuro(row.actualAmount)})
                            </span>
                          ) : (diff as number) > 0 ? (
                            <span className="text-xs font-semibold text-emerald-700">
                              Restano {formatEuro(diff as number)}
                            </span>
                          ) : (diff as number) === 0 ? (
                            <span className="text-xs font-semibold text-slate-600">
                              Centrato (€0)
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-rose-700">
                              Sforato +{formatEuro(Math.abs(diff as number))}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-5 hidden md:table-cell">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  !hasBudget
                                    ? 'bg-amber-500'
                                    : (diff as number) < 0
                                    ? 'bg-rose-600'
                                    : row.actualAmount === 0
                                    ? 'bg-slate-200'
                                    : 'bg-lake-green'
                                )}
                                style={{ width: `${Math.min(pct, 100)}%` }}
                              />
                            </div>
                            <span className="text-xs text-slate-500 tabular-nums w-9 text-right">
                              {hasBudget ? `${pct}%` : '—'}
                            </span>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && row.transactions.length > 0 && (
                        <tr>
                          <td colSpan={5} className="bg-slate-50/80 px-5 py-3 border-t border-slate-100">
                            <div className="space-y-1.5 text-xs">
                              {row.transactions.map(t => (
                                <div
                                  key={t.id}
                                  className="flex items-center justify-between gap-4 py-1 border-b border-slate-200/60 last:border-0"
                                >
                                  <div className="min-w-0">
                                    <span className="font-semibold text-slate-800">
                                      {safeFormatDate(t.date, 'dd MMM yyyy')}
                                    </span>
                                    {t.description && (
                                      <span className="text-slate-600 ml-2">
                                        {t.description}
                                      </span>
                                    )}
                                    {(t.memberName || t.payerName) && (
                                      <span className="text-slate-400 ml-2">
                                        · Cassa: {t.memberName || t.payerName}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-bold text-rose-700 tabular-nums shrink-0">
                                    -{formatEuro(t.amount)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-bold text-sm tabular-nums">
                  <td className="py-3 px-5 text-slate-900">Totale Complessivo</td>
                  <td className="py-3 px-4 text-right text-slate-900">
                    {formatEuro(budgetExpense)}
                  </td>
                  <td className="py-3 px-4 text-right text-rose-700">
                    {formatEuro(totalExpense)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <span
                      className={
                        budgetExpense - totalExpense >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }
                    >
                      {budgetExpense - totalExpense >= 0
                        ? `Residuo ${formatEuro(budgetExpense - totalExpense)}`
                        : `Sforato +${formatEuro(totalExpense - budgetExpense)}`}
                    </span>
                  </td>
                  <td className="py-3 px-5 hidden md:table-cell text-right text-xs text-slate-600">
                    {budgetExpense > 0 ? `${budgetSpentPct}% utilizzato` : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* 4. Situazione Pagamenti dei Quotisti */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-serif text-slate-900">
              Situazione Pagamenti Quotisti
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {quotistiPaidCount} in regola · {quotistiUnpaidCount} con saldo aperto · Da
              incassare: {formatEuro(quotistiRemainingToCollect)}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setQuotistiFilter('all')}
              className={cn(
                'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                quotistiFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Tutti ({quotistiSummary.length})
            </button>
            <button
              type="button"
              onClick={() => setQuotistiFilter('unpaid')}
              className={cn(
                'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                quotistiFilter === 'unpaid'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Da Saldare ({quotistiUnpaidCount})
            </button>
            <button
              type="button"
              onClick={() => setQuotistiFilter('paid')}
              className={cn(
                'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                quotistiFilter === 'paid'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Saldati ({quotistiPaidCount})
            </button>
          </div>
        </div>

        {filteredQuotisti.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Nessun quotista in questa categoria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 text-left">
                  <th className="py-3 px-5 font-semibold">Cacciatore</th>
                  <th className="py-3 px-4 font-semibold text-right">Quota</th>
                  <th className="py-3 px-4 font-semibold text-right">Versato</th>
                  <th className="py-3 px-4 font-semibold text-right">Da Saldare</th>
                  <th className="py-3 px-5 font-semibold text-right">Stato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQuotisti.map(hunter => {
                  const isPaid = hunter.balance <= 0 && hunter.targetQuota > 0;
                  const pct =
                    hunter.targetQuota > 0
                      ? Math.min(Math.round((hunter.paid / hunter.targetQuota) * 100), 100)
                      : hunter.paid > 0
                      ? 100
                      : 0;
                  const isExpanded = expandedQuotistaUid === hunter.uid;

                  return (
                    <React.Fragment key={hunter.uid}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-slate-900">
                                {formatUserName(hunter.displayName)}
                              </span>
                              <div className="text-xs text-slate-500">
                                Turni:{' '}
                                {(hunter.assignedDaysOfWeek || []).length > 0
                                  ? (hunter.assignedDaysOfWeek || [])
                                      .map(
                                        d =>
                                          ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'][d]
                                      )
                                      .join(', ')
                                  : 'Nessun turno fisso'}
                                {hunter.payments.length > 0 &&
                                  ` · ${hunter.payments.length} ${
                                    hunter.payments.length === 1
                                      ? 'versamento'
                                      : 'versamenti'
                                  }`}
                              </div>
                            </div>
                            {hunter.payments.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedQuotistaUid(isExpanded ? null : hunter.uid)
                                }
                                className="text-xs font-semibold text-slate-500 hover:text-lake-green flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100 transition-colors shrink-0"
                              >
                                Storico
                                <ChevronDown
                                  size={14}
                                  className={cn(
                                    'transition-transform',
                                    isExpanded && 'rotate-180'
                                  )}
                                />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-700">
                          {formatEuro(hunter.targetQuota)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold text-emerald-700">
                          {formatEuro(hunter.paid)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold">
                          {hunter.balance > 0 ? (
                            <span className="text-rose-600">
                              {formatEuro(hunter.balance)}
                            </span>
                          ) : (
                            <span className="text-emerald-700">€0</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            {isPaid ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 size={14} /> Saldato
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700">
                                <AlertCircle size={14} /> {pct}% versato
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && hunter.payments.length > 0 && (
                        <tr>
                          <td colSpan={5} className="bg-slate-50/80 px-5 py-3 border-t border-slate-100">
                            <div className="space-y-1.5 text-xs">
                              {hunter.payments.map(p => (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between gap-4 py-1 border-b border-slate-200/60 last:border-0"
                                >
                                  <div>
                                    <span className="font-semibold text-slate-800">
                                      {safeFormatDate(p.date, 'dd MMM yyyy')}
                                    </span>
                                    {p.description && (
                                      <span className="text-slate-500 ml-2">
                                        {p.description}
                                      </span>
                                    )}
                                    {p.memberName && (
                                      <span className="text-slate-400 ml-2">
                                        · Incassato da: {p.memberName}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-bold text-emerald-700 tabular-nums">
                                    +{formatEuro(p.amount)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-bold text-sm tabular-nums">
                  <td className="py-3 px-5 text-slate-900">Totale Quote Quotisti</td>
                  <td className="py-3 px-4 text-right text-slate-900">
                    {formatEuro(totalExpectedQuotas)}
                  </td>
                  <td className="py-3 px-4 text-right text-emerald-700">
                    {formatEuro(quotistiPaidTotal)}
                  </td>
                  <td className="py-3 px-4 text-right text-rose-700">
                    {formatEuro(quotistiRemainingToCollect)}
                  </td>
                  <td className="py-3 px-5 text-right text-xs text-slate-600">
                    {quotaPct}% incassato
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
