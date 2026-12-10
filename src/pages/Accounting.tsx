import React, { useState, useEffect } from 'react';
import { 
  addTransaction, 
  deleteTransaction,
  updateTransaction,
  subscribeToTransactions, 
  subscribeToHuntingDays,
  subscribeToUsers,
  subscribeToBudgetItems,
  addBudgetItem,
  updateBudgetItem,
  deleteBudgetItem,
  updateUserProfile
} from '../services';
import { Transaction, HuntingDay, UserProfile, BudgetItem } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useSeason } from '../contexts/SeasonContext';
import {
  getBudgetItemsForSeason,
  getDefaultDateForSeason,
  getPreviousSeasonKey,
  getSeasonKeyFromDate,
  getSeasonStartEnd,
  getTransactionSeason,
  getUserQuotaForSeason
} from '../lib/seasons';
import { 
  Plus, Wallet, TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, X, 
  User as UserIcon, Calendar as CalendarIcon, Settings, ChevronRight, CheckCircle2, 
  BarChart3, Target, PieChart, Trash2, Edit2, Save, ArrowRightLeft, Coins, Users, AlertTriangle, Copy 
} from 'lucide-react';
import { cn, formatUserName } from '../lib/utils';
import { format, parseISO, getDay, isWithinInterval } from 'date-fns';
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

export function Accounting() {
  const { profile } = useAuth();
  const { selectedSeason, systemActiveSeason, availableSeasons, settings } = useSeason();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [activeModal, setActiveModal] = useState<'quota' | 'budget' | 'add' | 'transfer' | 'contributo' | null>(() => {
    const m = searchParams.get('modal') || searchParams.get('action');
    if (m === 'quota' || m === 'budget' || m === 'add' || m === 'transfer' || m === 'contributo') return m;
    return null;
  });
  
  const showAdd = activeModal === 'add';
  const showQuotaConfig = activeModal === 'quota';
  const showBudgetConfig = activeModal === 'budget';
  const showTransfer = activeModal === 'transfer';
  const showContributo = activeModal === 'contributo';

  const handleToggleModal = (modalName: 'quota' | 'budget' | 'add' | 'transfer' | 'contributo' | null) => {
    setActiveModal(modalName);
    if (!modalName) {
      setSearchParams({});
      setEditingTransactionId(null);
    } else {
      setSearchParams({ modal: modalName });
    }
  };

  const [categorySuggestions, setCategorySuggestions] = useState<string[]>([]);
  const [huntingDays, setHuntingDays] = useState<HuntingDay[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  const [editingBudgetItemId, setEditingBudgetItemId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [editingTransactionId, setEditingTransactionId] = useState<string | null>(null);
  const [copyingBudget, setCopyingBudget] = useState(false);

  const [newBudgetItem, setNewBudgetItem] = useState<Omit<BudgetItem, 'id'>>({
    label: '',
    amount: 0,
    type: 'uscita'
  });

  const [formData, setFormData] = useState({
    date: getDefaultDateForSeason(selectedSeason, settings),
    type: 'entrata' as 'entrata' | 'uscita' | 'trasferimento',
    category: '',
    amount: 0,
    description: '',
    huntingDayId: '',
    payerUid: '',
    payerName: '',
    memberUid: '',
    memberName: '',
    season: selectedSeason
  });

  // Dedicated state for Trasferimento Cassa tra Soci
  const [transferData, setTransferData] = useState({
    fromUid: searchParams.get('fromUid') || '',
    toUid: searchParams.get('targetUid') || '',
    amount: 0,
    date: getDefaultDateForSeason(selectedSeason, settings),
    description: '',
    season: selectedSeason
  });

  // Dedicated state for Contributo Spese Soci (Ripianamento Soci in negativo)
  const [contributoData, setContributoData] = useState({
    fromUid: '',
    targetUid: searchParams.get('targetUid') || '',
    amount: 0,
    date: getDefaultDateForSeason(selectedSeason, settings),
    description: '',
    season: selectedSeason
  });

  // Sync state if URL query params change
  useEffect(() => {
    const modalParam = searchParams.get('modal') || searchParams.get('action');
    if (modalParam === 'transfer' || modalParam === 'contributo' || modalParam === 'add' || modalParam === 'budget' || modalParam === 'quota') {
      setActiveModal(modalParam);
    }
    const targetUid = searchParams.get('targetUid');
    if (targetUid) {
      setContributoData(prev => ({ ...prev, targetUid }));
      setTransferData(prev => ({ ...prev, toUid: targetUid }));
    }
    const fromUid = searchParams.get('fromUid');
    if (fromUid) {
      setTransferData(prev => ({ ...prev, fromUid }));
      setContributoData(prev => ({ ...prev, fromUid }));
    }
  }, [searchParams]);

  const seasonTxs = React.useMemo(
    () => items.filter(t => getTransactionSeason(t, systemActiveSeason) === selectedSeason),
    [items, selectedSeason, systemActiveSeason]
  );

  const seasonBudgetItems = React.useMemo(
    () => getBudgetItemsForSeason(budgetItems, selectedSeason),
    [budgetItems, selectedSeason]
  );

  const prevSeasonKey = getPreviousSeasonKey(selectedSeason);
  const prevSeasonBudgetItems = React.useMemo(
    () => getBudgetItemsForSeason(budgetItems, prevSeasonKey),
    [budgetItems, prevSeasonKey]
  );

  useEffect(() => {
    const defaultDate = getDefaultDateForSeason(selectedSeason, settings);
    if (!editingTransactionId) {
      setFormData(prev => ({ ...prev, season: selectedSeason, date: defaultDate }));
    }
    setTransferData(prev => ({ ...prev, season: selectedSeason, date: defaultDate }));
    setContributoData(prev => ({ ...prev, season: selectedSeason, date: defaultDate }));
  }, [selectedSeason, settings]);

  const getSortedBudgetCategories = (type: 'entrata' | 'uscita' | 'trasferimento', itemsList: BudgetItem[]) => {
    if (type === 'trasferimento') return [];
    return itemsList
      .filter(b => (b.type || 'uscita') === type)
      .sort((a, b) => {
        if (type === 'entrata') {
          const isAStagionale = a.label.trim().toLowerCase().includes('stagional');
          const isBStagionale = b.label.trim().toLowerCase().includes('stagional');
          if (isAStagionale && !isBStagionale) return -1;
          if (!isAStagionale && isBStagionale) return 1;
        }
        return (a.label || '').localeCompare(b.label || '');
      });
  };

  const availableBudgetCategories = getSortedBudgetCategories(formData.type, seasonBudgetItems);

  const handleTypeChange = (newType: 'entrata' | 'uscita' | 'trasferimento') => {
    if (newType === 'trasferimento') {
      setFormData({
        ...formData,
        type: newType,
        category: 'Trasferimento Cassa Soci',
        payerUid: formData.payerUid || profile?.uid || '',
        memberUid: formData.memberUid || ''
      });
      return;
    }
    const cats = getSortedBudgetCategories(newType, seasonBudgetItems);
    const isCurrentValid = cats.some(c => c.label === formData.category);
    setFormData({
      ...formData,
      type: newType,
      category: isCurrentValid ? formData.category : (cats[0]?.label || '')
    });
  };

  const getCategoryActual = (label: string, type: 'entrata' | 'uscita') => {
    return seasonTxs
      .filter(t => t.type === type && (t.category || '').trim().toLowerCase() === label.trim().toLowerCase())
      .reduce((acc, t) => acc + t.amount, 0);
  };

  const isPrivileged = profile?.role === 'admin' || profile?.role === 'socio';

  useEffect(() => {
    if (!isPrivileged) {
      setLoading(false);
      return;
    }
    const unsubTx = subscribeToTransactions((data) => {
      setItems(data);
      const uniqueCats = Array.from(new Set(data.map(i => i.category))).sort();
      setCategorySuggestions(uniqueCats);
      setLoading(false);
    });

    const unsubDays = subscribeToHuntingDays(setHuntingDays);
    const unsubUsers = subscribeToUsers(setUsers);
    const unsubBudget = subscribeToBudgetItems((bItems) => {
      setBudgetItems(bItems);
      setFormData(prev => {
        const scoped = getBudgetItemsForSeason(bItems, prev.season || selectedSeason);
        if (!prev.category && scoped.length > 0) {
          const sorted = getSortedBudgetCategories(prev.type, scoped);
          if (sorted.length > 0) return { ...prev, category: sorted[0].label };
        }
        return prev;
      });
    });

    return () => {
      unsubTx();
      unsubDays();
      unsubUsers();
      unsubBudget();
    };
  }, [isPrivileged]);

  const totalIncome = seasonTxs.filter(i => i.type === 'entrata').reduce((acc, i) => acc + i.amount, 0);
  const totalExpense = seasonTxs.filter(i => i.type === 'uscita').reduce((acc, i) => acc + i.amount, 0);
  const balance = totalIncome - totalExpense;

  const expenseChartData = React.useMemo(() => {
    const map = new Map<string, number>();
    seasonTxs.filter(t => t.type === 'uscita').forEach(t => {
      const cat = (t.category || 'Altro').trim();
      map.set(cat, (map.get(cat) || 0) + t.amount);
    });
    const totalExp = totalExpense > 0 ? totalExpense : 1;
    return Array.from(map.entries())
      .map(([category, amount]) => {
        const percentage = ((amount / totalExp) * 100).toFixed(1);
        return {
          category,
          amount,
          percentage,
          labelDisplay: `€${amount.toLocaleString()} (${percentage}%)`
        };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [seasonTxs, totalExpense]);

  // Budget Calculations
  const budgetIncome = seasonBudgetItems.filter(b => b.type === 'entrata').reduce((acc, b) => acc + b.amount, 0);
  const budgetExpense = seasonBudgetItems.filter(b => b.type === 'uscita').reduce((acc, b) => acc + b.amount, 0);
  const budgetBalance = budgetIncome - budgetExpense;

  const [editingQuotaHunter, setEditingQuotaHunter] = useState<UserProfile | null>(null);
  const [editingQuotaValue, setEditingQuotaValue] = useState<number>(0);
  const [savingQuota, setSavingQuota] = useState(false);

  const handleSaveHunterQuota = async () => {
    if (!editingQuotaHunter) return;
    setSavingQuota(true);
    try {
      const quotaVal = Number(editingQuotaValue) || 0;
      const updates: Partial<UserProfile> = {
        seasonalQuotas: {
          ...(editingQuotaHunter.seasonalQuotas || {}),
          [selectedSeason]: quotaVal
        }
      };
      if (selectedSeason === systemActiveSeason) {
        updates.seasonalQuota = quotaVal;
      }
      await updateUserProfile(editingQuotaHunter.uid, updates);
      setEditingQuotaHunter(null);
    } catch (err) {
      console.error("Error updating hunter quota:", err);
    } finally {
      setSavingQuota(false);
    }
  };

  const getHuntersSummary = () => {
    const activeHunters = users.filter(u => {
      if (!u.isActive) return false;
      const q = getUserQuotaForSeason(u, selectedSeason, systemActiveSeason);
      return u.role === 'quotista' || q > 0;
    });

    return activeHunters
      .map(u => {
        const targetQuota = getUserQuotaForSeason(u, selectedSeason, systemActiveSeason);

        const paid = seasonTxs
          .filter(t => t.type === 'entrata' && t.payerUid === u.uid)
          .reduce((acc, t) => acc + t.amount, 0);

        return {
          ...u,
          targetQuota,
          paid,
          balance: targetQuota - paid
        };
      })
      .sort((a, b) => b.balance - a.balance);
  };

  // Logic to get participants for a specific day (re-using calendar logic)
  const getParticipantsForDay = (dateStr: string) => {
    if (!dateStr) return [];
    const date = parseISO(dateStr);
    const dayOfWeek = getDay(date);
    
    const list: { uid: string, displayName: string, type: 'socio' | 'quotista' }[] = [];
    
    // 1. Manual assignments
    huntingDays.filter(d => d.date === dateStr).forEach(d => {
      list.push({ uid: d.assignedToUid, displayName: d.assignedToName, type: d.type });
    });

    // 2. Automatic recurring assignments
    const isInSeason = (d: Date) => {
      try {
        const bounds = getSeasonStartEnd(getSeasonKeyFromDate(dateStr), settings);
        return isWithinInterval(d, {
          start: parseISO(bounds.start),
          end: parseISO(bounds.end)
        });
      } catch (e) {
        return true;
      }
    };

    if (isInSeason(date)) {
      users.filter(u => u.isActive && (u.assignedDaysOfWeek || []).includes(dayOfWeek)).forEach(u => {
        if (!list.some(m => m.uid === u.uid)) {
          list.push({
            uid: u.uid,
            displayName: u.displayName,
            type: u.role === "quotista" ? "quotista" : "socio"
          });
        }
      });
    }
    return list;
  };

  const getDayTotalExpenses = (dayId: string) => {
    return seasonTxs
      .filter(t => t.type === 'uscita' && t.huntingDayId === dayId)
      .reduce((acc, t) => acc + t.amount, 0);
  };

  const getSociSummary = () => {
    const activeSoci = users.filter(u => u.isActive && (u.role === 'socio' || u.role === 'admin'));
    return activeSoci.map(s => {
      // 1. Incassi ricevuti in cassa da questo socio (quote dei cacciatori, contributi ricevuti)
      const incomeReceived = seasonTxs
        .filter(t => t.type === 'entrata' && t.memberUid === s.uid)
        .reduce((acc, t) => acc + t.amount, 0);

      // 2. Spese lago anticipate/pagate dal socio di tasca propria
      const expensesPaid = seasonTxs
        .filter(t => t.type === 'uscita' && t.memberUid === s.uid)
        .reduce((acc, t) => acc + t.amount, 0);

      // 3. Trasferimenti di cassa ricevuti da altri soci
      const transfersReceived = seasonTxs
        .filter(t => t.type === 'trasferimento' && t.memberUid === s.uid)
        .reduce((acc, t) => acc + t.amount, 0);

      // 4. Trasferimenti di cassa inviati ad altri soci
      const transfersSent = seasonTxs
        .filter(t => t.type === 'trasferimento' && t.payerUid === s.uid)
        .reduce((acc, t) => acc + t.amount, 0);

      // 5. Contributi personali messi out-of-pocket da questo socio a favore di altri soci o per pareggiare spese
      const contributionsPaid = seasonTxs
        .filter(t => t.type === 'entrata' && t.payerUid === s.uid && (t.category.toLowerCase().includes('contribut') || t.category.toLowerCase().includes('ripian')))
        .reduce((acc, t) => acc + t.amount, 0);

      // Saldo Cassa Effettivo del Socio nel Lago:
      // (Soldi incassati o ricevuti da trasferimenti) - (Spese anticipate o trasferimenti inviati)
      const currentBalance = (incomeReceived + transfersReceived) - (expensesPaid + transfersSent);

      return {
        ...s,
        incomeReceived,
        expensesPaid,
        transfersReceived,
        transfersSent,
        contributionsPaid,
        currentBalance
      };
    }).sort((a, b) => a.currentBalance - b.currentBalance);
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!transferData.fromUid || !transferData.toUid) {
      alert("Seleziona sia il socio mittente che il socio destinatario.");
      return;
    }
    if (transferData.fromUid === transferData.toUid) {
      alert("Il socio mittente e il destinatario non possono coincidere.");
      return;
    }
    if (transferData.amount <= 0) {
      alert("Inserisci un importo valido maggiore di zero.");
      return;
    }

    const fromUser = users.find(u => u.uid === transferData.fromUid);
    const toUser = users.find(u => u.uid === transferData.toUid);

    try {
      await addTransaction({
        type: 'trasferimento',
        category: 'Trasferimento Cassa Soci',
        amount: transferData.amount,
        date: transferData.date,
        payerUid: transferData.fromUid,
        payerName: fromUser?.displayName || 'Socio',
        memberUid: transferData.toUid,
        memberName: toUser?.displayName || 'Socio',
        description: transferData.description || `Trasferimento cassa da ${fromUser?.displayName || 'Socio'} a ${toUser?.displayName || 'Socio'}`,
        season: transferData.season || selectedSeason,
        createdBy: profile.uid
      });

      setTransferData({
        fromUid: '',
        toUid: '',
        amount: 0,
        date: getDefaultDateForSeason(selectedSeason, settings),
        description: '',
        season: selectedSeason
      });
      handleToggleModal(null);
    } catch (err: any) {
      console.error(err);
      alert("Errore durante il trasferimento: " + (err.message || "Errore sconosciuto"));
    }
  };

  const handleContributoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!contributoData.fromUid) {
      alert("Seleziona il socio che versa il contributo.");
      return;
    }
    if (!contributoData.targetUid) {
      alert("Seleziona il socio che riceve il contributo per ripianare le spese.");
      return;
    }
    if (contributoData.amount <= 0) {
      alert("Inserisci un importo valido maggiore di zero.");
      return;
    }

    const fromUser = users.find(u => u.uid === contributoData.fromUid);
    const targetUser = users.find(u => u.uid === contributoData.targetUid);

    try {
      await addTransaction({
        type: 'entrata',
        category: 'Contributo Soci (Ripianamento Spese)',
        amount: contributoData.amount,
        date: contributoData.date,
        payerUid: contributoData.fromUid,
        payerName: fromUser?.displayName || 'Socio',
        memberUid: contributoData.targetUid,
        memberName: targetUser?.displayName || 'Socio',
        description: contributoData.description || `Contributo di ${fromUser?.displayName || 'Socio'} a favore di ${targetUser?.displayName || 'Socio'} per ripianamento spese`,
        season: contributoData.season || selectedSeason,
        createdBy: profile.uid
      });

      setContributoData({
        fromUid: '',
        targetUid: '',
        amount: 0,
        date: getDefaultDateForSeason(selectedSeason, settings),
        description: '',
        season: selectedSeason
      });
      handleToggleModal(null);
    } catch (err: any) {
      console.error(err);
      alert("Errore durante la registrazione del contributo: " + (err.message || "Errore sconosciuto"));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    
    // Auto-populate payerName if payerUid is selected
    const finalData = { ...formData, season: formData.season || selectedSeason };
    if (finalData.payerUid) {
      const u = users.find(user => user.uid === finalData.payerUid);
      if (u) finalData.payerName = u.displayName;
    }
    
    // Auto-populate memberName if memberUid is selected
    if (finalData.memberUid) {
      const u = users.find(user => user.uid === finalData.memberUid);
      if (u) finalData.memberName = u.displayName;
    } else if ((profile?.role === 'socio' || profile?.role === 'admin') && finalData.type !== 'trasferimento') {
      // Default to current socio/admin if not set
      finalData.memberUid = profile.uid;
      finalData.memberName = profile.displayName;
    }

    if (finalData.type === 'trasferimento') {
      finalData.category = 'Trasferimento Cassa Soci';
      if (!finalData.payerUid || !finalData.memberUid) {
        alert("Per un trasferimento seleziona sia il socio mittente che il socio destinatario.");
        return;
      }
      if (finalData.payerUid === finalData.memberUid) {
        alert("Il socio mittente e il destinatario non possono coincidere.");
        return;
      }
    }

    try {
      if (editingTransactionId) {
          await updateTransaction(editingTransactionId, {
            ...finalData,
          });
          setEditingTransactionId(null);
      } else {
          await addTransaction({
            ...finalData,
            createdBy: profile.uid
          });
      }
      setFormData({ 
        date: getDefaultDateForSeason(selectedSeason, settings),
        type: 'entrata',
        category: '', 
        amount: 0, 
        description: '',
        huntingDayId: '',
        payerUid: '',
        payerName: '',
        memberUid: '',
        memberName: '',
        season: selectedSeason
      });
      handleToggleModal(null);
    } catch (err: any) {
      console.error(err);
      alert("Errore durante il salvataggio: " + (err.message || "Errore sconosciuto"));
    }
  };

  if (!isPrivileged) {
    return (
      <div className="flex flex-col items-center justify-center p-10 text-center">
        <AlertTriangle size={64} className="text-rose-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-900">Accesso Negato</h1>
        <p className="text-slate-500">Sezione riservata ai Soci e all'Amministratore.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-serif text-lake-green">Contabilità & Spese</h1>
            <span className="text-xs font-black uppercase tracking-wider bg-lake-green/10 text-lake-green border border-lake-green/20 px-2.5 py-0.5 rounded">
              Stagione {selectedSeason}
            </span>
          </div>
          <p className="text-slate-gray font-medium">Monitoraggio flussi finanziari del lago • Stagione {selectedSeason}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {(profile?.role === 'socio' || profile?.role === 'admin') && (
            <>
              <button 
                onClick={() => {
                  setContributoData({
                    fromUid: profile.uid,
                    targetUid: '',
                    amount: 0,
                    date: getDefaultDateForSeason(selectedSeason, settings),
                    description: '',
                    season: selectedSeason
                  });
                  handleToggleModal('contributo');
                }}
                className="px-3.5 py-2.5 rounded font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all bg-amber-500 hover:bg-amber-600 text-white shadow-sm active:scale-95"
                title="I soci mettono soldi per coprire le spese dell'anno"
              >
                <Coins size={15} />
                <span>+ Contributo Spese</span>
              </button>
              <button 
                onClick={() => {
                  setTransferData({
                    fromUid: profile.uid,
                    toUid: '',
                    amount: 0,
                    date: getDefaultDateForSeason(selectedSeason, settings),
                    description: '',
                    season: selectedSeason
                  });
                  handleToggleModal('transfer');
                }}
                className="px-3.5 py-2.5 rounded font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all bg-purple-600 hover:bg-purple-700 text-white shadow-sm active:scale-95"
                title="Trasferisci disponibilità di cassa ad un altro socio"
              >
                <ArrowRightLeft size={15} />
                <span>⇄ Trasferimento Cassa</span>
              </button>
              <button 
                onClick={() => handleToggleModal(showBudgetConfig ? null : 'budget')}
                className={cn(
                  "px-3.5 py-2.5 rounded font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all border shadow-sm",
                  showBudgetConfig ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-lake-green hover:text-lake-green"
                )}
              >
                <PieChart size={15} />
                {showBudgetConfig ? 'Chiudi Budget' : 'Budget'}
              </button>
              <button 
                onClick={() => handleToggleModal(showQuotaConfig ? null : 'quota')}
                className={cn(
                  "px-3.5 py-2.5 rounded font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all border shadow-sm",
                  showQuotaConfig ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-lake-green hover:text-lake-green"
                )}
              >
                <Settings size={15} />
                {showQuotaConfig ? 'Chiudi Quote' : 'Quote Giornaliere'}
              </button>
            </>
          )}
        </div>
      </header>

      {showQuotaConfig && (
        <section className="card-polish !border-t-lake-green animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
            <div>
              <h3 className="text-lg font-serif text-lake-green">Riepilogo Quote Giornaliere • {selectedSeason}</h3>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                La quota di ogni giorno è la somma delle quote individuali della stagione {selectedSeason} nei profili dei cacciatori
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 bg-emerald-50 rounded border border-emerald-100 text-[10px] font-bold text-emerald-700">
                MERCOLEDÌ E SABATO: GIORNATE SOCI (eventuali cacciatori ammessi con quota vengono inclusi nel totale)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-4">
            {['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'].map((day, idx) => {
              const isSilence = idx === 2 || idx === 5;
              const isSocioDay = idx === 3 || idx === 6;

              // Hunters assigned by recurring weekday strictly in their profile
              const recurringHunters = users.filter(u => {
                if (!u.isActive || !(u.assignedDaysOfWeek || []).includes(idx)) return false;
                const q = getUserQuotaForSeason(u, selectedSeason, systemActiveSeason);
                return u.role === 'quotista' || q > 0;
              });

              // Combine all hunters for this weekday: strictly based on profile indications
              const huntersList: { uid: string; name: string; quota: number; isSocioAdmitted?: boolean }[] = [];
              recurringHunters.forEach(u => {
                huntersList.push({
                  uid: u.uid,
                  name: u.displayName,
                  quota: getUserQuotaForSeason(u, selectedSeason, systemActiveSeason),
                  isSocioAdmitted: isSocioDay
                });
              });

              const dayTotalQuota = huntersList.reduce((acc, h) => acc + h.quota, 0);

              return (
                <div key={day} className={cn(
                  "p-4 rounded-lg border transition-all flex flex-col justify-between min-h-[160px]",
                  isSilence 
                    ? "bg-slate-50 border-slate-100 opacity-60" 
                    : isSocioDay 
                      ? "bg-blue-50/40 border-blue-100 hover:border-blue-400 group" 
                      : "bg-off-white border-slate-200 hover:border-lake-green group"
                )}>
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <p className="text-[11px] font-black uppercase tracking-widest text-slate-700">{day}</p>
                      <span className={cn(
                        "text-[8px] font-black uppercase px-1.5 py-0.5 rounded",
                        isSocioDay ? "bg-blue-100 text-blue-800" : isSilence ? "bg-slate-200 text-slate-500" : "bg-emerald-100 text-emerald-800"
                      )}>
                        {huntersList.length} {huntersList.length === 1 ? 'cacciatore' : 'cacciatori'}
                      </span>
                    </div>

                    <div className="my-2 p-2 bg-white rounded border border-slate-100 shadow-xs">
                      <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">Quota Giornaliera</span>
                      <p className="text-base font-black text-slate-900">€{dayTotalQuota.toLocaleString()}</p>
                    </div>

                    {huntersList.length > 0 ? (
                      <div className="space-y-1 mt-2 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                        {huntersList.map(h => (
                          <div key={h.uid} className="flex justify-between items-center text-[9px] py-0.5 border-b border-slate-50 last:border-0">
                            <span className="font-semibold text-slate-700 truncate max-w-[90px]">{formatUserName(h.name)}</span>
                            <span className="font-black text-lake-green">€{h.quota.toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[9px] text-slate-400 italic mt-2">
                        {isSilence ? 'Silenzio Venatorio' : isSocioDay ? 'Nessun cacciatore esterno con quota' : 'Nessun cacciatore assegnato'}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 mt-2 border-t border-slate-100/60">
                    {isSilence && <p className="text-[8px] text-slate-400 font-bold uppercase tracking-tighter">Silenzio Venatorio</p>}
                    {isSocioDay && (
                      <p className="text-[8px] text-blue-600 font-black uppercase tracking-tighter">
                        Giornata Soci {huntersList.length > 0 ? '(con cacciatori a quota)' : ''}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 p-3 bg-amber-50/70 border border-amber-200/60 rounded-lg flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              ℹ️ <strong>Nota contabile:</strong> La quota di ogni giornata e il totale delle quote sono impostati <strong>esclusivamente</strong> dalle indicazioni nei profili dei cacciatori (turni di caccia e quota stagionale). Eventuali cacciatori inseriti nel calendario in date diverse dal loro turno cacciano come ospiti/fuori turno e non modificano il totale delle quote della giornata.
            </span>
          </div>
        </section>
      )}

      {showBudgetConfig && (
        <section className="card-polish !border-t-purple-600 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
            <div>
              <h3 className="text-lg font-serif text-slate-900">Budget Preventivo Annuale • {selectedSeason}</h3>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                Definisci le previsioni di spesa e di entrata per la stagione {selectedSeason}
              </p>
            </div>
            {profile?.role === 'admin' && seasonBudgetItems.length === 0 && prevSeasonBudgetItems.length > 0 && (
              <button
                type="button"
                disabled={copyingBudget}
                onClick={async () => {
                  setCopyingBudget(true);
                  try {
                    await Promise.all(
                      prevSeasonBudgetItems.map(b =>
                        addBudgetItem({
                          label: b.label,
                          amount: b.amount,
                          type: b.type || 'uscita',
                          season: selectedSeason
                        })
                      )
                    );
                  } finally {
                    setCopyingBudget(false);
                  }
                }}
                className="px-3 py-2 rounded bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700 font-black text-[10px] uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <Copy size={13} />
                {copyingBudget ? 'Copiatura...' : `Copia voci budget da ${prevSeasonKey}`}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              {profile?.role === 'admin' ? (
                <>
                  <div className="flex items-center gap-2 text-xs font-black text-slate-400 uppercase tracking-widest">
                    {editingBudgetItemId ? <Edit2 size={14} className="text-purple-600" /> : <Plus size={14} className="text-emerald-500" />} 
                    {editingBudgetItemId ? 'Modifica Voce di Budget' : 'Aggiungi Voce di Budget'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      <input 
                        type="text"
                        placeholder="Descrizione (es. Mangime, Affitto...)"
                        value={newBudgetItem.label}
                        onChange={e => setNewBudgetItem({...newBudgetItem, label: e.target.value})}
                        className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold outline-none focus:border-purple-600"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <div className="relative">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 italic">€</span>
                        <input 
                          type="number"
                          placeholder="Importo"
                          value={newBudgetItem.amount || ''}
                          onFocus={(e) => e.target.select()}
                          onChange={e => setNewBudgetItem({...newBudgetItem, amount: parseFloat(e.target.value) || 0})}
                          className="w-full bg-off-white border border-slate-200 rounded pl-6 pr-2 py-2 text-xs font-bold outline-none focus:border-purple-600"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-3">
                      <select 
                        value={newBudgetItem.type}
                        onChange={e => setNewBudgetItem({...newBudgetItem, type: e.target.value as any})}
                        className="w-full bg-off-white border border-slate-200 rounded px-2 py-2 text-xs font-bold outline-none focus:border-purple-600"
                      >
                        <option value="entrata">Entrata</option>
                        <option value="uscita">Uscita</option>
                      </select>
                    </div>
                    <div className="sm:col-span-1 flex gap-1">
                      <button 
                        onClick={async () => {
                          if (!newBudgetItem.label || !newBudgetItem.amount) return;
                          if (editingBudgetItemId) {
                            await updateBudgetItem(editingBudgetItemId, { ...newBudgetItem, season: selectedSeason });
                            setEditingBudgetItemId(null);
                          } else {
                            await addBudgetItem({ ...newBudgetItem, season: selectedSeason });
                          }
                          setNewBudgetItem({ label: '', amount: 0, type: 'uscita' });
                        }}
                        className={cn(
                          "flex-1 aspect-square rounded flex items-center justify-center transition-colors shadow-sm",
                          editingBudgetItemId ? "bg-purple-600 text-white hover:bg-purple-700" : "bg-emerald-600 text-white hover:bg-emerald-700"
                        )}
                        title={editingBudgetItemId ? "Aggiorna" : "Aggiungi"}
                      >
                        {editingBudgetItemId ? <Save size={16} /> : <Plus size={16} />}
                      </button>
                      {editingBudgetItemId && (
                        <button 
                          onClick={() => {
                            setEditingBudgetItemId(null);
                            setNewBudgetItem({ label: '', amount: 0, type: 'uscita' });
                          }}
                          className="flex-1 aspect-square bg-slate-200 text-slate-500 rounded flex items-center justify-center hover:bg-slate-300 transition-colors"
                          title="Annulla"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-3.5 bg-slate-50 border border-slate-200/60 rounded-lg text-xs text-slate-500 font-bold italic text-center">
                  Inserimento e modifiche del budget sono riservati all'amministratore
                </div>
              )}

              <div className="divide-y divide-slate-100 border rounded overflow-hidden">
                {seasonBudgetItems.length === 0 ? (
                  <p className="p-10 text-center text-xs text-slate-300 font-medium italic">Nessuna voce di budget definita per {selectedSeason}</p>
                ) : (
                  seasonBudgetItems.map(item => {
                    const actual = getCategoryActual(item.label, item.type);
                    const pct = item.amount > 0 ? (actual / item.amount) * 100 : 0;
                    const isOverBudget = item.type === 'uscita' && actual > item.amount;
                    const isGoalReached = item.type === 'entrata' && actual >= item.amount;

                    return (
                      <div key={item.id} className={cn(
                        "p-3.5 flex flex-col gap-2 group hover:bg-slate-50 transition-colors",
                        editingBudgetItemId === item.id && "bg-purple-50"
                      )}>
                        <div className="flex justify-between items-start">
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="text-xs font-bold text-slate-800">{item.label}</p>
                              <span className={cn(
                                "text-[8px] font-black uppercase px-1.5 py-0.5 rounded border",
                                item.type === 'entrata' 
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              )}>
                                {item.type}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                              {item.type === 'entrata' ? 'Incassato' : 'Speso'}: <span className="font-bold text-slate-900">€{actual.toLocaleString()}</span> di €{item.amount.toLocaleString()} previsti ({pct.toFixed(0)}%)
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="text-xs font-bold text-slate-700">Prev. €{item.amount.toLocaleString()}</span>
                            {profile?.role === 'admin' && (
                              <div className="flex items-center gap-1">
                                <button 
                                  onClick={() => {
                                    setEditingBudgetItemId(item.id);
                                    setNewBudgetItem({
                                      label: item.label,
                                      amount: item.amount,
                                      type: item.type
                                    });
                                  }}
                                  className="p-1 text-slate-400 hover:text-purple-600 hover:bg-purple-50 rounded transition-colors"
                                  title="Modifica"
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button 
                                  onClick={() => deleteBudgetItem(item.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                                  title="Elimina"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Progress Bar & Status indicator */}
                        <div className="space-y-1">
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div 
                              className={cn(
                                "h-full rounded-full transition-all duration-500",
                                item.type === 'entrata'
                                  ? (isGoalReached ? "bg-emerald-500" : "bg-accent-gold")
                                  : (isOverBudget ? "bg-rose-500" : "bg-slate-700")
                              )}
                              style={{ width: `${Math.min(pct, 100)}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[9px] font-bold">
                            <span className={cn(
                              item.type === 'entrata'
                                ? (isGoalReached ? "text-emerald-600" : "text-slate-400")
                                : (isOverBudget ? "text-rose-600 font-black" : "text-slate-400")
                            )}>
                              {item.type === 'entrata'
                                ? (isGoalReached ? '✓ Obiettivo raggiunto' : `Mancano €${Math.max(0, item.amount - actual).toLocaleString()}`)
                                : (isOverBudget ? `⚠ Fuori budget di €${(actual - item.amount).toLocaleString()}` : `Disponibile residuo €${(item.amount - actual).toLocaleString()}`)}
                            </span>
                            <span className="text-slate-400">{pct.toFixed(1)}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bg-slate-900 rounded-xl p-6 text-white h-fit shadow-xl border border-white/5">
              <h4 className="text-[10px] font-black text-white/30 uppercase tracking-[0.2em] mb-6">Analisi Preventivo</h4>
              <div className="space-y-6">
                <div className="flex justify-between items-end border-b border-white/5 pb-4">
                  <div>
                    <p className="text-white/40 text-[10px] font-bold uppercase mb-1">Entrate Previste</p>
                    <p className="text-2xl font-black text-emerald-400 tracking-tighter">€{budgetIncome.toLocaleString()}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-white/40 text-[10px] font-bold uppercase mb-1">Spese Previste</p>
                    <p className="text-2xl font-black text-rose-400 tracking-tighter">€{budgetExpense.toLocaleString()}</p>
                  </div>
                </div>
                <div className="flex justify-between items-center">
                  <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest leading-none">Cassa Attesa a fine stagione</p>
                  <p className={cn("text-3xl font-black tracking-tighter", budgetBalance >= 0 ? "text-white" : "text-rose-600")}>
                    €{budgetBalance.toLocaleString()}
                  </p>
                </div>
                <p className="text-[9px] text-white/20 italic text-center pt-4 uppercase tracking-widest">I dati actual verranno confrontati con questi obiettivi nel dashboard superiore</p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Soci Cash & Expense Management Section */}
      {(profile?.role === 'socio' || profile?.role === 'admin') && !showAdd && !showQuotaConfig && !showBudgetConfig && !showTransfer && !showContributo && (
        <section className="card-polish !border-t-lake-green">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Users size={20} className="text-lake-green" />
                <h3 className="text-base sm:text-lg font-serif text-slate-900">
                  Cassa & Situazione Soci (Ripianamento Spese e Trasferimenti)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-1">
                I soci <strong className="text-slate-700">non pagano una quota annuale fissa</strong>: se le entrate dei cacciatori non coprono i costi, mettono denaro per pareggiare le spese dell'anno dandolo a chi ha anticipato fondi ed è in negativo. I soci in positivo possono trasferire cassa ad altri soci.
              </p>
            </div>
            <div className="flex items-center gap-2 self-stretch sm:self-auto shrink-0">
              <button 
                onClick={() => {
                  setContributoData({
                    fromUid: profile.uid,
                    targetUid: '',
                    amount: 0,
                    date: getDefaultDateForSeason(selectedSeason, settings),
                    description: '',
                    season: selectedSeason
                  });
                  handleToggleModal('contributo');
                }}
                className="flex-1 sm:flex-initial px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
              >
                <Coins size={14} /> + Versa Contributo
              </button>
              <button 
                onClick={() => {
                  setTransferData({
                    fromUid: profile.uid,
                    toUid: '',
                    amount: 0,
                    date: getDefaultDateForSeason(selectedSeason, settings),
                    description: '',
                    season: selectedSeason
                  });
                  handleToggleModal('transfer');
                }}
                className="flex-1 sm:flex-initial px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
              >
                <ArrowRightLeft size={14} /> ⇄ Trasferisci Cassa
              </button>
            </div>
          </div>

          {/* Quick Metrics Bar */}
          {(() => {
            const sociList = getSociSummary();
            const negativeSoci = sociList.filter(s => s.currentBalance < 0);
            const positiveSoci = sociList.filter(s => s.currentBalance > 0);
            const totalNegative = negativeSoci.reduce((acc, s) => acc + Math.abs(s.currentBalance), 0);
            const totalPositive = positiveSoci.reduce((acc, s) => acc + s.currentBalance, 0);

            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
                <div className="p-3.5 bg-rose-50/50 border border-rose-100 rounded-lg flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-rose-700">Da Ripianare (In Negativo)</span>
                    <p className="text-xl font-black text-rose-700 mt-0.5">€{totalNegative.toLocaleString()}</p>
                    <p className="text-[9px] text-rose-600/80 font-medium">{negativeSoci.length} {negativeSoci.length === 1 ? 'socio ha' : 'soci hanno'} anticipato spese</p>
                  </div>
                  <div className="p-2.5 bg-rose-100/80 rounded-full text-rose-700">
                    <AlertTriangle size={18} />
                  </div>
                </div>

                <div className="p-3.5 bg-emerald-50/50 border border-emerald-100 rounded-lg flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-emerald-700">Disponibilità Cassa (In Positivo)</span>
                    <p className="text-xl font-black text-emerald-700 mt-0.5">€{totalPositive.toLocaleString()}</p>
                    <p className="text-[9px] text-emerald-600/80 font-medium">{positiveSoci.length} {positiveSoci.length === 1 ? 'socio ha' : 'soci hanno'} fondi disponibili</p>
                  </div>
                  <div className="p-2.5 bg-emerald-100/80 rounded-full text-emerald-700">
                    <CheckCircle2 size={18} />
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200/70 rounded-lg flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Saldo Netto Cassa Soci</span>
                    <p className={cn("text-xl font-black mt-0.5", (totalPositive - totalNegative) >= 0 ? "text-slate-900" : "text-rose-700")}>
                      {(totalPositive - totalNegative) >= 0 ? `+€${(totalPositive - totalNegative).toLocaleString()}` : `-€${Math.abs(totalPositive - totalNegative).toLocaleString()}`}
                    </p>
                    <p className="text-[9px] text-slate-400 font-medium">Allineato con il saldo totale del lago</p>
                  </div>
                  <div className="p-2.5 bg-slate-200/60 rounded-full text-slate-600">
                    <Wallet size={18} />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {getSociSummary().map(socio => {
              const isNegative = socio.currentBalance < 0;
              const isPositive = socio.currentBalance > 0;

              return (
                <div 
                  key={socio.uid}
                  className={cn(
                    "p-4 rounded-xl border flex flex-col justify-between transition-all gap-4 shadow-sm",
                    isNegative 
                      ? "bg-rose-50/20 border-rose-200 hover:border-rose-300" 
                      : isPositive 
                        ? "bg-emerald-50/20 border-emerald-200 hover:border-emerald-300" 
                        : "bg-white border-slate-100 hover:border-slate-200"
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                          {formatUserName(socio.displayName)}
                        </h4>
                        <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">
                          {socio.role === 'admin' ? 'Amministratore & Socio' : 'Socio del Lago'}
                        </span>
                      </div>
                      <span className={cn(
                        "text-[9px] font-black uppercase px-2 py-0.5 rounded-full border",
                        isNegative ? "bg-rose-100 text-rose-700 border-rose-200" :
                        isPositive ? "bg-emerald-100 text-emerald-700 border-emerald-200" :
                        "bg-slate-100 text-slate-600 border-slate-200"
                      )}>
                        {isNegative ? 'In Negativo' : isPositive ? 'In Positivo' : 'In Pari'}
                      </span>
                    </div>

                    <div className={cn(
                      "p-3 rounded-lg border",
                      isNegative ? "bg-white border-rose-100" : isPositive ? "bg-white border-emerald-100" : "bg-off-white border-slate-100"
                    )}>
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Saldo Cassa Attuale</span>
                      <p className={cn(
                        "text-2xl font-black tracking-tighter mt-0.5",
                        isNegative ? "text-rose-600" : isPositive ? "text-emerald-700" : "text-slate-800"
                      )}>
                        {isNegative ? `-€${Math.abs(socio.currentBalance).toLocaleString()}` : `€${socio.currentBalance.toLocaleString()}`}
                      </p>
                      <p className="text-[9px] text-slate-500 font-medium mt-0.5">
                        {isNegative ? 'Ha anticipato spese per il lago non ancora coperte' :
                         isPositive ? 'Fondi disponibili in cassa trasferibili ad altri soci' :
                         'Tutti i pagamenti e gli incassi sono in pareggio'}
                      </p>
                    </div>

                    {/* Breakdown */}
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div className="p-2 bg-slate-50/70 rounded border border-slate-100">
                        <span className="text-slate-400 uppercase font-black text-[8px] block">Spese Anticipate</span>
                        <span className="font-bold text-rose-600">€{socio.expensesPaid.toLocaleString()}</span>
                      </div>
                      <div className="p-2 bg-slate-50/70 rounded border border-slate-100">
                        <span className="text-slate-400 uppercase font-black text-[8px] block">Incassi in Cassa</span>
                        <span className="font-bold text-emerald-600">€{socio.incomeReceived.toLocaleString()}</span>
                      </div>
                      <div className="p-2 bg-slate-50/70 rounded border border-slate-100">
                        <span className="text-slate-400 uppercase font-black text-[8px] block">Giroconti Ricevuti</span>
                        <span className="font-bold text-purple-600">+{socio.transfersReceived.toLocaleString()}</span>
                      </div>
                      <div className="p-2 bg-slate-50/70 rounded border border-slate-100">
                        <span className="text-slate-400 uppercase font-black text-[8px] block">Giroconti Inviati</span>
                        <span className="font-bold text-slate-600">-{socio.transfersSent.toLocaleString()}</span>
                      </div>
                    </div>

                    {socio.contributionsPaid > 0 && (
                      <div className="px-2.5 py-1.5 bg-amber-50 rounded border border-amber-100 text-[9px] text-amber-800 flex justify-between items-center">
                        <span className="font-bold">Contributi versati per rientrare nei costi:</span>
                        <span className="font-black text-amber-900">€{socio.contributionsPaid.toLocaleString()}</span>
                      </div>
                    )}
                  </div>

                  {/* Actions for this Socio */}
                  <div className="space-y-2 pt-1 border-t border-slate-100">
                    {isNegative ? (
                      <button 
                        onClick={() => {
                          setContributoData({
                            fromUid: profile.uid !== socio.uid ? profile.uid : '',
                            targetUid: socio.uid,
                            amount: Math.abs(socio.currentBalance),
                            date: getDefaultDateForSeason(selectedSeason, settings),
                            description: `Ripianamento spese anticipate per ${formatUserName(socio.displayName)}`,
                            season: selectedSeason
                          });
                          handleToggleModal('contributo');
                        }}
                        className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-600 text-white rounded text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
                      >
                        <Coins size={13} />
                        <span>Versa Contributo a {formatUserName(socio.displayName)}</span>
                      </button>
                    ) : null}

                    {isPositive ? (
                      <button 
                        onClick={() => {
                          setTransferData({
                            fromUid: socio.uid,
                            toUid: '',
                            amount: socio.currentBalance,
                            date: getDefaultDateForSeason(selectedSeason, settings),
                            description: `Trasferimento cassa da ${formatUserName(socio.displayName)}`,
                            season: selectedSeason
                          });
                          handleToggleModal('transfer');
                        }}
                        className="w-full py-2 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
                      >
                        <ArrowRightLeft size={13} />
                        <span>Trasferisci Cassa ad un altro Socio</span>
                      </button>
                    ) : null}

                    <div className="flex gap-2">
                      {!isNegative && (
                        <button 
                          onClick={() => {
                            setContributoData({
                              fromUid: profile.uid !== socio.uid ? profile.uid : '',
                              targetUid: socio.uid,
                              amount: 0,
                              date: getDefaultDateForSeason(selectedSeason, settings),
                              description: '',
                              season: selectedSeason
                            });
                            handleToggleModal('contributo');
                          }}
                          className="flex-1 py-1.5 text-[9px] font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 rounded uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                        >
                          <Coins size={11} /> Versa a {formatUserName(socio.displayName).split(' ')[0]}
                        </button>
                      )}
                      {!isPositive && (
                        <button 
                          onClick={() => {
                            setTransferData({
                              fromUid: '',
                              toUid: socio.uid,
                              amount: isNegative ? Math.abs(socio.currentBalance) : 0,
                              date: getDefaultDateForSeason(selectedSeason, settings),
                              description: '',
                              season: selectedSeason
                            });
                            handleToggleModal('transfer');
                          }}
                          className="flex-1 py-1.5 text-[9px] font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 rounded uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                        >
                          <ArrowRightLeft size={11} /> Gira cassa a {formatUserName(socio.displayName).split(' ')[0]}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Hunters Status Table */}
      {(profile?.role === 'socio' || profile?.role === 'admin') && !showAdd && !showQuotaConfig && !showBudgetConfig && !showTransfer && !showContributo && (
        <section className="card-polish">
          <div className="mb-6 flex justify-between items-center border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-gray uppercase flex items-center gap-2">
              <UserIcon size={16} className="text-lake-green" /> Stato Versamenti Cacciatori • {selectedSeason}
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {getHuntersSummary().map(hunter => (
              <div key={hunter.uid} className={cn(
                "p-4 rounded-lg border transition-all flex flex-col gap-3",
                hunter.balance <= 0 ? "bg-emerald-50/30 border-emerald-100" : "bg-white border-slate-100 shadow-sm"
              )}>
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1">
                      {formatUserName(hunter.displayName)}
                      {hunter.targetQuota > 0 ? (
                        <span className="text-[7px] bg-amber-100 text-amber-700 font-black px-1 rounded uppercase tracking-tighter">Fissa</span>
                      ) : null}
                    </h4>
                    <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">
                      {(hunter.assignedDaysOfWeek || []).map(d => ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'][d]).join(', ')}
                    </p>
                  </div>
                  {hunter.balance <= 0 && hunter.targetQuota > 0 ? (
                    <CheckCircle2 size={16} className="text-emerald-500" />
                  ) : (
                    <span className={cn(
                      "text-[9px] font-bold px-2 py-0.5 rounded",
                      hunter.role === 'socio' ? "bg-blue-50 text-blue-600" : "bg-purple-50 text-purple-600"
                    )}>{hunter.role}</span>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center text-[10px] font-bold">
                    <span className="text-slate-400">PAGATO</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-900">€{hunter.paid.toLocaleString()} / €{hunter.targetQuota.toLocaleString()}</span>
                      {(profile?.role === 'admin' || profile?.role === 'socio') && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingQuotaHunter(hunter);
                            setEditingQuotaValue(hunter.targetQuota);
                          }}
                          className="p-1 text-slate-400 hover:text-lake-green hover:bg-slate-100 rounded transition-colors"
                          title="Modifica quota nel profilo del cacciatore"
                        >
                          <Edit2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div 
                      className={cn(
                        "h-full transition-all duration-500",
                        hunter.balance <= 0 ? "bg-emerald-500" : "bg-accent-gold"
                      )}
                      style={{ width: `${hunter.targetQuota > 0 ? Math.min((hunter.paid / hunter.targetQuota) * 100, 100) : 0}%` }}
                    />
                  </div>
                  {hunter.balance > 0 && (
                    <p className="text-[9px] text-rose-600 font-bold text-right tracking-tighter">MANCANO €{hunter.balance.toLocaleString()}</p>
                  )}
                </div>

                <button 
                  onClick={() => {
                    const defaultIncomeCat = seasonBudgetItems.find(b => b.type === 'entrata' && b.label.toLowerCase().includes('stagional'))?.label || seasonBudgetItems.find(b => b.type === 'entrata')?.label || '';
                    setFormData({
                      ...formData,
                      type: 'entrata',
                      date: getDefaultDateForSeason(selectedSeason, settings),
                      category: defaultIncomeCat,
                      payerUid: hunter.uid,
                      payerName: hunter.displayName,
                      memberUid: profile?.role === 'socio' ? profile.uid : '',
                      season: selectedSeason
                    });
                    handleToggleModal('add');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="mt-1 w-full text-[9px] font-black text-lake-green uppercase tracking-widest flex items-center justify-center gap-1 hover:bg-lake-green/5 py-1.5 rounded transition-colors"
                >
                  REGISTRA VERSAMENTO <ChevronRight size={10} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Edit Hunter Quota Modal */}
      <AnimatePresence>
        {editingQuotaHunter && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 border-t-4 border-lake-green relative"
            >
              <button 
                type="button"
                onClick={() => setEditingQuotaHunter(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-1">
                <Wallet size={18} className="text-lake-green" /> Modifica Quota Cacciatore • {selectedSeason}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Imposta la quota per la stagione <strong>{selectedSeason}</strong> nel profilo di <strong>{editingQuotaHunter.displayName}</strong>. Tutti i calcoli della stagione si aggiorneranno in base a questo importo.
              </p>

              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Quota Stagionale {selectedSeason} (€)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">€</span>
                    <input
                      type="number"
                      value={editingQuotaValue || ''}
                      onChange={(e) => setEditingQuotaValue(parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full bg-off-white border border-slate-200 rounded pl-8 pr-3 py-2 text-base font-black text-slate-900 outline-none focus:border-lake-green"
                      autoFocus
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingQuotaHunter(null)}
                    className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded"
                  >
                    Annulla
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveHunterQuota}
                    disabled={savingQuota}
                    className="px-4 py-2 text-xs font-black uppercase tracking-wider bg-lake-green text-white rounded hover:bg-lake-green/90 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    <Save size={13} /> {savingQuota ? 'Salvataggio...' : 'Salva Quota nel Profilo'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* KPI Cards & Expense Breakdown Chart */}
      <div className="space-y-6">
        {/* Top 3 KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="card-polish flex flex-col gap-3 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none group-hover:scale-110 transition-transform">
              <Wallet size={64} />
            </div>
            <span className="text-[0.65rem] font-bold text-slate-gray uppercase tracking-widest leading-none">Saldo Attuale</span>
            <p className={cn(
              "text-3xl font-bold tracking-tighter z-10",
              balance >= 0 ? "text-slate-900" : "text-rose-700"
            )}>€{balance.toLocaleString()}</p>
            <div className="flex items-center gap-1.5 mt-1">
              <span className={cn(
                "text-[9px] font-black uppercase tracking-tighter px-1.5 py-0.5 rounded",
                balance >= budgetBalance ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
              )}>
                {balance >= budgetBalance ? 'Sopra' : 'Sotto'} Preventivo
              </span>
              <span className="text-[9px] font-bold text-slate-400">Progresso: €{budgetBalance > 0 ? Math.round((balance / budgetBalance) * 100) : '--'}%</span>
            </div>
          </div>

          <div className="card-polish flex flex-col gap-3 relative group">
            <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none group-hover:scale-110 transition-transform">
              <TrendingUp size={64} />
            </div>
            <span className="text-[0.65rem] font-bold text-emerald-600 uppercase tracking-widest leading-none">Entrate Actual</span>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl font-bold text-emerald-700 tracking-tighter">€{totalIncome.toLocaleString()}</p>
              <span className="text-[10px] font-black text-slate-300">/ €{budgetIncome.toLocaleString()} prev.</span>
            </div>
            <div className="h-1 bg-slate-100 rounded-full mt-1">
               <div 
                 className="h-full bg-emerald-500 rounded-full transition-all duration-1000" 
                 style={{ width: `${budgetIncome > 0 ? Math.min((totalIncome / budgetIncome) * 100, 100) : 0}%` }} 
               />
            </div>
          </div>

          <div className="card-polish flex flex-col gap-3 relative group">
            <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none group-hover:scale-110 transition-transform">
              <TrendingDown size={64} />
            </div>
            <span className="text-[0.65rem] font-bold text-rose-600 uppercase tracking-widest leading-none">Uscite Actual</span>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl font-bold text-rose-700 tracking-tighter">€{totalExpense.toLocaleString()}</p>
              <span className="text-[10px] font-black text-slate-300">/ €{budgetExpense.toLocaleString()} prev.</span>
            </div>
            <div className="h-1 bg-slate-100 rounded-full mt-1">
               <div 
                 className="h-full bg-rose-500 rounded-full transition-all duration-1000" 
                 style={{ width: `${budgetExpense > 0 ? Math.min((totalExpense / budgetExpense) * 100, 100) : 0}%` }} 
               />
            </div>
          </div>
        </div>

        {/* Expense Category Breakdown Chart Card */}
        <div className="card-polish">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingDown size={18} className="text-rose-600" />
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Aggregato Voci di Spesa (Uscite Actual)</h3>
            </div>
            <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-100">
              Totale Uscite: €{totalExpense.toLocaleString()}
            </span>
          </div>
          <div className="h-72 w-full">
            {expenseChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
                Nessuna uscita registrata
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expenseChartData} margin={{ top: 35, right: 10, left: -10, bottom: 30 }}>
                  <XAxis dataKey="category" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} tickFormatter={(val) => `€${val}`} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(value: any, name: any, item: any) => [`€${Number(value).toLocaleString()} (${item.payload.percentage}%)`, 'Importo']}
                  />
                  <Bar dataKey="amount" fill="#e11d48" radius={[4, 4, 0, 0]}>
                    <LabelList 
                      dataKey="labelDisplay" 
                      position="top" 
                      style={{ fontSize: '10px', fill: '#be123c', fontWeight: 'bold' }} 
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Floating Action Button */}
      {(profile?.role === 'socio' || profile?.role === 'admin') && (
        <button
        onClick={() => {
          const firstCat = availableBudgetCategories[0]?.label || '';
          setFormData({
            ...formData,
            date: getDefaultDateForSeason(selectedSeason, settings),
            category: firstCat,
            memberUid: profile?.role === 'socio' ? profile.uid : '',
            season: selectedSeason
          });
          handleToggleModal('add');
        }}
        className="fixed bottom-6 right-6 w-14 h-14 bg-accent-gold text-lake-green rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-40 border-4 border-white"
      >
        <Plus size={32} />
      </button>
      )}

      {/* Add Transaction Modal */}
      <AnimatePresence>
        {showAdd && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-lake-green/90 backdrop-blur-md"
            onClick={() => handleToggleModal(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-lg p-6 sm:p-8 max-w-2xl w-full shadow-2xl border-t-8 border-accent-gold relative my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => handleToggleModal(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-lake-green transition-colors"
              >
                <X size={24} />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="bg-off-white p-3 rounded border border-slate-100 text-lake-green">
                  <Wallet size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-serif text-lake-green leading-none mb-1">
                    {editingTransactionId ? 'Modifica Movimento' : 'Nuovo Movimento'}
                  </h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                    {editingTransactionId ? 'Aggiorna i dettagli dell\'operazione' : 'Registra una nuova entrata o uscita dal budget'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Tipo Movimento</label>
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => handleTypeChange('entrata')}
                        className={cn(
                          "py-2 px-2 rounded font-bold text-xs uppercase tracking-wider border transition-all text-center",
                          formData.type === 'entrata' 
                            ? "bg-emerald-500 text-white border-emerald-500 shadow-md" 
                            : "bg-white text-slate-400 border-slate-200 hover:border-emerald-200"
                        )}
                      >
                        Entrata
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTypeChange('uscita')}
                        className={cn(
                          "py-2 px-2 rounded font-bold text-xs uppercase tracking-wider border transition-all text-center",
                          formData.type === 'uscita' 
                            ? "bg-rose-500 text-white border-rose-500 shadow-md" 
                            : "bg-white text-slate-400 border-slate-200 hover:border-rose-200"
                        )}
                      >
                        Uscita
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTypeChange('trasferimento')}
                        className={cn(
                          "py-2 px-2 rounded font-bold text-xs uppercase tracking-wider border transition-all text-center",
                          formData.type === 'trasferimento' 
                            ? "bg-purple-600 text-white border-purple-600 shadow-md" 
                            : "bg-white text-slate-400 border-slate-200 hover:border-purple-200"
                        )}
                      >
                        Giroconto
                      </button>
                    </div>
                  </div>

                  {formData.type === 'trasferimento' ? (
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-purple-600 uppercase tracking-widest">
                        Operazione Interna
                      </label>
                      <div className="p-2.5 bg-purple-50 rounded border border-purple-100 text-xs font-bold text-purple-800 flex items-center gap-1.5">
                        <ArrowRightLeft size={14} className="text-purple-600 shrink-0" />
                        <span>Trasferimento fondi cassa tra soci</span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">
                          Categoria {formData.type === 'entrata' ? '(Voci Entrata Budget)' : '(Voci Uscita Budget)'}
                        </label>
                        {availableBudgetCategories.length === 0 && (profile?.role === 'admin' || profile?.role === 'socio') && (
                          <button
                            type="button"
                            onClick={() => handleToggleModal('budget')}
                            className="text-[9px] font-bold text-purple-600 hover:text-purple-800 uppercase underline"
                          >
                            + Budget
                          </button>
                        )}
                      </div>
                      <select 
                        required
                        value={formData.category}
                        onChange={e => setFormData({ ...formData, category: e.target.value })}
                        className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      >
                        <option value="" disabled>-- Seleziona Voce di {formData.type === 'entrata' ? 'Entrata' : 'Uscita'} --</option>
                        {availableBudgetCategories.map(b => (
                          <option key={b.id} value={b.label}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                      {availableBudgetCategories.length === 0 && (
                        <p className="text-[10px] text-amber-700 bg-amber-50 p-2 rounded border border-amber-200 font-medium">
                          Nessuna voce di {formData.type} definita nel Budget Preventivo. Aggiungine una nella sezione "Budget Preventivo".
                        </p>
                      )}
                    </div>
                  )}
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Importo (€)</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">€</span>
                      <input 
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={isNaN(formData.amount) || formData.amount === 0 ? '' : formData.amount}
                        onFocus={(e) => e.target.select()}
                        onChange={e => {
                          const val = parseFloat(e.target.value);
                          setFormData({ ...formData, amount: isNaN(val) ? 0 : val });
                        }}
                        className="w-full bg-off-white border border-slate-200 rounded pl-8 pr-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      />
                    </div>
                  </div>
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
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Stagione Venatoria di Competenza</label>
                    <select
                      value={formData.season || selectedSeason}
                      onChange={e => setFormData({ ...formData, season: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                    >
                      {availableSeasons.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>
                
                {formData.type === 'entrata' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-emerald-50/50 rounded border border-emerald-100">
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-emerald-600 uppercase tracking-widest flex items-center gap-1">
                        <CalendarIcon size={12} /> Associa a Giornata
                      </label>
                      <select 
                        value={formData.huntingDayId}
                        onChange={e => {
                          const hDayId = e.target.value;
                          const hDay = huntingDays.find(d => d.id === hDayId);
                          const participants = getParticipantsForDay(hDayId);
                          const dayExpenses = getDayTotalExpenses(hDayId);
                          const suggestedAmount = participants.length > 0 ? dayExpenses / participants.length : 0;
                          const dailyCat = seasonBudgetItems.find(b => b.type === 'entrata' && (b.label.toLowerCase().includes('giornalier') || b.label.toLowerCase().includes('ospit')))?.label || seasonBudgetItems.find(b => b.type === 'entrata')?.label || formData.category;

                          setFormData({ 
                            ...formData, 
                            huntingDayId: hDayId,
                            payerUid: hDay?.assignedToUid || (participants.length === 1 ? participants[0].uid : ''),
                            payerName: hDay?.assignedToName || (participants.length === 1 ? participants[0].displayName : ''),
                            category: hDay ? dailyCat : formData.category,
                            amount: suggestedAmount > 0 ? parseFloat(suggestedAmount.toFixed(2)) : formData.amount
                          });
                        }}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      >
                        <option value="">Nessuna</option>
                        {huntingDays.filter(d => getSeasonKeyFromDate(d.date) === (formData.season || selectedSeason)).slice().reverse().slice(0, 30).map(day => (
                          <option key={day.id} value={day.id}>
                            {safeFormatDate(day.date, 'dd MMM yyyy', { locale: it })} - {day.assignedToName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-emerald-600 uppercase tracking-widest flex items-center gap-1">
                        <UserIcon size={12} /> Pagato Da
                      </label>
                      <select 
                        value={formData.payerUid}
                        onChange={e => {
                          const u = users.find(user => user.uid === e.target.value);
                          setFormData({ ...formData, payerUid: e.target.value, payerName: u?.displayName || '' });
                        }}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      >
                        <option value="">Seleziona Utente...</option>
                        {formData.huntingDayId && getParticipantsForDay(formData.huntingDayId).length > 0 ? (
                          <optgroup label="Partecipanti Giornata">
                            {getParticipantsForDay(formData.huntingDayId).map(p => (
                              <option key={p.uid} value={p.uid}>{p.displayName} ({p.type})</option>
                            ))}
                          </optgroup>
                        ) : null}
                        <optgroup label="Tutti gli Utenti">
                          {users.filter(u => u.isActive).map(user => (
                            <option key={user.uid} value={user.uid}>{user.displayName}</option>
                          ))}
                        </optgroup>
                      </select>

                      {formData.huntingDayId && (
                        <div className="mt-3 p-3 bg-white rounded-lg border border-emerald-100 shadow-sm space-y-3">
                          <div className="flex justify-between items-center border-b border-emerald-50 pb-2">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Dettaglio Giornata</span>
                            <span className="text-[10px] font-bold text-lake-green">Spesa: €{getDayTotalExpenses(formData.huntingDayId).toLocaleString()}</span>
                          </div>
                          
                          <div className="space-y-2">
                            {getParticipantsForDay(formData.huntingDayId).map(p => {
                              const alreadyPaid = seasonTxs
                                .filter(t => t.type === 'entrata' && t.huntingDayId === formData.huntingDayId && t.payerUid === p.uid)
                                .reduce((acc, t) => acc + t.amount, 0);
                              
                              return (
                                <button
                                  key={p.uid}
                                  type="button"
                                  onClick={() => setFormData({ ...formData, payerUid: p.uid, payerName: p.displayName })}
                                  className={cn(
                                    "w-full flex justify-between items-center p-2 rounded border transition-all text-left",
                                    formData.payerUid === p.uid 
                                      ? "bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500" 
                                      : "bg-off-white border-slate-100 hover:border-emerald-200"
                                  )}
                                >
                                  <div className="flex flex-col">
                                    <span className="text-[10px] font-bold text-slate-700">{formatUserName(p.displayName)}</span>
                                    {alreadyPaid > 0 && <span className="text-[8px] text-emerald-600 font-bold uppercase">Versato: €{alreadyPaid.toLocaleString()}</span>}
                                  </div>
                                  <div className="text-right">
                                    <span className="text-[9px] font-black text-slate-300 uppercase tracking-tighter">{p.type}</span>
                                    {formData.payerUid === p.uid && <div className="text-[8px] font-black text-emerald-600 uppercase tracking-widest mt-0.5">Selezionato</div>}
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1">
                            <p className="text-[8px] text-slate-400 italic">
                              Clicca su un nome per impostarlo come pagatore. Puoi sovrascrivere l'importo manualmente se le quote non sono uguali.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-emerald-600 uppercase tracking-widest flex items-center gap-1">
                        <Wallet size={12} /> Ricevuto Da (Cassa)
                      </label>
                      <select 
                        required={formData.type === 'entrata'}
                        value={formData.memberUid || ''}
                        onChange={e => setFormData({ ...formData, memberUid: e.target.value })}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      >
                        <option value="">Seleziona Socio...</option>
                        {users.filter(u => u.isActive && (u.role === 'socio' || u.role === 'admin')).map(user => (
                          <option key={user.uid} value={user.uid}>{formatUserName(user.displayName)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {formData.type === 'uscita' && (
                  <div className="p-4 bg-rose-50/50 rounded border border-rose-100">
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-rose-600 uppercase tracking-widest flex items-center gap-1">
                        <Wallet size={12} /> Pagato Da (Cassa)
                      </label>
                      <select 
                        required={formData.type === 'uscita'}
                        value={formData.memberUid || ''}
                        onChange={e => setFormData({ ...formData, memberUid: e.target.value })}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
                      >
                        <option value="">Seleziona Socio...</option>
                        {users.filter(u => u.isActive && (u.role === 'socio' || u.role === 'admin')).map(user => (
                          <option key={user.uid} value={user.uid}>{formatUserName(user.displayName)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {formData.type === 'trasferimento' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-purple-50/50 rounded border border-purple-100">
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-purple-600 uppercase tracking-widest flex items-center gap-1">
                        <UserIcon size={12} /> Da Socio (Mittente)
                      </label>
                      <select 
                        required={formData.type === 'trasferimento'}
                        value={formData.payerUid || ''}
                        onChange={e => {
                          const u = users.find(user => user.uid === e.target.value);
                          setFormData({ ...formData, payerUid: e.target.value, payerName: u?.displayName || '' });
                        }}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-purple-600"
                      >
                        <option value="">Seleziona Socio Mittente...</option>
                        {getSociSummary().map(user => (
                          <option key={user.uid} value={user.uid}>
                            {formatUserName(user.displayName)} (Saldo: {user.currentBalance >= 0 ? `+€${user.currentBalance.toLocaleString()}` : `-€${Math.abs(user.currentBalance).toLocaleString()}`})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-purple-600 uppercase tracking-widest flex items-center gap-1">
                        <UserIcon size={12} /> A Socio (Destinatario)
                      </label>
                      <select 
                        required={formData.type === 'trasferimento'}
                        value={formData.memberUid || ''}
                        onChange={e => {
                          const u = users.find(user => user.uid === e.target.value);
                          setFormData({ ...formData, memberUid: e.target.value, memberName: u?.displayName || '' });
                        }}
                        className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-purple-600"
                      >
                        <option value="">Seleziona Socio Destinatario...</option>
                        {getSociSummary().filter(u => u.uid !== formData.payerUid).map(user => (
                          <option key={user.uid} value={user.uid}>
                            {formatUserName(user.displayName)} (Saldo: {user.currentBalance >= 0 ? `+€${user.currentBalance.toLocaleString()}` : `-€${Math.abs(user.currentBalance).toLocaleString()}`})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Descrizione (Opzionale)</label>
                  <textarea 
                    rows={2}
                    value={formData.description}
                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-2.5 text-sm font-bold text-slate-gray outline-none focus:border-lake-green resize-none"
                    placeholder="Note aggiuntive..."
                  />
                </div>

                <div className="flex gap-4 pt-2">
                  <button 
                    type="button"
                    onClick={() => handleToggleModal(null)}
                    className="flex-1 py-3 px-6 rounded bg-slate-100 text-slate-500 font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                  >
                    Annulla
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-3 px-6 rounded bg-accent-gold text-lake-green font-black text-xs uppercase tracking-widest hover:bg-opacity-90 transition-all shadow-lg active:scale-95"
                  >
                    Salva Movimento
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dedicated Modal Trasferimento Cassa tra Soci */}
      <AnimatePresence>
        {showTransfer && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-slate-900/80 backdrop-blur-sm"
            onClick={() => handleToggleModal(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-xl p-6 sm:p-8 max-w-xl w-full shadow-2xl border-t-8 border-purple-600 relative my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => handleToggleModal(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X size={24} />
              </button>

              <div className="flex items-center gap-3 mb-5">
                <div className="bg-purple-50 p-3 rounded-lg border border-purple-100 text-purple-600">
                  <ArrowRightLeft size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-serif text-slate-900 leading-none mb-1">
                    Trasferimento Cassa tra Soci
                  </h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                    Giroconto fondi da un socio in positivo a un altro socio
                  </p>
                </div>
              </div>

              <form onSubmit={handleTransferSubmit} className="space-y-5">
                <div className="p-3 bg-purple-50/70 rounded-lg border border-purple-100 text-xs text-purple-900 font-medium leading-relaxed">
                  I trasferimenti di cassa sono movimenti interni: <strong className="text-purple-950 font-bold">non alterano il bilancio totale del lago</strong>, ma trasferiscono fondi dalla cassa del socio cedente a quella del socio ricevente.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1">
                      <UserIcon size={12} className="text-purple-600" /> Da Socio (Mittente - Cede Fondi)
                    </label>
                    <select 
                      required
                      value={transferData.fromUid}
                      onChange={e => setTransferData({ ...transferData, fromUid: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-purple-600"
                    >
                      <option value="">-- Seleziona Socio Mittente --</option>
                      {getSociSummary().map(s => (
                        <option key={s.uid} value={s.uid}>
                          {formatUserName(s.displayName)} (Saldo: {s.currentBalance >= 0 ? `+€${s.currentBalance.toLocaleString()}` : `-€${Math.abs(s.currentBalance).toLocaleString()}`})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1">
                      <UserIcon size={12} className="text-emerald-600" /> A Socio (Destinatario - Riceve Fondi)
                    </label>
                    <select 
                      required
                      value={transferData.toUid}
                      onChange={e => setTransferData({ ...transferData, toUid: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-purple-600"
                    >
                      <option value="">-- Seleziona Socio Destinatario --</option>
                      {getSociSummary().filter(s => s.uid !== transferData.fromUid).map(s => (
                        <option key={s.uid} value={s.uid}>
                          {formatUserName(s.displayName)} (Saldo: {s.currentBalance >= 0 ? `+€${s.currentBalance.toLocaleString()}` : `-€${Math.abs(s.currentBalance).toLocaleString()}`})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                      Importo da Trasferire (€)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">€</span>
                      <input 
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder="0.00"
                        value={transferData.amount || ''}
                        onFocus={e => e.target.select()}
                        onChange={e => setTransferData({ ...transferData, amount: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-off-white border border-slate-200 rounded pl-8 pr-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-purple-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                      Data Operazione
                    </label>
                    <input 
                      type="date"
                      required
                      value={transferData.date}
                      onChange={e => setTransferData({ ...transferData, date: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-purple-600"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                    Stagione di Competenza
                  </label>
                  <select
                    value={transferData.season || selectedSeason}
                    onChange={e => setTransferData({ ...transferData, season: e.target.value })}
                    className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-purple-600"
                  >
                    {availableSeasons.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                    Note / Motivazione (Opzionale)
                  </label>
                  <textarea 
                    rows={2}
                    value={transferData.description}
                    onChange={e => setTransferData({ ...transferData, description: e.target.value })}
                    placeholder="Es. Giroconto cassa per rimborso anticipi spese lago..."
                    className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-purple-600 resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button 
                    type="button"
                    onClick={() => handleToggleModal(null)}
                    className="flex-1 py-2.5 px-4 rounded bg-slate-100 text-slate-600 font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                  >
                    Annulla
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-2.5 px-4 rounded bg-purple-600 text-white font-black text-xs uppercase tracking-widest hover:bg-purple-700 transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <ArrowRightLeft size={14} /> Conferma Trasferimento
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dedicated Modal Contributo Spese Soci (Ripianamento Soci in negativo) */}
      <AnimatePresence>
        {showContributo && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-slate-900/80 backdrop-blur-sm"
            onClick={() => handleToggleModal(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-xl p-6 sm:p-8 max-w-xl w-full shadow-2xl border-t-8 border-amber-500 relative my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => handleToggleModal(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X size={24} />
              </button>

              <div className="flex items-center gap-3 mb-5">
                <div className="bg-amber-50 p-3 rounded-lg border border-amber-100 text-amber-600">
                  <Coins size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-serif text-slate-900 leading-none mb-1">
                    Contributo Spese Soci (Ripianamento)
                  </h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                    Versamento soci per coprire i costi annuali e rimborsare chi è in negativo
                  </p>
                </div>
              </div>

              <form onSubmit={handleContributoSubmit} className="space-y-5">
                <div className="p-3 bg-amber-50/80 rounded-lg border border-amber-200 text-xs text-amber-950 font-medium leading-relaxed">
                  I soci non pagano una quota fissa, ma mettono soldi per rientrare nelle spese dell'anno se non coperte dai cacciatori quotisti, dandoli direttamente a uno dei soci che ne ha spesi ed è in negativo. Questa operazione viene registrata come entrata del lago a favore del socio destinatario.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1">
                      <UserIcon size={12} className="text-amber-600" /> Socio che versa il contributo
                    </label>
                    <select 
                      required
                      value={contributoData.fromUid}
                      onChange={e => setContributoData({ ...contributoData, fromUid: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                    >
                      <option value="">-- Seleziona Socio Pagatore --</option>
                      {getSociSummary().map(s => (
                        <option key={s.uid} value={s.uid}>
                          {formatUserName(s.displayName)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1">
                      <UserIcon size={12} className="text-rose-600" /> A Socio con spese (Destinatario)
                    </label>
                    <select 
                      required
                      value={contributoData.targetUid}
                      onChange={e => {
                        const targetSocio = getSociSummary().find(s => s.uid === e.target.value);
                        const suggested = targetSocio && targetSocio.currentBalance < 0 ? Math.abs(targetSocio.currentBalance) : contributoData.amount;
                        setContributoData({ 
                          ...contributoData, 
                          targetUid: e.target.value,
                          amount: suggested > 0 ? suggested : contributoData.amount
                        });
                      }}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                    >
                      <option value="">-- Seleziona Socio da Ripianare --</option>
                      {getSociSummary().map(s => (
                        <option key={s.uid} value={s.uid}>
                          {formatUserName(s.displayName)} {s.currentBalance < 0 ? `(In Negativo: -€${Math.abs(s.currentBalance).toLocaleString()})` : `(Saldo: €${s.currentBalance.toLocaleString()})`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                      Importo Versato (€)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">€</span>
                      <input 
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder="0.00"
                        value={contributoData.amount || ''}
                        onFocus={e => e.target.select()}
                        onChange={e => setContributoData({ ...contributoData, amount: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-off-white border border-slate-200 rounded pl-8 pr-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                      Data del Versamento
                    </label>
                    <input 
                      type="date"
                      required
                      value={contributoData.date}
                      onChange={e => setContributoData({ ...contributoData, date: e.target.value })}
                      className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                    Stagione di Competenza
                  </label>
                  <select
                    value={contributoData.season || selectedSeason}
                    onChange={e => setContributoData({ ...contributoData, season: e.target.value })}
                    className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                  >
                    {availableSeasons.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest">
                    Note / Causale (Opzionale)
                  </label>
                  <textarea 
                    rows={2}
                    value={contributoData.description}
                    onChange={e => setContributoData({ ...contributoData, description: e.target.value })}
                    placeholder="Es. Quota volontaria soci per pareggio spese annuali..."
                    className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500 resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button 
                    type="button"
                    onClick={() => handleToggleModal(null)}
                    className="flex-1 py-2.5 px-4 rounded bg-slate-100 text-slate-600 font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all"
                  >
                    Annulla
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-2.5 px-4 rounded bg-amber-500 text-white font-black text-xs uppercase tracking-widest hover:bg-amber-600 transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <Coins size={14} /> Registra Contributo
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <section className="card-polish !p-0 overflow-hidden shadow-sm">
        <div className="overflow-x-auto scrollbar-hide">
          <table className="w-full text-left min-w-[350px]">
            <thead>
              <tr className="bg-off-white border-b border-slate-100 uppercase tracking-widest text-[0.6rem] sm:text-[0.65rem] font-black text-slate-400">
                <th className="px-3 sm:px-6 py-3">Data</th>
                <th className="px-3 sm:px-6 py-3">Categoria</th>
                <th className="px-3 sm:px-6 py-3 hidden sm:table-cell">Note</th>
                <th className="px-3 sm:px-6 py-3 text-right">Importo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-3 sm:px-6 py-10 text-center text-slate-300 italic font-medium">Caricamento registro...</td>
                </tr>
              ) : seasonTxs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 sm:px-6 py-10 text-center text-slate-400 italic font-medium">
                    Nessun movimento contabile registrato per la stagione {selectedSeason}.
                  </td>
                </tr>
              ) : (
                seasonTxs.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors group">
                      <td className="px-3 sm:px-6 py-3 text-xs sm:text-sm font-medium text-slate-600 whitespace-nowrap">
                        {safeFormatDate(item.date, 'dd MMM', { locale: it })}
                      </td>
                      <td className="px-3 sm:px-6 py-3 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className={cn(
                            "text-[8px] sm:text-[9px] font-bold uppercase px-2 py-0.5 rounded-full border w-fit mb-0.5",
                            item.type === 'entrata' ? "bg-emerald-50 text-emerald-700 border-emerald-100" :
                            item.type === 'trasferimento' ? "bg-purple-50 text-purple-700 border-purple-100" :
                            "bg-rose-50 text-rose-700 border-rose-100"
                          )}>
                            {item.type === 'trasferimento' ? 'Giroconto Cassa Soci' : item.category}
                          </span>

                          {item.type === 'trasferimento' ? (
                            <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-tight text-purple-800 mt-0.5">
                              <span>Da: {formatUserName(item.payerName || 'Socio')}</span>
                              <ArrowRightLeft size={10} className="text-purple-500 shrink-0" />
                              <span>A: {formatUserName(item.memberName || 'Socio')}</span>
                            </div>
                          ) : (
                            <>
                              {item.payerName && (
                                <div className="flex items-center gap-1 text-[9px] text-slate-400 font-bold uppercase tracking-tighter">
                                  <UserIcon size={10} /> {item.category.toLowerCase().includes('contribut') ? 'Versato da' : 'Pagato da'}: {formatUserName(item.payerName)}
                                  {item.huntingDayId && <span className="text-accent-gold">• {safeFormatDate(item.huntingDayId, 'dd/MM')}</span>}
                                </div>
                              )}
                              {item.memberName && (
                                <div className="flex items-center gap-1 text-[9px] text-lake-green font-bold uppercase tracking-tighter mt-0.5">
                                  <Wallet size={10} className="opacity-70" /> {item.type === 'entrata' ? (item.category.toLowerCase().includes('contribut') ? 'A favore di' : 'In cassa a') : 'Pagato da'}: {formatUserName(item.memberName)}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-3 sm:px-6 py-3 text-[10px] sm:text-xs text-slate-400 font-medium italic whitespace-nowrap hidden sm:table-cell truncate max-w-[150px]">
                        {item.description || '---'}
                      </td>
                      <td className={cn(
                        "px-3 sm:px-6 py-3 text-right font-bold text-sm whitespace-nowrap flex items-center justify-end gap-3",
                        item.type === 'entrata' ? "text-emerald-700" :
                        item.type === 'trasferimento' ? "text-purple-700" :
                        "text-rose-700"
                      )}>
                        <span>
                          {item.type === 'entrata' ? '+' : item.type === 'uscita' ? '-' : '⇄ '}€{item.amount.toLocaleString()}
                        </span>
                        {profile?.role === 'admin' && (
                           <div className="flex items-center gap-1.5 ml-2">
                             <button 
                                onClick={() => {
                                    // Populate form and open modal safely
                                    setFormData({
                                      date: item.date || getDefaultDateForSeason(selectedSeason, settings),
                                      type: item.type || 'entrata',
                                      category: item.category || '',
                                      amount: item.amount || 0,
                                      description: item.description || '',
                                      huntingDayId: item.huntingDayId || '',
                                      payerUid: item.payerUid || '',
                                      payerName: item.payerName || '',
                                      memberUid: item.memberUid || '',
                                      memberName: item.memberName || '',
                                      season: getTransactionSeason(item, systemActiveSeason)
                                    });
                                    setEditingTransactionId(item.id);
                                    handleToggleModal('add');
                                }}
                                className="p-1 text-slate-500 hover:text-lake-green bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                                title="Modifica"
                             >
                                <Edit2 size={12}/>
                             </button>
                             <button 
                                 onClick={() => setDeleteConfirmId(item.id)}
                                 className="p-1 text-slate-500 hover:text-rose-600 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                                 title="Elimina"
                             >
                                 <Trash2 size={12}/>
                             </button>
                           </div>
                        )}
                      </td>
                    </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirmId && (
          <div 
            className="fixed inset-0 w-full h-full z-50 overflow-y-auto flex items-center justify-center p-4 sm:p-6 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => setDeleteConfirmId(null)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white rounded-xl p-6 max-w-sm w-full shadow-2xl my-auto max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-slate-800 mb-2">Conferma eliminazione</h3>
              <p className="text-sm text-slate-500 mb-6">Sei sicuro di voler eliminare questa operazione? Questa azione non può essere annullata.</p>
              <div className="flex gap-3">
                <button 
                  onClick={() => setDeleteConfirmId(null)}
                  className="flex-1 px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg hover:bg-slate-200"
                >
                  Annulla
                </button>
                <button 
                  onClick={async () => {
                    if (deleteConfirmId) {
                      try {
                        await deleteTransaction(deleteConfirmId);
                        setDeleteConfirmId(null);
                      } catch (err: any) {
                        console.error(err);
                        alert("Errore durante l'eliminazione: " + (err.message || "Errore sconosciuto"));
                      }
                    }
                  }}
                  className="flex-1 px-4 py-2 bg-rose-600 text-white font-bold rounded-lg hover:bg-rose-700"
                >
                  Elimina
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
