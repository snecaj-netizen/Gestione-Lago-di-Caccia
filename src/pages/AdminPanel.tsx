import React, { useState, useEffect } from 'react';
import { 
  subscribeToUsers, updateUserProfile, updateSettings, 
  addUserManually, deleteUser, addHuntingTime, 
  deleteHuntingTime, updateHuntingTime, saveHuntingLimit, 
  deleteHuntingLimit, subscribeToBudgetItems, addBudgetItem,
  downloadDatabaseBackup, fetchAllDatabaseData, AppBackupData, restoreDatabaseFromBackup
} from '../services';
import { UserProfile, LakeSettings, HuntingTime, HuntingLimit, BudgetItem, canonicalizeSpecies } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useSeason } from '../contexts/SeasonContext';
import {
  LEGACY_DEFAULT_SEASON,
  getBudgetItemsForSeason,
  getHuntingTimesForSeason,
  getLimitsForSeason,
  getNextSeasonKey,
  getSeasonStartEnd,
  getUserQuotaForSeason,
  hasExplicitLimitsForSeason,
  isValidSeasonKey
} from '../lib/seasons';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import { 
  Shield, UserCheck, UserX, Trash2, Mail, ShieldAlert, MapPin, Calendar, 
  Save, UserPlus, X, Wallet, Plus, Clock, Edit2, Upload, FileText, Eye, 
  Cake, BellRing, Download, Database, HardDriveDownload, CheckCircle2, 
  Loader2, FileJson, Copy, Check, Info, Scale, Sparkles, ArrowRight
} from 'lucide-react';
import { SPECIES_LIST } from './Harvests';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { authFetch } from '../lib/authSession';

const shiftDateYear = (dateStr: string, deltaYears: number) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const year = parseInt(dateStr.slice(0, 4), 10);
  if (isNaN(year)) return dateStr;
  return `${year + deltaYears}${dateStr.slice(4)}`;
};

const getSeasonLimitId = (
  species: string,
  seasonKey: string,
  existingId?: string,
  existingSeason?: string
) => {
  const slug = species
    .split('(')[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^\w]/g, '') || Math.random().toString(36).substr(2, 9);
  if (existingId && existingSeason === seasonKey) return existingId;
  if (existingId && !existingSeason && seasonKey === LEGACY_DEFAULT_SEASON) return existingId;
  const prefix = seasonKey.replace('/', '-');
  return seasonKey === LEGACY_DEFAULT_SEASON ? slug : `${prefix}_${slug}`;
};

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

export function AdminPanel() {
  const { profile: currentUser } = useAuth();
  const {
    selectedSeason,
    setSelectedSeason,
    systemActiveSeason,
    availableSeasons,
    settings,
    limits: allLimits,
    huntingTimes: allHuntingTimes,
    seasonLimits: limits,
    seasonHuntingTimes: huntingTimes,
    seasonBounds
  } = useSeason();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
  
  // Settings form controlled state (synced with settings & selectedSeason)
  const [latInput, setLatInput] = useState<string>('45.5');
  const [lngInput, setLngInput] = useState<string>('9.5');
  const [seasonStartInput, setSeasonStartInput] = useState<string>('');
  const [seasonEndInput, setSeasonEndInput] = useState<string>('');
  const [activeSeasonDraft, setActiveSeasonDraft] = useState<string>(systemActiveSeason);

  // Next season preparation wizard state
  const [showNewSeasonWizard, setShowNewSeasonWizard] = useState(false);
  const [newSeasonKey, setNewSeasonKey] = useState<string>(() => getNextSeasonKey(systemActiveSeason));
  const [newSeasonStart, setNewSeasonStart] = useState<string>(() => getSeasonStartEnd(getNextSeasonKey(systemActiveSeason)).start);
  const [newSeasonEnd, setNewSeasonEnd] = useState<string>(() => getSeasonStartEnd(getNextSeasonKey(systemActiveSeason)).end);
  const [copyQuotasOnNewSeason, setCopyQuotasOnNewSeason] = useState(true);
  const [copyBudgetOnNewSeason, setCopyBudgetOnNewSeason] = useState(true);
  const [copyLimitsOnNewSeason, setCopyLimitsOnNewSeason] = useState(true);
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [preparingNewSeason, setPreparingNewSeason] = useState(false);
  const [newSeasonResultMsg, setNewSeasonResultMsg] = useState<string | null>(null);
  const [cloningSeasonLimits, setCloningSeasonLimits] = useState(false);

  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'success' | 'error' | null>(null);
  const [pdfInfo, setPdfInfo] = useState<{ exists: boolean, name?: string, size?: number, updatedAt?: string } | null>(null);
  
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoUploadStatus, setLogoUploadStatus] = useState<'success' | 'error' | null>(null);
  const [logoTimestamp, setLogoTimestamp] = useState<number>(Date.now());
  
  const [cleaningDb, setCleaningDb] = useState(false);
  const [cleanError, setCleanError] = useState<string | null>(null);
  const [cleanSuccess, setCleanSuccess] = useState(false);
  const [showCleanConfirm, setShowCleanConfirm] = useState(false);
  const [extractedProspect, setExtractedProspect] = useState<Partial<HuntingLimit>[] | null>(null);
  const [editingLimitId, setEditingLimitId] = useState<string | null>(null);
  const [limitDraft, setLimitDraft] = useState<HuntingLimit | null>(null);

  // Deroga species state (Moriglione, Pavoncella and other derogation species)
  const [savingDerogaId, setSavingDerogaId] = useState<string | null>(null);
  const [savedDerogaSuccessId, setSavedDerogaSuccessId] = useState<string | null>(null);
  const [derogaDrafts, setDerogaDrafts] = useState<Record<string, { seasonalLimit?: number; dailyLimit?: number; huntingPeriod?: string; notes?: string }>>({});
  const [newDerogaSpecies, setNewDerogaSpecies] = useState<string>('');
  const [customDerogaSpecies, setCustomDerogaSpecies] = useState<string>('');
  const [newDerogaSeasonalLimit, setNewDerogaSeasonalLimit] = useState<number>(4);
  const [newDerogaDailyLimit, setNewDerogaDailyLimit] = useState<number>(2);
  const [newDerogaPeriod, setNewDerogaPeriod] = useState<string>('15/09 - 31/01');
  const [newDerogaNotes, setNewDerogaNotes] = useState<string>('Deroga ATC');
  const [isAddingDeroga, setIsAddingDeroga] = useState<boolean>(false);
  const [addDerogaSuccess, setAddDerogaSuccess] = useState<boolean>(false);

  const [cleaningTimesDb, setCleaningTimesDb] = useState(false);
  const [cleanTimesDbError, setCleanTimesDbError] = useState<string | null>(null);
  const [cleanTimesSuccess, setCleanTimesSuccess] = useState(false);
  const [showCleanTimesConfirm, setShowCleanTimesConfirm] = useState(false);
  
  const [extractedTimesProspect, setExtractedTimesProspect] = useState<Partial<HuntingTime>[] | null>(null);
  const [extractingTimes, setExtractingTimes] = useState(false);
  const [extractTimesError, setExtractTimesError] = useState(false);
  const [saveTimesStatus, setSaveTimesStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');

  const [newTime, setNewTime] = useState<Omit<HuntingTime, 'id'>>({
    startDate: '',
    endDate: '',
    startTime: '06:00',
    endTime: '19:00'
  });
  const [mapsLink, setMapsLink] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [userCreatedStatus, setUserCreatedStatus] = useState<'idle' | 'success'>('idle');
  const [extractError, setExtractError] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [newUser, setNewUser] = useState<Omit<UserProfile, 'uid' | 'isActive'>>({
    displayName: '',
    email: '',
    username: '',
    password: '',
    birthDate: '',
    role: 'quotista',
    assignedDaysOfWeek: [],
    seasonalQuota: 0
  });

  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [copiedBackup, setCopiedBackup] = useState(false);
  const [lastBackupInfo, setLastBackupInfo] = useState<AppBackupData | null>(null);
  const [backupSuccessMessage, setBackupSuccessMessage] = useState<string | null>(null);

  const handleExportBackup = async () => {
    setIsExportingBackup(true);
    try {
      const backup = await downloadDatabaseBackup(currentUser?.email || currentUser?.displayName);
      setLastBackupInfo(backup);
      setBackupSuccessMessage(`Backup offline generato con successo! Scaricati ${backup.metadata.totalRecords} record totali.`);
      setTimeout(() => {
        setBackupSuccessMessage(null);
      }, 7000);
    } catch (error) {
      console.error("Errore durante l'esportazione del backup:", error);
      alert("Errore durante il salvataggio del backup. Riprova.");
    } finally {
      setIsExportingBackup(false);
    }
  };

  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);

  const handleFileRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingRestoreFile(file);
  };

  const executeRestore = async (replaceExisting: boolean) => {
    if (!pendingRestoreFile) return;
    const file = pendingRestoreFile;
    setPendingRestoreFile(null);

    setIsRestoringBackup(true);
    try {
      const text = await file.text();
      const parsedData = JSON.parse(text) as AppBackupData;
      const res = await restoreDatabaseFromBackup(parsedData, replaceExisting);
      setBackupSuccessMessage(`Ripristino completato con successo! Ripristinati ${res.restoredCount} record in totale (${replaceExisting ? 'Sostituzione completa' : 'Unione/Aggiunta'}).`);
      setTimeout(() => {
        setBackupSuccessMessage(null);
      }, 10000);
    } catch (err: any) {
      console.error("Errore durante il ripristino del backup:", err);
      alert(`Errore durante il ripristino: ${err.message || 'File JSON non valido'}`);
    } finally {
      setIsRestoringBackup(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCopyJsonBackup = async () => {
    try {
      setIsExportingBackup(true);
      const backup = await fetchAllDatabaseData(currentUser?.email || currentUser?.displayName);
      setLastBackupInfo(backup);
      await navigator.clipboard.writeText(JSON.stringify(backup, null, 2));
      setCopiedBackup(true);
      setTimeout(() => setCopiedBackup(false), 3000);
    } catch (e) {
      console.error("Errore copia JSON:", e);
      alert("Impossibile copiare negli appunti.");
    } finally {
      setIsExportingBackup(false);
    }
  };

  const [extractingLimits, setExtractingLimits] = useState(false);

  useEffect(() => {
    if (settings) {
      setLatInput(String(settings.latitude ?? ''));
      setLngInput(String(settings.longitude ?? ''));
    }
  }, [settings?.latitude, settings?.longitude]);

  useEffect(() => {
    setSeasonStartInput(seasonBounds.start);
    setSeasonEndInput(seasonBounds.end);
  }, [seasonBounds.start, seasonBounds.end, selectedSeason]);

  useEffect(() => {
    setActiveSeasonDraft(systemActiveSeason);
    const nextSuggested = getNextSeasonKey(systemActiveSeason);
    setNewSeasonKey(nextSuggested);
    const bounds = getSeasonStartEnd(nextSuggested, settings);
    setNewSeasonStart(bounds.start);
    setNewSeasonEnd(bounds.end);
  }, [systemActiveSeason]);

  useEffect(() => {
    if (currentUser?.role !== 'admin') {
      setLoading(false);
      return;
    }
    const unsubUsers = subscribeToUsers((data) => {
      setUsers(data);
      setLoading(false);
    });
    const unsubBudget = subscribeToBudgetItems(setBudgetItems);
    
    checkPdfStatus();

    return () => {
      unsubUsers();
      unsubBudget();
    };
  }, [currentUser?.role]);

  const checkPdfStatus = async () => {
    try {
      const response = await authFetch(`/api/admin/check-regulation?t=${Date.now()}`);
      if (response && response.ok) {
        const data = await response.json();
        setPdfInfo(data);
      } else {
        setPdfInfo({ exists: false });
      }
    } catch (error) {
      console.warn("Could not check PDF status via API:", error);
      setPdfInfo({ exists: false });
    }
  };

  const toggleActive = async (user: UserProfile) => {
    await updateUserProfile(user.uid, { isActive: !user.isActive });
  };

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    const uid = userToDelete.uid;
    console.log("Deleting user with UID:", uid);
    
    if (uid === currentUser?.uid) {
      alert("Non puoi eliminare il tuo stesso account.");
      setShowDeleteConfirm(false);
      return;
    }

    try {
      await deleteUser(uid);
      console.log("User successfully deleted from Firestore");
      setShowDeleteConfirm(false);
      setUserToDelete(null);
      // Small feedback
      alert("Utente eliminato correttamente.");
    } catch (error) {
      console.error("Delete error:", error);
      alert("Errore durante l'eliminazione dell'utente. Verifica i permessi o la connessione.");
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.displayName.trim() || !newUser.email.trim()) return;
    const quotaVal = newUser.seasonalQuota ?? 0;
    const createdUid = await addUserManually({
      displayName: newUser.displayName.trim(),
      email: newUser.email.trim(),
      username: newUser.username?.trim() || newUser.email.trim(),
      birthDate: newUser.birthDate?.trim() || '',
      role: newUser.role,
      isActive: true,
      assignedDaysOfWeek: newUser.assignedDaysOfWeek || [],
      seasonalQuota: selectedSeason === systemActiveSeason ? quotaVal : 0,
      seasonalQuotas: { [selectedSeason]: quotaVal }
    });
    const rawPass = newUser.password?.trim();
    if (rawPass && createdUid) {
      try {
        const pwRes = await authFetch('/api/auth/set-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetUid: createdUid, newPassword: rawPass })
        });
        const pwData = await pwRes.json().catch(() => ({}));
        if (pwRes.ok && pwData?.passwordHash) {
          await updateUserProfile(createdUid, { passwordHash: pwData.passwordHash, password: '' } as any);
        }
      } catch (pwErr) {
        console.error('Errore impostazione password iniziale utente:', pwErr);
      }
    }
    setUserCreatedStatus('success');
    setTimeout(() => {
      setShowAddModal(false);
      setUserCreatedStatus('idle');
      setNewUser({ displayName: '', email: '', username: '', password: '', birthDate: '', role: 'quotista', assignedDaysOfWeek: [], seasonalQuota: 0 });
    }, 2000);
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || !editingUser.displayName.trim() || !editingUser.email.trim()) return;
    const quotaVal = Number(editingUser.seasonalQuota) || 0;
    const updates: Partial<UserProfile> = {
      displayName: editingUser.displayName.trim(),
      email: editingUser.email.trim(),
      username: editingUser.username?.trim() || '',
      birthDate: editingUser.birthDate?.trim() || '',
      role: editingUser.role,
      assignedDaysOfWeek: editingUser.assignedDaysOfWeek || [],
      seasonalQuotas: {
        ...(editingUser.seasonalQuotas || {}),
        [selectedSeason]: quotaVal
      }
    };
    if (selectedSeason === systemActiveSeason) {
      updates.seasonalQuota = quotaVal;
    }
    await updateUserProfile(editingUser.uid, updates);
    const rawPass = editingUser.password?.trim();
    if (rawPass) {
      const pwRes = await authFetch('/api/auth/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUid: editingUser.uid, newPassword: rawPass })
      });
      const pwData = await pwRes.json().catch(() => ({}));
      if (pwRes.ok && pwData?.passwordHash) {
        await updateUserProfile(editingUser.uid, { passwordHash: pwData.passwordHash, password: '' } as any);
      }
    }
    setShowEditModal(false);
    setEditingUser(null);
  };

  const changeRole = async (user: UserProfile, role: UserProfile['role']) => {
    await updateUserProfile(user.uid, { role });
  };

  const toggleDay = (currentDays: number[], dayIdx: number) => {
    if (currentDays.includes(dayIdx)) {
      return currentDays.filter(d => d !== dayIdx);
    } else {
      return [...currentDays, dayIdx].sort();
    }
  };

  const changeRecurringDay = async (user: UserProfile, dayIdx: number) => {
    const newDays = toggleDay(user.assignedDaysOfWeek || [], dayIdx);
    await updateUserProfile(user.uid, { assignedDaysOfWeek: newDays });
  };

  const extractCoords = () => {
    if (!mapsLink) return;
    setExtractError(false);
    // Regex matches @lat,lng format commonly found in Google Maps URLs
    const regex = /@(-?\d+\.\d+),(-?\d+\.\d+)/;
    const match = mapsLink.match(regex);
    if (match) {
      setLatInput(match[1]);
      setLngInput(match[2]);
      setMapsLink('');
    } else {
      setExtractError(true);
      setTimeout(() => setExtractError(false), 5000);
    }
  };

  const handleSettingsUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!settings) return;
    setSaveStatus('saving');
    const parsedLat = parseFloat(latInput);
    const parsedLng = parseFloat(lngInput);
    const nextActiveSeason = isValidSeasonKey(activeSeasonDraft) ? activeSeasonDraft : systemActiveSeason;
    const nextSeasonConfigs: NonNullable<LakeSettings['seasonConfigs']> = {
      ...(settings.seasonConfigs || {}),
      [selectedSeason]: {
        seasonStart: seasonStartInput,
        seasonEnd: seasonEndInput
      }
    };
    const activeBounds = nextActiveSeason === selectedSeason
      ? { seasonStart: seasonStartInput, seasonEnd: seasonEndInput }
      : (() => {
          const b = getSeasonStartEnd(nextActiveSeason, { ...settings, seasonConfigs: nextSeasonConfigs });
          return { seasonStart: b.start, seasonEnd: b.end };
        })();

    const updates: Partial<LakeSettings> = {
      latitude: isNaN(parsedLat) ? settings.latitude : parsedLat,
      longitude: isNaN(parsedLng) ? settings.longitude : parsedLng,
      activeSeason: nextActiveSeason,
      seasonStart: activeBounds.seasonStart,
      seasonEnd: activeBounds.seasonEnd,
      seasonConfigs: nextSeasonConfigs
    };
    try {
      // If activeSeason changed, sync legacy user.seasonalQuota from each user's per-season map (while preserving previous season)
      if (nextActiveSeason !== systemActiveSeason) {
        const userSyncPromises = users.map(u => {
          const prevVal = getUserQuotaForSeason(u, systemActiveSeason, systemActiveSeason);
          const targetVal = getUserQuotaForSeason(u, nextActiveSeason, systemActiveSeason);
          const mergedMap = {
            ...(u.seasonalQuotas || {}),
            [systemActiveSeason]: prevVal
          };
          if (mergedMap[nextActiveSeason] === undefined) {
            mergedMap[nextActiveSeason] = targetVal;
          }
          return updateUserProfile(u.uid, {
            seasonalQuotas: mergedMap,
            seasonalQuota: mergedMap[nextActiveSeason]
          });
        });
        await Promise.all(userSyncPromises);
      }
      await updateSettings(updates);
      setSaveStatus('success');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (error) {
      setSaveStatus('error');
    }
  };

  const handlePrepareNewSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidSeasonKey(newSeasonKey)) {
      alert('Inserisci la stagione nel formato YYYY/YYYY (es. 2027/2028).');
      return;
    }
    if (!newSeasonStart || !newSeasonEnd || newSeasonStart > newSeasonEnd) {
      alert('Verifica le date di inizio e fine della nuova stagione.');
      return;
    }

    setPreparingNewSeason(true);
    setNewSeasonResultMsg(null);
    try {
      const sourceSeason = selectedSeason || systemActiveSeason;

      const sourceBounds = getSeasonStartEnd(sourceSeason, settings);
      const nextConfigs: NonNullable<LakeSettings['seasonConfigs']> = {
        ...(settings?.seasonConfigs || {}),
        [sourceSeason]: settings?.seasonConfigs?.[sourceSeason] || {
          seasonStart: sourceBounds.start,
          seasonEnd: sourceBounds.end
        },
        [newSeasonKey]: {
          seasonStart: newSeasonStart,
          seasonEnd: newSeasonEnd
        }
      };

      const settingsPayload: Partial<LakeSettings> = {
        seasonConfigs: nextConfigs
      };
      if (activateImmediately) {
        settingsPayload.activeSeason = newSeasonKey;
        settingsPayload.seasonStart = newSeasonStart;
        settingsPayload.seasonEnd = newSeasonEnd;
      }

      // 2. Preserve existing quotas & optionally copy into newSeasonKey
      const userPromises = users.map(u => {
        const currentQuotas = { ...(u.seasonalQuotas || {}) };
        if (currentQuotas[systemActiveSeason] === undefined) {
          currentQuotas[systemActiveSeason] = getUserQuotaForSeason(u, systemActiveSeason, systemActiveSeason);
        }
        if (copyQuotasOnNewSeason && currentQuotas[newSeasonKey] === undefined) {
          currentQuotas[newSeasonKey] = getUserQuotaForSeason(u, sourceSeason, systemActiveSeason);
        }
        const updatePayload: Partial<UserProfile> = {
          seasonalQuotas: currentQuotas
        };
        if (activateImmediately) {
          updatePayload.seasonalQuota = currentQuotas[newSeasonKey] ?? 0;
        }
        return updateUserProfile(u.uid, updatePayload);
      });
      await Promise.all(userPromises);

      // 3. Optionally clone budget items if none exist yet for newSeasonKey
      if (copyBudgetOnNewSeason) {
        const existingTargetBudget = getBudgetItemsForSeason(budgetItems, newSeasonKey);
        if (existingTargetBudget.length === 0) {
          const sourceBudget = getBudgetItemsForSeason(budgetItems, sourceSeason);
          await Promise.all(
            sourceBudget.map(b =>
              addBudgetItem({
                label: b.label,
                amount: b.amount,
                type: b.type || 'uscita',
                season: newSeasonKey
              })
            )
          );
        }
      }

      // 4. Optionally clone hunting limits & hunting times if none exist explicitly yet for newSeasonKey
      if (copyLimitsOnNewSeason) {
        if (!hasExplicitLimitsForSeason(allLimits, newSeasonKey)) {
          const sourceLimits = getLimitsForSeason(allLimits, sourceSeason);
          await Promise.all(
            sourceLimits.map(l =>
              saveHuntingLimit({
                id: getSeasonLimitId(l.species, newSeasonKey),
                species: l.species,
                dailyLimit: l.dailyLimit,
                seasonalLimit: l.seasonalLimit,
                huntingPeriod: l.huntingPeriod || '',
                notes: l.notes || '',
                isDeroga: l.isDeroga,
                season: newSeasonKey,
                updatedAt: new Date().toISOString()
              })
            )
          );
        }

        const existingTargetTimes = getHuntingTimesForSeason(allHuntingTimes, newSeasonKey);
        if (existingTargetTimes.length === 0) {
          const sourceTimes = getHuntingTimesForSeason(allHuntingTimes, sourceSeason);
          const sourceStartY = parseInt(sourceSeason.slice(0, 4), 10);
          const targetStartY = parseInt(newSeasonKey.slice(0, 4), 10);
          const deltaYears = !isNaN(sourceStartY) && !isNaN(targetStartY) ? targetStartY - sourceStartY : 1;
          await Promise.all(
            sourceTimes.map(t =>
              addHuntingTime({
                startDate: shiftDateYear(t.startDate, deltaYears),
                endDate: shiftDateYear(t.endDate, deltaYears),
                startTime: t.startTime,
                endTime: t.endTime,
                season: newSeasonKey
              })
            )
          );
        }
      }

      await updateSettings(settingsPayload);
      setSelectedSeason(newSeasonKey);
      setShowNewSeasonWizard(false);
      setNewSeasonResultMsg(
        activateImmediately
          ? `Stagione ${newSeasonKey} creata e attivata su tutto il portale (stagioni precedenti conservate).`
          : `Stagione ${newSeasonKey} preparata in bozza! Puoi configurare quote, budget, limiti e orari senza cambiare la vista dei Quotisti (${systemActiveSeason}).`
      );
      setTimeout(() => setNewSeasonResultMsg(null), 9000);
    } catch (err: any) {
      console.error('Errore preparazione stagione:', err);
      alert('Errore durante la preparazione della nuova stagione: ' + (err?.message || 'Errore sconosciuto'));
    } finally {
      setPreparingNewSeason(false);
    }
  };

  const handleMaterializeSeasonLimits = async () => {
    setCloningSeasonLimits(true);
    try {
      await Promise.all(
        limits.map(l =>
          saveHuntingLimit({
            ...l,
            id: getSeasonLimitId(l.species, selectedSeason, l.id, l.season),
            season: selectedSeason,
            updatedAt: new Date().toISOString()
          })
        )
      );
    } catch (err) {
      console.error('Error cloning season limits:', err);
      alert('Errore durante la creazione dei limiti dedicati alla stagione.');
    } finally {
      setCloningSeasonLimits(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== 'application/pdf') {
      alert("Solo i file PDF sono ammessi.");
      return;
    }

    setUploadingPdf(true);
    setUploadStatus(null);

    const formData = new FormData();
    formData.append('pdf', file);

    try {
      const response = await authFetch('/api/admin/upload-regulation', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        setUploadStatus('success');
        checkPdfStatus();
      } else {
        setUploadStatus('error');
      }
    } catch (error) {
      console.error("Upload error:", error);
      setUploadStatus('error');
    } finally {
      setUploadingPdf(false);
      setTimeout(() => setUploadStatus(null), 5000);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert("Solo i file immagine (PNG, JPG, WEBP) sono ammessi.");
      return;
    }

    setUploadingLogo(true);
    setLogoUploadStatus(null);

    const formData = new FormData();
    formData.append('logo', file);

    try {
      const response = await authFetch('/api/admin/upload-logo', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        setLogoUploadStatus('success');
        setLogoTimestamp(Date.now());
        window.dispatchEvent(new Event('lake-logo-updated'));
      } else {
        setLogoUploadStatus('error');
      }
    } catch (error) {
      console.error("Logo upload error:", error);
      setLogoUploadStatus('error');
    } finally {
      setUploadingLogo(false);
      setTimeout(() => setLogoUploadStatus(null), 5000);
    }
  };

  const handleExtractLimits = async () => {
    setExtractingLimits(true);
    setExtractError(false);
    try {
      const response = await authFetch('/api/admin/extract-limits', { method: 'POST' });
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || "Failed to extract");
      }
      
      setExtractedProspect(data);
    } catch (error: any) {
      console.error(error);
      alert("Errore estrazione: " + (error.message || "Errore sconosciuto"));
      setExtractError(true);
    } finally {
      setExtractingLimits(false);
    }
  };

  const handleSaveExtractedLimits = async () => {
    if (!extractedProspect) return;
    setSaveStatus('saving');
    try {
      const promises = extractedProspect.map(p => {
        const cleanSpecies = p.species?.split('(')[0].trim() || 'Sconosciuta';
        return saveHuntingLimit({
          id: getSeasonLimitId(cleanSpecies, selectedSeason),
          species: cleanSpecies,
          dailyLimit: p.dailyLimit || 0,
          seasonalLimit: p.seasonalLimit || 0,
          huntingPeriod: p.huntingPeriod || '',
          notes: p.notes || '',
          season: selectedSeason,
          updatedAt: new Date().toISOString()
        });
      });
      await Promise.all(promises);
      setExtractedProspect(null);
      setSaveStatus('success');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (error) {
      setSaveStatus('error');
    }
  };

  const handleExtractTimes = async () => {
    setExtractingTimes(true);
    setExtractTimesError(false);
    try {
      const response = await authFetch('/api/admin/extract-hunting-times', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonStart: seasonBounds.start,
          seasonEnd: seasonBounds.end
        })
      });
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || "Failed to extract");
      }
      
      setExtractedTimesProspect(data);
    } catch (error: any) {
      console.error(error);
      alert("Errore estrazione orari: " + (error.message || "Errore sconosciuto"));
      setExtractTimesError(true);
    } finally {
      setExtractingTimes(false);
    }
  };

  const handleSaveExtractedTimes = async () => {
    if (!extractedTimesProspect) return;
    setSaveTimesStatus('saving');
    try {
      const promises = extractedTimesProspect.map(time => {
        if (time.startDate && time.endDate && time.startTime && time.endTime) {
          return addHuntingTime({
            startDate: time.startDate,
            endDate: time.endDate,
            startTime: time.startTime,
            endTime: time.endTime,
            season: selectedSeason
          });
        }
        return Promise.resolve();
      });
      await Promise.all(promises);
      setSaveTimesStatus('success');
      setExtractedTimesProspect(null);
      alert("Orari di caccia estratti e salvati correttamente!");
    } catch (error) {
      console.error(error);
      setSaveTimesStatus('error');
      alert("Errore durante il salvataggio degli orari.");
    } finally {
      setSaveTimesStatus('idle');
    }
  };

  const startEditingLimit = (limit: HuntingLimit) => {
    setEditingLimitId(limit.id);
    setLimitDraft({ ...limit });
  };

  const cancelLimitEdit = () => {
    setEditingLimitId(null);
    setLimitDraft(null);
  };

  const handleUpdateLimit = async () => {
    if (!limitDraft) return;
    try {
      const targetId = getSeasonLimitId(limitDraft.species, selectedSeason, limitDraft.id, limitDraft.season);
      await saveHuntingLimit({
        ...limitDraft,
        id: targetId,
        season: selectedSeason,
        updatedAt: new Date().toISOString()
      });
      setEditingLimitId(null);
      setLimitDraft(null);
    } catch (error) {
      alert("Errore durante l'aggiornamento");
    }
  };

  const isDerogaLimit = (limit: HuntingLimit) => {
    if (limit.isDeroga === true) return true;
    if (limit.notes && limit.notes.toLowerCase().includes('deroga')) return true;
    const s = (limit.species || '').toLowerCase().trim();
    return s === 'moriglione' || s === 'pavoncella';
  };

  const updateDerogaDraft = (id: string, field: 'seasonalLimit' | 'dailyLimit' | 'huntingPeriod' | 'notes', value: any) => {
    setDerogaDrafts(prev => ({
      ...prev,
      [id]: {
        ...(prev[id] || {}),
        [field]: value
      }
    }));
  };

  const derogaLimits = React.useMemo(() => {
    const list: HuntingLimit[] = [];
    const seen = new Set<string>();

    limits.forEach(l => {
      if (isDerogaLimit(l)) {
        list.push(l);
        seen.add(l.species.toLowerCase().trim());
      }
    });

    const defaultPeriod = `${safeFormatDate(seasonBounds.start, 'dd/MM/yyyy')} - ${safeFormatDate(seasonBounds.end, 'dd/MM/yyyy')}`;

    // Ensure Moriglione is always present in deroga
    if (!seen.has('moriglione')) {
      const existingMoriglione = limits.find(l => (l.species || '').toLowerCase().trim() === 'moriglione');
      list.push(existingMoriglione ? { ...existingMoriglione, isDeroga: true } : {
        id: getSeasonLimitId('Moriglione', selectedSeason),
        species: 'Moriglione',
        dailyLimit: 4,
        seasonalLimit: 4,
        huntingPeriod: defaultPeriod,
        notes: 'Deroga ATC',
        isDeroga: true,
        season: selectedSeason,
        updatedAt: new Date().toISOString()
      });
      seen.add('moriglione');
    }

    // Ensure Pavoncella is always present in deroga
    if (!seen.has('pavoncella')) {
      const existingPavoncella = limits.find(l => (l.species || '').toLowerCase().trim() === 'pavoncella');
      list.push(existingPavoncella ? { ...existingPavoncella, isDeroga: true } : {
        id: getSeasonLimitId('Pavoncella', selectedSeason),
        species: 'Pavoncella',
        dailyLimit: 2,
        seasonalLimit: 2,
        huntingPeriod: defaultPeriod,
        notes: 'Deroga ATC',
        isDeroga: true,
        season: selectedSeason,
        updatedAt: new Date().toISOString()
      });
      seen.add('pavoncella');
    }

    return list.sort((a, b) => a.species.localeCompare(b.species));
  }, [limits, seasonBounds, selectedSeason]);

  const candidateSpecies = React.useMemo(() => {
    const inDeroga = new Set(derogaLimits.map(l => canonicalizeSpecies(l.species).toLowerCase().trim()));
    const all = Array.from(new Set([
      ...SPECIES_LIST.filter(s => s !== 'Altro' && s !== 'Stampi').map(s => canonicalizeSpecies(s)),
      'Storno',
      'Tortora',
      'Piccione'
    ])).sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
    return all.filter(s => !inDeroga.has(s.toLowerCase().trim()));
  }, [derogaLimits]);

  const handleSaveDerogaLimit = async (limit: HuntingLimit) => {
    setSavingDerogaId(limit.id);
    try {
      const draft = derogaDrafts[limit.id];
      const targetId = getSeasonLimitId(limit.species, selectedSeason, limit.id, limit.season);
      const updatedLimit: HuntingLimit = {
        ...limit,
        id: targetId,
        seasonalLimit: draft?.seasonalLimit !== undefined ? draft.seasonalLimit : (typeof limit.seasonalLimit === 'number' ? limit.seasonalLimit : 0),
        dailyLimit: draft?.dailyLimit !== undefined ? draft.dailyLimit : (typeof limit.dailyLimit === 'number' ? limit.dailyLimit : 0),
        huntingPeriod: draft?.huntingPeriod !== undefined ? draft.huntingPeriod : (limit.huntingPeriod || ''),
        notes: draft?.notes !== undefined ? draft.notes : (limit.notes || 'Deroga ATC'),
        isDeroga: true,
        season: selectedSeason,
        updatedAt: new Date().toISOString()
      };
      await saveHuntingLimit(updatedLimit);
      setSavedDerogaSuccessId(limit.id);
      setTimeout(() => {
        setSavedDerogaSuccessId(null);
      }, 2500);
    } catch (err) {
      console.error("Error saving deroga limit:", err);
      alert("Errore durante il salvataggio dei limiti di deroga.");
    } finally {
      setSavingDerogaId(null);
    }
  };

  const handleRemoveFromDeroga = async (limit: HuntingLimit) => {
    if (!window.confirm(`Rimuovere "${limit.species}" dall'elenco delle specie in deroga?`)) return;
    try {
      const targetId = getSeasonLimitId(limit.species, selectedSeason, limit.id, limit.season);
      const updated: HuntingLimit = {
        ...limit,
        id: targetId,
        isDeroga: false,
        season: selectedSeason,
        notes: (limit.notes || '').replace(/deroga\s*atc/gi, '').trim(),
        updatedAt: new Date().toISOString()
      };
      await saveHuntingLimit(updated);
    } catch (err) {
      console.error("Error removing from deroga:", err);
      alert("Errore durante la rimozione.");
    }
  };

  const handleAddDerogaSpecies = async () => {
    const chosen = newDerogaSpecies === 'custom' ? customDerogaSpecies.trim() : newDerogaSpecies.trim();
    if (!chosen) {
      alert("Seleziona o specifica la specie da abilitare in deroga.");
      return;
    }

    setIsAddingDeroga(true);
    try {
      const existing = limits.find(l => l.species.toLowerCase().trim() === chosen.toLowerCase().trim());
      const id = getSeasonLimitId(chosen, selectedSeason, existing?.id, existing?.season);

      const defaultPeriod = `${safeFormatDate(seasonBounds.start, 'dd/MM/yyyy')} - ${safeFormatDate(seasonBounds.end, 'dd/MM/yyyy')}`;

      const toSave: HuntingLimit = {
        id,
        species: chosen,
        seasonalLimit: Number(newDerogaSeasonalLimit) || 0,
        dailyLimit: Number(newDerogaDailyLimit) || 0,
        huntingPeriod: newDerogaPeriod.trim() || (existing?.huntingPeriod || defaultPeriod),
        notes: newDerogaNotes.trim() || 'Deroga ATC',
        isDeroga: true,
        season: selectedSeason,
        updatedAt: new Date().toISOString()
      };

      await saveHuntingLimit(toSave);
      setNewDerogaSpecies('');
      setCustomDerogaSpecies('');
      setAddDerogaSuccess(true);
      setTimeout(() => setAddDerogaSuccess(false), 3000);
    } catch (err) {
      console.error("Error adding deroga species:", err);
      alert("Errore durante l'attivazione della specie in deroga.");
    } finally {
      setIsAddingDeroga(false);
    }
  };

  const weekDays = [
    { name: 'Lunedì', short: 'Lun', letter: 'L', idx: 1 },
    { name: 'Martedì', short: 'Mar', letter: 'M', idx: 2 },
    { name: 'Mercoledì', short: 'Mer', letter: 'M', idx: 3 },
    { name: 'Giovedì', short: 'Gio', letter: 'G', idx: 4 },
    { name: 'Venerdì', short: 'Ven', letter: 'V', idx: 5 },
    { name: 'Sabato', short: 'Sab', letter: 'S', idx: 6 },
    { name: 'Domenica', short: 'Dom', letter: 'D', idx: 0 }
  ];

  if (currentUser?.role !== 'admin') {
    return (
      <div className="flex flex-col items-center justify-center p-10 text-center">
        <ShieldAlert size={64} className="text-rose-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-900">Accesso Negato</h1>
        <p className="text-slate-500">Solo Stefano può accedere a questa sezione.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-serif text-lake-green">Pannello di Controllo</h1>
          <p className="text-slate-gray font-medium">Gestione utenti, permessi, impostazioni e sicurezza dati</p>
        </div>

        <button
          onClick={handleExportBackup}
          disabled={isExportingBackup}
          className="flex items-center gap-2 px-4 py-2.5 bg-lake-green text-accent-gold font-bold text-xs uppercase tracking-wider rounded-lg shadow-md hover:bg-lake-green/90 active:scale-95 transition-all disabled:opacity-50"
          title="Scarica un file .json con tutti i dati del lago"
        >
          {isExportingBackup ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <HardDriveDownload size={16} />
          )}
          <span>{isExportingBackup ? 'Esportazione...' : 'Salva Backup (.JSON)'}</span>
        </button>
      </header>

      {backupSuccessMessage && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold">{backupSuccessMessage}</p>
          </div>
          <button
            onClick={() => setBackupSuccessMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 text-xs font-bold uppercase p-1"
          >
            <X size={16} />
          </button>
        </motion.div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="card-polish flex flex-col gap-2">
          <span className="text-[0.6rem] font-bold text-slate-gray uppercase tracking-widest leading-none">Utenti</span>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tighter">{users.length}</p>
        </div>
        <div className="card-polish flex flex-col gap-2">
          <span className="text-[0.6rem] font-bold text-lake-green uppercase tracking-widest leading-none">Soci</span>
          <p className="text-2xl sm:text-3xl font-bold text-lake-green tracking-tighter">
            {users.filter(u => u.role === 'socio' && u.isActive).length}
          </p>
        </div>
        <div className="card-polish flex flex-col gap-2">
          <span className="text-[0.6rem] font-bold text-accent-gold uppercase tracking-widest leading-none">Quotisti</span>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tighter">
            {users.filter(u => u.role === 'quotista' && u.isActive).length}
          </p>
        </div>
        <div className="card-polish flex flex-col gap-2">
          <span className="text-[0.6rem] font-bold text-rose-500 uppercase tracking-widest leading-none">Inattivi</span>
          <p className="text-2xl sm:text-3xl font-bold text-rose-700 tracking-tighter">
            {users.filter(u => !u.isActive).length}
          </p>
        </div>
      </div>

      <section className="card-polish !p-0 overflow-hidden shadow-sm">
        <div className="p-4 sm:p-6 border-b border-slate-100 bg-off-white/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-gray uppercase tracking-widest mb-0.5">Gestione Utenti • Stagione {selectedSeason}</h2>
            <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Gestisci ruoli, attivazioni, quote stagionali e giornate fisse.</p>
          </div>
          <span className="text-[10px] font-bold text-lake-green bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded whitespace-nowrap self-start sm:self-center">
            Attiva portale: {systemActiveSeason}
          </span>
        </div>
        <div className="overflow-x-auto scrollbar-hide">
          <table className="w-full text-left min-w-[320px]">
            <thead className="bg-off-white border-b border-slate-100">
              <tr className="text-[0.6rem] sm:text-[0.65rem] font-bold text-slate-400 uppercase tracking-widest">
                <th className="px-3 sm:px-6 py-3">Utente</th>
                <th className="px-3 sm:px-6 py-3 text-center hidden sm:table-cell">Stato</th>
                <th className="px-3 sm:px-6 py-3">Ruolo</th>
                <th className="px-3 sm:px-6 py-3 hidden xl:table-cell">Data Nascita</th>
                <th className="px-3 sm:px-6 py-3 hidden lg:table-cell">Quota {selectedSeason} (€)</th>
                <th className="px-3 sm:px-6 py-3 hidden md:table-cell">Giorno Fisso</th>
                <th className="px-3 sm:px-6 py-3 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-3 sm:px-6 py-10 text-center text-slate-300 italic font-medium">Caricamento utenti...</td>
                </tr>
              ) : users.map((user) => (
                <tr key={user.uid || user.email} className="hover:bg-slate-50 transition-colors">
                  <td className="px-3 sm:px-6 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-2 sm:gap-3">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 bg-slate-100 rounded flex items-center justify-center font-bold text-slate-400 text-[10px] sm:text-xs border border-slate-200 shrink-0">
                        {user.displayName[0]}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-none mb-0.5 truncate max-w-[80px] sm:max-w-none">{user.displayName}</p>
                        <p className="text-[9px] text-slate-400 font-medium tracking-tight truncate hidden sm:block">
                          {user.email}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 sm:px-6 py-3 text-center whitespace-nowrap hidden sm:table-cell">
                    <span className={cn(
                      "text-[8px] sm:text-[9px] font-bold uppercase px-2 py-0.5 rounded-full border",
                      user.isActive ? "bg-emerald-50 text-emerald-700 border-emerald-100" : "bg-amber-50 text-amber-700 border-amber-100"
                    )}>
                      {user.isActive ? 'Attivo' : 'Attesa'}
                    </span>
                  </td>
                  <td className="px-3 sm:px-6 py-3 whitespace-nowrap">
                    <select 
                      disabled={user.uid === currentUser?.uid}
                      value={user.role}
                      onChange={(e) => changeRole(user, e.target.value as any)}
                      className="bg-white border border-slate-200 rounded px-1.5 py-0.5 text-[8px] sm:text-[10px] font-bold uppercase text-slate-gray focus:border-lake-green outline-none disabled:opacity-50"
                    >
                      <option value="quotista">Quotista</option>
                      <option value="socio">Socio</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td className="px-3 sm:px-6 py-3 whitespace-nowrap hidden xl:table-cell">
                    {user.birthDate ? (
                      <span className="text-[10px] font-semibold text-slate-700 flex items-center gap-1">
                        <Cake size={11} className="text-accent-gold shrink-0" />
                        {safeFormatDate(user.birthDate, 'dd/MM/yyyy')}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-300 font-medium italic">Non impostata</span>
                    )}
                  </td>
                  <td className="px-3 sm:px-6 py-3 whitespace-nowrap hidden lg:table-cell">
                    {(() => {
                      const seasonQuotaVal = getUserQuotaForSeason(user, selectedSeason, systemActiveSeason);
                      return (
                        <span className="text-[10px] font-bold text-slate-600 tabular-nums">
                          {user.role === 'socio' ? (
                            <span className="text-slate-400 font-medium italic">Nessuna (Socio)</span>
                          ) : seasonQuotaVal > 0 ? (
                            `€${seasonQuotaVal.toLocaleString()}`
                          ) : (
                            <span className="text-slate-300 font-medium italic">Non impostata</span>
                          )}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-3 sm:px-6 py-3 whitespace-nowrap hidden md:table-cell">
                    <div className="flex gap-1">
                      {weekDays.map(day => (
                        <button
                          key={day.idx}
                          onClick={() => changeRecurringDay(user, day.idx)}
                          className={cn(
                            "w-5 h-5 rounded-full text-[8px] font-black flex items-center justify-center transition-all",
                            (user.assignedDaysOfWeek || []).includes(day.idx)
                              ? "bg-lake-green text-white shadow-sm"
                              : "bg-slate-100 text-slate-300 hover:bg-slate-200"
                          )}
                          title={day.name}
                        >
                          {day.letter}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 sm:px-6 py-3 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <button 
                        disabled={user.uid === currentUser?.uid}
                        onClick={() => toggleActive(user)}
                        className={cn(
                          "text-[8px] sm:text-[9px] font-bold uppercase px-2 py-1 rounded transition-all active:scale-95 disabled:opacity-50",
                          user.isActive 
                            ? "text-rose-600 bg-rose-50 border border-rose-100 hover:bg-rose-100" 
                            : "bg-emerald-600 text-white hover:bg-emerald-700"
                        )}
                      >
                        {user.isActive ? (
                          <span className="hidden sm:inline">Blocca</span>
                        ) : (
                          <span className="hidden sm:inline">Attiva</span>
                        )}
                        {user.isActive ? (
                          <span className="sm:hidden">OFF</span>
                        ) : (
                          <span className="sm:hidden">ON</span>
                        )}
                      </button>
                      <button 
                         disabled={user.uid === currentUser?.uid}
                         onClick={() => {
                           setUserToDelete(user);
                           setShowDeleteConfirm(true);
                         }}
                         className="p-1 text-slate-300 hover:text-rose-600"
                      >
                        <Trash2 size={12} className="sm:w-3.5 sm:h-3.5" />
                      </button>
                      <button 
                         onClick={() => {
                           setEditingUser({
                             ...user,
                             seasonalQuota: getUserQuotaForSeason(user, selectedSeason, systemActiveSeason),
                             password: ''
                           });
                           setShowEditModal(true);
                         }}
                         className="p-1 text-slate-300 hover:text-lake-green"
                      >
                         <Save size={12} className="sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {settings && (
        <section className="card-polish !border-t-lake-green space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield size={18} className="text-lake-green" />
              <h2 className="text-lg font-bold text-slate-gray uppercase tracking-widest">Configurazione Lago & Stagione</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {saveStatus === 'success' && (
                <span className="text-[0.6rem] font-black text-emerald-600 bg-emerald-50 px-3 py-1 rounded border border-emerald-100 flex items-center gap-1">
                  <Shield size={10} /> IMPOSTAZIONI SALVATE CON SUCCESSO
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowNewSeasonWizard(!showNewSeasonWizard)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent-gold/15 hover:bg-accent-gold/25 text-amber-900 border border-accent-gold/40 font-bold text-xs transition-all cursor-pointer whitespace-nowrap"
              >
                <Sparkles size={14} className="text-amber-700" />
                <span>{showNewSeasonWizard ? 'Chiudi Preparazione Stagione' : `Prepara Nuova Stagione (${newSeasonKey})`}</span>
              </button>
            </div>
          </div>

          {newSeasonResultMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>{newSeasonResultMsg}</span>
            </div>
          )}

          {showNewSeasonWizard && (
            <form onSubmit={handlePrepareNewSeason} className="p-5 bg-amber-50/60 border border-amber-200 rounded-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xs font-black text-amber-900 uppercase tracking-widest flex items-center gap-2">
                    <Sparkles size={15} className="text-amber-700" /> Prepara / Attiva Prossima Stagione Venatoria
                  </h3>
                  <p className="text-[11px] text-amber-900/80 mt-1 leading-relaxed">
                    Crea una nuova stagione separata senza modificare alcun dato, quota, bilancio, limite o cattura della stagione <strong>{systemActiveSeason}</strong> e precedenti.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[0.6rem] font-black text-amber-900/80 uppercase tracking-widest">Chiave Stagione (YYYY/YYYY)</label>
                  <input
                    type="text"
                    required
                    placeholder="es. 2027/2028"
                    value={newSeasonKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewSeasonKey(val);
                      if (isValidSeasonKey(val)) {
                        const b = getSeasonStartEnd(val, settings);
                        setNewSeasonStart(b.start);
                        setNewSeasonEnd(b.end);
                      }
                    }}
                    className="w-full bg-white border border-amber-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-lake-green tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[0.6rem] font-black text-amber-900/80 uppercase tracking-widest">Data Apertura</label>
                  <input
                    type="date"
                    required
                    value={newSeasonStart}
                    onChange={(e) => setNewSeasonStart(e.target.value)}
                    className="w-full bg-white border border-amber-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[0.6rem] font-black text-amber-900/80 uppercase tracking-widest">Data Chiusura</label>
                  <input
                    type="date"
                    required
                    value={newSeasonEnd}
                    onChange={(e) => setNewSeasonEnd(e.target.value)}
                    className="w-full bg-white border border-amber-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-800">
                <label className="flex items-start gap-2.5 p-2.5 bg-white rounded-lg border border-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyQuotasOnNewSeason}
                    onChange={(e) => setCopyQuotasOnNewSeason(e.target.checked)}
                    className="mt-0.5 accent-lake-green"
                  />
                  <span>
                    <strong className="block text-[11px]">Copia quote cacciatori da {selectedSeason}</strong>
                    <span className="text-[10px] text-slate-500">Salva le quote storiche di {systemActiveSeason} e precompila la nuova stagione.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 bg-white rounded-lg border border-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyBudgetOnNewSeason}
                    onChange={(e) => setCopyBudgetOnNewSeason(e.target.checked)}
                    className="mt-0.5 accent-lake-green"
                  />
                  <span>
                    <strong className="block text-[11px]">Copia voci budget preventivo</strong>
                    <span className="text-[10px] text-slate-500">Duplica le spese previste (es. affitto, spese fisse) nella nuova stagione.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 bg-white rounded-lg border border-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyLimitsOnNewSeason}
                    onChange={(e) => setCopyLimitsOnNewSeason(e.target.checked)}
                    className="mt-0.5 accent-lake-green"
                  />
                  <span>
                    <strong className="block text-[11px]">Copia limiti di carniere e orari</strong>
                    <span className="text-[10px] text-slate-500">Crea una copia indipendente modificabile con il nuovo PDF venatorio.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 bg-white rounded-lg border border-emerald-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activateImmediately}
                    onChange={(e) => setActivateImmediately(e.target.checked)}
                    className="mt-0.5 accent-lake-green"
                  />
                  <span>
                    <strong className="block text-[11px] text-lake-green">Attiva subito per tutto il portale</strong>
                    <span className="text-[10px] text-slate-500">Lascia deselezionato per prepararla in anticipo senza cambiare la vista dei Quotisti.</span>
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNewSeasonWizard(false)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={preparingNewSeason}
                  className="px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider bg-lake-green text-accent-gold hover:bg-lake-green/90 shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {preparingNewSeason ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
                  <span>{preparingNewSeason ? 'Creazione...' : (activateImmediately ? `Crea e Attiva ${newSeasonKey}` : `Prepara ${newSeasonKey} in Bozza`)}</span>
                </button>
              </div>
            </form>
          )}

          <div className="p-4 bg-off-white rounded border border-slate-100">
            <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest block mb-2">Estrai da Google Maps</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input 
                type="text"
                placeholder="Incolla qui il link di Google Maps..."
                value={mapsLink}
                onChange={(e) => setMapsLink(e.target.value)}
                className="flex-1 bg-white border border-slate-200 rounded px-3 py-2 text-sm font-medium text-slate-gray outline-none focus:border-lake-green"
              />
              <button 
                type="button"
                onClick={extractCoords}
                className="bg-slate-700 text-white font-black text-[0.6rem] uppercase tracking-widest px-4 py-3 sm:py-2 rounded shadow hover:bg-slate-800 transition-all whitespace-nowrap"
              >
                Estrai Coordinate
              </button>
            </div>
            <p className="text-[10px] text-slate-400 mt-2 italic font-medium">Incolla l'URL completo di Google Maps per aggiornare automaticamente Latitudine e Longitudine.</p>
            {extractError && (
              <p className="text-[10px] text-rose-500 mt-1 font-bold">Link non valido. Assicurati che contenga le coordinate (es. @45.123,9.123).</p>
            )}
          </div>
          
          <form onSubmit={handleSettingsUpdate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <MapPin size={10} /> Latitudine
              </label>
              <input 
                name="latitude"
                type="number"
                step="any"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <MapPin size={10} /> Longitudine
              </label>
              <input 
                name="longitude"
                type="number"
                step="any"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-gray outline-none focus:border-lake-green"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <Shield size={10} /> Stagione Attiva Portale (Quotisti)
              </label>
              <select
                value={activeSeasonDraft}
                onChange={(e) => setActiveSeasonDraft(e.target.value)}
                className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-lake-green outline-none focus:border-lake-green tabular-nums"
              >
                {Array.from(new Set([systemActiveSeason, ...availableSeasons])).sort((a, b) => b.localeCompare(a)).map(s => (
                  <option key={s} value={s}>
                    {s}{s === systemActiveSeason ? ' (Attualmente attiva)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <Calendar size={10} /> Inizio Stagione ({selectedSeason})
              </label>
              <input 
                name="seasonStart"
                type="date"
                value={seasonStartInput}
                onChange={(e) => setSeasonStartInput(e.target.value)}
                className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                <Calendar size={10} /> Fine Stagione ({selectedSeason})
              </label>
              <input 
                name="seasonEnd"
                type="date"
                value={seasonEndInput}
                onChange={(e) => setSeasonEndInput(e.target.value)}
                className="w-full bg-off-white border border-slate-200 rounded px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
              />
            </div>
            <div className="flex items-end">
              <button 
                type="submit"
                disabled={saveStatus === 'saving'}
                className="w-full bg-lake-green text-accent-gold font-black text-[0.6rem] uppercase tracking-widest py-3 rounded shadow hover:bg-opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Save size={14} /> {saveStatus === 'saving' ? 'Salvataggio...' : 'Salva Impostazioni'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card-polish !border-t-emerald-600">
        <div className="flex items-center gap-2 mb-6">
          <Upload size={18} className="text-emerald-600" />
          <h2 className="text-lg font-bold text-slate-gray uppercase tracking-widest">Logo del Lago / Associazione</h2>
        </div>
        
        <div className="p-6 bg-off-white/50 rounded-xl border border-slate-100 flex flex-col sm:flex-row items-center gap-6">
          <div className="w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center p-1 shrink-0">
            <img 
              src={`/logo_lago.png?v=${logoTimestamp}`} 
              alt="Logo Attuale" 
              className="max-h-full max-w-full object-contain mix-blend-multiply"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>

          <div className="flex-1 space-y-3 text-center sm:text-left">
            <div>
              <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">Logo Ufficiale App & PWA</p>
              <p className="text-[11px] text-slate-500 font-medium">Carica una nuova immagine (PNG, JPG, WebP). Verrà applicata immediatamente nel menu, nella schermata di login e come icona dell'App installata (PWA).</p>
            </div>

            <div className="flex flex-wrap items-center gap-3 justify-center sm:justify-start">
              <input 
                type="file" 
                accept="image/png,image/jpeg,image/webp"
                id="logo-upload-input"
                className="hidden"
                onChange={handleLogoUpload}
              />
              <label 
                htmlFor="logo-upload-input"
                className={cn(
                  "flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-sm border",
                  uploadingLogo 
                    ? "bg-slate-100 text-slate-400 border-slate-200" 
                    : "bg-emerald-600 text-white hover:bg-emerald-700 border-emerald-600 active:scale-95"
                )}
              >
                <Upload size={16} />
                {uploadingLogo ? 'Caricamento...' : 'Carica Nuovo Logo'}
              </label>

              {logoUploadStatus && (
                <span className={cn(
                  "text-xs font-bold uppercase py-1 px-3 rounded-full shadow-xs",
                  logoUploadStatus === 'success' ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                )}>
                  {logoUploadStatus === 'success' ? 'Logo aggiornato con successo!' : 'Errore durante il caricamento'}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="card-polish !border-t-blue-500">
        <div className="flex items-center gap-2 mb-6">
          <FileText size={18} className="text-blue-500" />
          <h2 className="text-lg font-bold text-slate-gray uppercase tracking-widest">Documentazione e Regolamenti</h2>
        </div>
        
        <div className="p-6 bg-off-white/50 rounded-xl border border-slate-100">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-4">Carica Calendario Venatorio (PDF)</label>
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <input 
              type="file" 
              accept="application/pdf"
              id="pdf-upload"
              className="hidden"
              onChange={handlePdfUpload}
            />
            <label 
              htmlFor="pdf-upload"
              className={cn(
                "flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all cursor-pointer border-2 border-dashed",
                uploadingPdf 
                  ? "bg-slate-50 text-slate-400 border-slate-200" 
                  : "bg-white text-blue-600 border-blue-200 hover:bg-blue-50 hover:border-blue-400"
              )}
            >
              <Upload size={20} />
              {uploadingPdf ? 'Caricamento...' : 'Seleziona PDF'}
            </label>
            
            {pdfInfo?.exists && !uploadStatus && (
              <div className="flex items-center gap-3 px-3 py-1.5 bg-blue-50 border border-blue-100 rounded-lg">
                <FileText size={14} className="text-blue-500" />
                <div className="flex-1">
                  <p className="text-[10px] font-bold text-blue-700 leading-none">regulation.pdf</p>
                  <p className="text-[8px] text-blue-400 font-medium">Presente sul server ({(pdfInfo.size! / 1024 / 1024).toFixed(2)} MB)</p>
                </div>
                <button 
                  onClick={async () => {
                    if (confirm('Sei sicuro di voler eliminare il regolamento attuale?')) {
                      const res = await authFetch('/api/admin/delete-regulation', { method: 'DELETE' });
                      if (res.ok) checkPdfStatus();
                    }
                  }}
                  className="p-1 text-blue-400 hover:text-rose-500 transition-colors"
                  title="Elimina PDF"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
            
            {uploadStatus && (
              <span className={cn(
                "text-xs font-bold uppercase py-1 px-3 rounded-full",
                uploadStatus === 'success' ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
              )}>
                {uploadStatus === 'success' ? 'Caricato con successo!' : 'Errore nel caricamento'}
              </span>
            )}
          </div>
          <p className="text-[10px] text-slate-400 mt-4 italic">Questo file potrà essere scaricato direttamente dagli utenti tramite il tasto dedicato in "Oggi al Lago".</p>
        </div>

        {/* AI Limit Extraction */}
        <div className="mt-8 p-6 bg-slate-50 rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Limiti di Carniere • Stagione {selectedSeason}</h3>
              <p className="text-[10px] text-slate-500 uppercase font-black tracking-widest mt-1">Configurazione specie e prelievi massimi per {selectedSeason}</p>
            </div>
            <div className="flex gap-2 items-center relative flex-wrap">
              {limits.length > 0 && hasExplicitLimitsForSeason(allLimits, selectedSeason) && (
                <div className="flex items-center gap-2">
                  {showCleanConfirm ? (
                    <div className="flex items-center gap-2 bg-rose-50 p-1 rounded-lg border border-rose-200">
                      <span className="text-[9px] font-bold text-rose-600 px-2 uppercase">Sicuro ({selectedSeason})?</span>
                      <button 
                        onClick={async () => {
                          setCleaningDb(true);
                          setCleanError(null);
                          setShowCleanConfirm(false);
                          try {
                            const toDelete = allLimits.filter(l =>
                              l.season === selectedSeason || (!l.season && selectedSeason === LEGACY_DEFAULT_SEASON)
                            );
                            await Promise.all(toDelete.map(l => deleteHuntingLimit(l.id)));
                            setCleanSuccess(true);
                            setTimeout(() => setCleanSuccess(false), 3000);
                          } catch (err: any) {
                            console.error("Error cleaning DB:", err);
                            setCleanError(err.message || 'Errore');
                          } finally {
                            setCleaningDb(false);
                          }
                        }}
                        className="bg-rose-600 text-white px-2 py-1 rounded text-[9px] font-black uppercase hover:bg-rose-700"
                      >
                        Sì, cancella
                      </button>
                      <button 
                        onClick={() => setShowCleanConfirm(false)}
                        className="text-slate-400 hover:text-slate-600 px-2 py-1 text-[9px] font-black uppercase"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button 
                      onClick={() => setShowCleanConfirm(true)}
                      disabled={cleaningDb}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold text-[10px] uppercase transition-all shadow-sm border",
                        cleaningDb 
                          ? "bg-slate-100 text-slate-400 border-slate-200" 
                          : cleanSuccess 
                            ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                            : "bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100"
                      )}
                    >
                      {cleaningDb ? (
                        <div className="w-3 h-3 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" />
                      ) : cleanSuccess ? (
                        <UserCheck size={12} />
                      ) : (
                        <Trash2 size={12} />
                      )}
                      {cleaningDb ? 'Pulizia...' : cleanSuccess ? 'Vuoto!' : `Svuota ${selectedSeason}`}
                    </button>
                  )}
                </div>
              )}
              <button
                onClick={handleExtractLimits}
                disabled={extractingLimits}
                className={cn(
                  "flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-xs transition-all shadow-sm",
                  extractingLimits 
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed" 
                    : "bg-accent-gold text-white hover:bg-accent-gold/90"
                )}
              >
              {extractingLimits ? (
                <>
                  <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Analisi PDF in corso...
                </>
              ) : (
                <>
                  <Eye size={16} />
                  Estrai Limiti da PDF
                </>
              )}
            </button>
          </div>
        </div>

          {!hasExplicitLimitsForSeason(allLimits, selectedSeason) && limits.length > 0 && (
            <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                La stagione <strong>{selectedSeason}</strong> sta visualizzando i limiti base condivisi. Puoi creare una copia dedicata per modificarli senza alterare le altre stagioni.
              </span>
              <button
                type="button"
                onClick={handleMaterializeSeasonLimits}
                disabled={cloningSeasonLimits}
                className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {cloningSeasonLimits ? 'Creazione...' : `Crea copia dedicata per ${selectedSeason}`}
              </button>
            </div>
          )}

          {cleanError && (
             <div className="p-3 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold uppercase mb-4">
               Errore pulizia: {cleanError}
             </div>
          )}

          {extractError && (
             <div className="p-3 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold uppercase mb-4">
               Errore durante l'estrazione. Assicurati di aver caricato il PDF e che la chiave Gemini sia configurata.
             </div>
          )}

          {extractedProspect ? (
            <div className="space-y-4">
              <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                  <span className="text-[10px] font-black uppercase text-slate-400">Anteprima dati estratti</span>
                  <div className="flex gap-2">
                    <button onClick={() => setExtractedProspect(null)} className="text-[10px] font-black uppercase text-slate-400 hover:underline">Annulla</button>
                    <button 
                      onClick={handleSaveExtractedLimits} 
                      className="text-[10px] font-black uppercase text-emerald-600 hover:underline"
                      disabled={saveStatus === 'saving'}
                    >
                      {saveStatus === 'saving' ? 'Salvataggio...' : 'Conferma e Salva'}
                    </button>
                  </div>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr>
                        <th className="p-3 text-[9px] font-black uppercase text-slate-400">Specie</th>
                        <th className="p-3 text-[9px] font-black uppercase text-slate-400">Giorno</th>
                        <th className="p-3 text-[9px] font-black uppercase text-slate-400">Stagione</th>
                        <th className="p-3 text-[9px] font-black uppercase text-slate-400">Periodo</th>
                        <th className="p-3 text-[9px] font-black uppercase text-slate-400">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {extractedProspect.map((p, i) => (
                        <tr key={i}>
                          <td className="p-2"><input type="text" value={p.species || ''} onChange={(e) => { const n = [...extractedProspect!]; n[i].species = e.target.value; setExtractedProspect(n); }} className="w-full text-xs font-bold text-slate-700 bg-transparent outline-none border-b border-transparent focus:border-lake-green" /></td>
                          <td className="p-2"><input type="number" value={typeof p.dailyLimit === 'number' && !isNaN(p.dailyLimit) ? p.dailyLimit : 0} onChange={(e) => { const n = [...extractedProspect!]; n[i].dailyLimit = parseInt(e.target.value) || 0; setExtractedProspect(n); }} className="w-full text-xs font-mono text-slate-600 bg-transparent outline-none border-b border-transparent focus:border-lake-green" /></td>
                          <td className="p-2"><input type="number" value={typeof p.seasonalLimit === 'number' && !isNaN(p.seasonalLimit) ? p.seasonalLimit : 0} onChange={(e) => { const n = [...extractedProspect!]; n[i].seasonalLimit = parseInt(e.target.value) || 0; setExtractedProspect(n); }} className="w-full text-xs font-mono text-slate-600 bg-transparent outline-none border-b border-transparent focus:border-lake-green" /></td>
                          <td className="p-2"><input type="text" value={p.huntingPeriod || ''} onChange={(e) => { const n = [...extractedProspect!]; n[i].huntingPeriod = e.target.value; setExtractedProspect(n); }} className="w-full text-xs font-mono text-slate-600 bg-transparent outline-none border-b border-transparent focus:border-lake-green" /></td>
                          <td className="p-2"><input type="text" value={p.notes || ''} onChange={(e) => { const n = [...extractedProspect!]; n[i].notes = e.target.value; setExtractedProspect(n); }} className="w-full text-[10px] text-slate-500 bg-transparent outline-none border-b border-transparent focus:border-lake-green placeholder:opacity-30" placeholder="Aggiungi nota..." /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {limits.map((limit) => (
                <div key={limit.id} className={cn(
                  "p-4 bg-white border rounded-lg shadow-sm group transition-all",
                  editingLimitId === limit.id ? "border-lake-green ring-1 ring-lake-green" : "border-slate-200"
                )}>
                  <div className="flex justify-between items-start mb-2">
                    {editingLimitId === limit.id ? (
                      <input 
                        type="text" 
                        value={limitDraft?.species || ''} 
                        onChange={e => setLimitDraft(prev => prev ? {...prev, species: e.target.value} : null)}
                        className="text-sm font-black text-slate-800 uppercase tracking-tight border-b border-lake-green outline-none w-full mr-2"
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-black text-slate-800 uppercase tracking-tight">{limit.species}</h4>
                        {isDerogaLimit(limit) && (
                          <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                            Deroga
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex gap-1">
                      {editingLimitId === limit.id ? (
                        <>
                          <button onClick={handleUpdateLimit} className="text-emerald-600 hover:text-emerald-700 p-1"><Save size={14} /></button>
                          <button onClick={cancelLimitEdit} className="text-slate-400 hover:text-slate-600 p-1"><X size={14} /></button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => startEditingLimit(limit)} className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-lake-green transition-all"><Edit2 size={14} /></button>
                          <button 
                            onClick={() => deleteHuntingLimit(limit.id)}
                            className="opacity-0 group-hover:opacity-100 p-1 text-rose-400 hover:text-rose-600 transition-all"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex flex-wrap gap-4">
                    <div>
                      <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">Giornale</span>
                      {editingLimitId === limit.id ? (
                         <input 
                          type="number" 
                          value={typeof limitDraft?.dailyLimit === 'number' && !isNaN(limitDraft.dailyLimit) ? limitDraft.dailyLimit : 0} 
                          onChange={e => setLimitDraft(prev => prev ? {...prev, dailyLimit: parseInt(e.target.value) || 0} : null)}
                          className="text-xs font-bold text-lake-green border-b border-slate-100 w-12 outline-none"
                        />
                      ) : (
                        <span className="text-xs font-bold text-lake-green">{limit.dailyLimit || 'No lim.'}</span>
                      )}
                    </div>
                    <div>
                      <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">Stagionale</span>
                      {editingLimitId === limit.id ? (
                        <input 
                          type="number" 
                          value={typeof limitDraft?.seasonalLimit === 'number' && !isNaN(limitDraft.seasonalLimit) ? limitDraft.seasonalLimit : 0} 
                          onChange={e => setLimitDraft(prev => prev ? {...prev, seasonalLimit: parseInt(e.target.value) || 0} : null)}
                          className="text-xs font-bold text-accent-gold border-b border-slate-100 w-12 outline-none"
                        />
                      ) : (
                        <span className="text-xs font-bold text-accent-gold">{limit.seasonalLimit || 'No lim.'}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-[80px]">
                      <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">Periodo</span>
                      {editingLimitId === limit.id ? (
                        <input 
                          type="text" 
                          placeholder="es. 01/09 - 31/01"
                          value={limitDraft?.huntingPeriod || ''} 
                          onChange={e => setLimitDraft(prev => prev ? {...prev, huntingPeriod: e.target.value} : null)}
                          className="text-xs font-bold text-slate-700 border-b border-slate-100 w-full outline-none"
                        />
                      ) : (
                        <span className="text-xs font-bold text-slate-700 truncate block">{limit.huntingPeriod || '-'}</span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-50">
                    <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">Note</span>
                    {editingLimitId === limit.id ? (
                      <input 
                        type="text" 
                        value={limitDraft?.notes || ''} 
                        onChange={e => setLimitDraft(prev => prev ? {...prev, notes: e.target.value} : null)}
                        className="text-[10px] text-slate-500 border-b border-slate-100 w-full outline-none"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400 italic block leading-tight truncate">
                        {limit.notes || 'Nessuna nota'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {limits.length === 0 && (
                <div className="col-span-full py-10 text-center border-2 border-dashed border-slate-200 rounded-xl">
                   <p className="text-xs text-slate-400 italic">Nessun limite configurato. Usa il pulsante in alto per estrarli dal PDF.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Specie Cacciabili in Deroga Section (Moriglione, Pavoncella e Altre) */}
      <section className="card-polish !border-t-amber-500 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold shrink-0">
              <Scale size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-gray uppercase tracking-widest">
                  Specie Cacciabili in Deroga
                </h2>
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                  Moriglione • Pavoncella • Deroghe ATC
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Configurazione autonoma dei tetti massimi stagionali e giornalieri per la stagione attuale e le prossime stagioni venatorie.
              </p>
            </div>
          </div>
        </div>

        {/* Informative banner */}
        <div className="mb-6 p-4 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-3">
          <Info size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-900 leading-relaxed">
            I valori inseriti qui stabiliscono il prelievo massimo autorizzato per ciascun cacciatore.
            Il sistema applicherà questi parametri in tempo reale durante la registrazione delle catture e nei conteggi del tesserino venatorio, notificando subito l'utente e il registro in caso di raggiungimento o superamento della quota.
          </p>
        </div>

        {/* Deroga Species Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
          {derogaLimits.map((limit) => {
            const draft = derogaDrafts[limit.id];
            const currentSeasonal = draft?.seasonalLimit !== undefined ? draft.seasonalLimit : (limit.seasonalLimit ?? 0);
            const currentDaily = draft?.dailyLimit !== undefined ? draft.dailyLimit : (limit.dailyLimit ?? 0);
            const currentPeriod = draft?.huntingPeriod !== undefined ? draft.huntingPeriod : (limit.huntingPeriod || '');
            const currentNotes = draft?.notes !== undefined ? draft.notes : (limit.notes || 'Deroga ATC');
            const isSaving = savingDerogaId === limit.id;
            const isSaved = savedDerogaSuccessId === limit.id;

            return (
              <div 
                key={limit.id} 
                className="p-5 rounded-xl border border-amber-200/80 bg-gradient-to-br from-white to-amber-50/30 shadow-sm flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-black text-slate-800 uppercase tracking-tight">
                        {limit.species}
                      </span>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-amber-500 text-white shadow-xs">
                        In Deroga
                      </span>
                    </div>

                    {limit.species !== 'Moriglione' && limit.species !== 'Pavoncella' && (
                      <button
                        onClick={() => handleRemoveFromDeroga(limit)}
                        className="text-slate-400 hover:text-rose-600 p-1 text-xs transition-colors"
                        title="Rimuovi da deroga"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <label className="block text-[9px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        Massimo Capi Stagionali
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          value={currentSeasonal}
                          onChange={(e) => updateDerogaDraft(limit.id, 'seasonalLimit', parseInt(e.target.value) || 0)}
                          className="w-full text-lg font-black text-amber-700 bg-amber-50/50 px-2 py-1 rounded border border-amber-200 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <span className="text-xs font-bold text-slate-400">capi</span>
                      </div>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <label className="block text-[9px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        Limite Giornaliero
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          value={currentDaily}
                          onChange={(e) => updateDerogaDraft(limit.id, 'dailyLimit', parseInt(e.target.value) || 0)}
                          className="w-full text-lg font-black text-lake-green bg-emerald-50/50 px-2 py-1 rounded border border-emerald-200 focus:outline-none focus:ring-1 focus:ring-lake-green"
                        />
                        <span className="text-xs font-bold text-slate-400">capi</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 mb-4">
                    <div>
                      <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">
                        Periodo Venatorio
                      </label>
                      <input
                        type="text"
                        placeholder="es. 15/09/2026 - 31/01/2027"
                        value={currentPeriod}
                        onChange={(e) => updateDerogaDraft(limit.id, 'huntingPeriod', e.target.value)}
                        className="w-full text-xs font-semibold text-slate-700 bg-white px-2.5 py-1.5 rounded border border-slate-200 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">
                        Note / Riferimento Deroga
                      </label>
                      <input
                        type="text"
                        placeholder="es. Deroga ATC, Delibera n. ..."
                        value={currentNotes}
                        onChange={(e) => updateDerogaDraft(limit.id, 'notes', e.target.value)}
                        className="w-full text-xs font-medium text-slate-600 bg-white px-2.5 py-1.5 rounded border border-slate-200 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-amber-100 flex items-center justify-between">
                  <span className="text-[10px] text-slate-400 italic">
                    {limit.updatedAt ? `Aggiornato: ${safeFormatDate(limit.updatedAt, 'dd/MM/yyyy HH:mm')}` : 'Valore predefinito'}
                  </span>

                  <button
                    onClick={() => handleSaveDerogaLimit(limit)}
                    disabled={isSaving}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all shadow-xs cursor-pointer",
                      isSaved 
                        ? "bg-emerald-600 text-white" 
                        : "bg-amber-600 hover:bg-amber-700 text-white active:scale-95 disabled:opacity-50"
                    )}
                  >
                    {isSaving ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : isSaved ? (
                      <Check size={13} />
                    ) : (
                      <Save size={13} />
                    )}
                    <span>{isSaving ? 'Salvataggio...' : isSaved ? 'Salvato!' : 'Salva Quota'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Another Deroga Species Sub-panel */}
        <div className="p-5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex items-center gap-2 mb-2">
            <Plus size={16} className="text-amber-600 font-bold" />
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Aggiungi o Seleziona Altra Specie in Deroga per le Prossime Stagioni
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 mb-4">
            Se per le future stagioni venatorie l'ATC o la Regione autorizza la caccia in deroga per un'altra specie, selezionala dall'elenco o inseriscila per impostarne subito il tetto massimo.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="sm:col-span-2 md:col-span-1">
              <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Specie
              </label>
              <select
                value={newDerogaSpecies}
                onChange={(e) => setNewDerogaSpecies(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-amber-500"
              >
                <option value="">-- Seleziona specie --</option>
                {candidateSpecies.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
                <option value="custom">+ Altra Specie (Personalizzata)...</option>
              </select>
            </div>

            {newDerogaSpecies === 'custom' && (
              <div className="sm:col-span-2 md:col-span-1">
                <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                  Nome Nuova Specie
                </label>
                <input
                  type="text"
                  placeholder="es. Storno, Tortora..."
                  value={customDerogaSpecies}
                  onChange={(e) => setCustomDerogaSpecies(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-amber-500"
                />
              </div>
            )}

            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Massimo Stagionale
              </label>
              <input
                type="number"
                min="0"
                value={newDerogaSeasonalLimit}
                onChange={(e) => setNewDerogaSeasonalLimit(parseInt(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Limite Giornaliero
              </label>
              <input
                type="number"
                min="0"
                value={newDerogaDailyLimit}
                onChange={(e) => setNewDerogaDailyLimit(parseInt(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Riferimento Note
              </label>
              <input
                type="text"
                placeholder="es. Deroga ATC"
                value={newDerogaNotes}
                onChange={(e) => setNewDerogaNotes(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 pt-2">
            {addDerogaSuccess ? (
              <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                <CheckCircle2 size={15} /> Specie in deroga attivata con successo!
              </span>
            ) : <span />}

            <button
              onClick={handleAddDerogaSpecies}
              disabled={isAddingDeroga || !newDerogaSpecies || (newDerogaSpecies === 'custom' && !customDerogaSpecies.trim())}
              className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black uppercase tracking-wider rounded-lg shadow-sm transition-all disabled:opacity-40 active:scale-95 ml-auto cursor-pointer"
            >
              {isAddingDeroga ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Plus size={14} />
              )}
              <span>Attiva Deroga per Specie</span>
            </button>
          </div>
        </div>
      </section>

      {/* Hunting Times Management Section */}
      <section className="card-polish !border-t-accent-gold">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
          <div className="flex items-center gap-2">
            <Clock size={18} className="text-accent-gold" />
            <h2 className="text-lg font-bold text-slate-gray uppercase tracking-widest">Orari e Periodi di Caccia • {selectedSeason}</h2>
          </div>
          <div className="flex gap-2 items-center relative flex-wrap">
            {huntingTimes.length > 0 && (
              <div className="flex items-center gap-2">
                {showCleanTimesConfirm ? (
                  <div className="flex items-center gap-2 bg-rose-50 p-1 rounded-lg border border-rose-200">
                    <span className="text-[9px] font-bold text-rose-600 px-2 uppercase">Sicuro ({selectedSeason})?</span>
                    <button 
                      onClick={async () => {
                        setCleaningTimesDb(true);
                        setCleanTimesDbError(null);
                        setShowCleanTimesConfirm(false);
                        try {
                          await Promise.all(huntingTimes.map(t => deleteHuntingTime(t.id)));
                          setCleanTimesSuccess(true);
                          setTimeout(() => setCleanTimesSuccess(false), 3000);
                        } catch (err: any) {
                          console.error("Error cleaning DB:", err);
                          setCleanTimesDbError(err.message || 'Errore');
                        } finally {
                          setCleaningTimesDb(false);
                        }
                      }}
                      className="bg-rose-600 text-white px-2 py-1 rounded text-[9px] font-black uppercase hover:bg-rose-700 cursor-pointer"
                    >
                      Sì, cancella
                    </button>
                    <button 
                      onClick={() => setShowCleanTimesConfirm(false)}
                      className="text-slate-400 hover:text-slate-600 px-2 py-1 text-[9px] font-black uppercase cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button 
                    onClick={() => setShowCleanTimesConfirm(true)}
                    disabled={cleaningTimesDb}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold text-[10px] uppercase transition-all shadow-sm border cursor-pointer",
                      cleaningTimesDb 
                        ? "bg-slate-100 text-slate-400 border-slate-200" 
                        : cleanTimesSuccess 
                          ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                          : "bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100"
                    )}
                  >
                    {cleaningTimesDb ? (
                      <div className="w-3 h-3 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" />
                    ) : cleanTimesSuccess ? (
                      <UserCheck size={12} />
                    ) : (
                      <Trash2 size={12} />
                    )}
                    {cleaningTimesDb ? 'Pulizia...' : cleanTimesSuccess ? 'Vuoto!' : `Svuota ${selectedSeason}`}
                  </button>
                )}
              </div>
            )}

            <button
              onClick={handleExtractTimes}
              disabled={extractingTimes}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-xs transition-all shadow-sm cursor-pointer",
                extractingTimes 
                  ? "bg-slate-200 text-slate-400 cursor-not-allowed" 
                  : "bg-accent-gold text-white hover:bg-accent-gold/90"
              )}
            >
              {extractingTimes ? (
                <>
                  <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Analisi PDF in corso...
                </>
              ) : (
                <>
                  <Eye size={16} />
                  Estrai Orari da PDF
                </>
              )}
            </button>
          </div>
        </div>

        {cleanTimesDbError && (
          <div className="p-3 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold uppercase mb-4">
            Errore pulizia: {cleanTimesDbError}
          </div>
        )}

        {extractTimesError && (
          <div className="p-3 bg-rose-50 text-rose-600 rounded-lg text-[10px] font-bold uppercase mb-4">
            Errore durante l'estrazione degli orari. Assicurati di aver caricato il PDF e che la chiave Gemini sia configurata.
          </div>
        )}

        {extractedTimesProspect && (
          <div className="mb-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                <span className="text-[10px] font-black uppercase text-slate-400">Anteprima Orari Estratti dal PDF</span>
                <div className="flex gap-4">
                  <button onClick={() => setExtractedTimesProspect(null)} className="text-[10px] font-black uppercase text-slate-400 hover:underline cursor-pointer">Annulla</button>
                  <button 
                    onClick={handleSaveExtractedTimes} 
                    className="text-[10px] font-black uppercase text-emerald-600 hover:underline cursor-pointer"
                    disabled={saveTimesStatus === 'saving'}
                  >
                    {saveTimesStatus === 'saving' ? 'Salvataggio...' : 'Conferma e Salva Tutto'}
                  </button>
                </div>
              </div>
              <div className="max-h-[300px] overflow-y-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr>
                      <th className="p-3 text-[9px] font-black uppercase text-slate-400">Data Inizio (YYYY-MM-DD)</th>
                      <th className="p-3 text-[9px] font-black uppercase text-slate-400">Data Fine (YYYY-MM-DD)</th>
                      <th className="p-3 text-[9px] font-black uppercase text-slate-400">Ora Inizio (HH:MM)</th>
                      <th className="p-3 text-[9px] font-black uppercase text-slate-400">Ora Fine (HH:MM)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {extractedTimesProspect.map((p, i) => (
                      <tr key={i}>
                        <td className="p-2">
                          <input 
                            type="text" 
                            value={p.startDate || ''} 
                            onChange={(e) => { 
                              const n = [...extractedTimesProspect!]; 
                              n[i].startDate = e.target.value; 
                              setExtractedTimesProspect(n); 
                            }} 
                            className="w-full text-xs font-mono text-slate-700 bg-transparent outline-none border-b border-transparent focus:border-lake-green" 
                          />
                        </td>
                        <td className="p-2">
                          <input 
                            type="text" 
                            value={p.endDate || ''} 
                            onChange={(e) => { 
                              const n = [...extractedTimesProspect!]; 
                              n[i].endDate = e.target.value; 
                              setExtractedTimesProspect(n); 
                            }} 
                            className="w-full text-xs font-mono text-slate-700 bg-transparent outline-none border-b border-transparent focus:border-lake-green" 
                          />
                        </td>
                        <td className="p-2">
                          <input 
                            type="text" 
                            value={p.startTime || ''} 
                            onChange={(e) => { 
                              const n = [...extractedTimesProspect!]; 
                              n[i].startTime = e.target.value; 
                              setExtractedTimesProspect(n); 
                            }} 
                            className="w-full text-xs font-mono text-slate-700 bg-transparent outline-none border-b border-transparent focus:border-lake-green" 
                          />
                        </td>
                        <td className="p-2">
                          <input 
                            type="text" 
                            value={p.endTime || ''} 
                            onChange={(e) => { 
                              const n = [...extractedTimesProspect!]; 
                              n[i].endTime = e.target.value; 
                              setExtractedTimesProspect(n); 
                            }} 
                            className="w-full text-xs font-mono text-slate-700 bg-transparent outline-none border-b border-transparent focus:border-lake-green" 
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Add Form */}
          <div className="p-5 bg-off-white/50 rounded-lg border border-slate-100 h-fit">
            <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] mb-4">
              {editingTimeId ? 'Modifica Periodo' : 'Aggiungi Nuovo Periodo'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div className="space-y-1.5">
                <label className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">Data Inizio</label>
                <input 
                  type="date"
                  value={newTime.startDate}
                  onChange={(e) => setNewTime({...newTime, startDate: e.target.value})}
                  className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">Data Fine</label>
                <input 
                  type="date"
                  value={newTime.endDate}
                  onChange={(e) => setNewTime({...newTime, endDate: e.target.value})}
                  className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">Orario Inizio</label>
                <input 
                  type="time"
                  value={newTime.startTime}
                  onChange={(e) => setNewTime({...newTime, startTime: e.target.value})}
                  className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[0.6rem] font-black text-slate-400 uppercase tracking-widest">Orario Fine</label>
                <input 
                  type="time"
                  value={newTime.endTime}
                  onChange={(e) => setNewTime({...newTime, endTime: e.target.value})}
                  className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button 
                onClick={async () => {
                  if (!newTime.startDate || !newTime.endDate || !newTime.startTime || !newTime.endTime) return;
                  if (editingTimeId) {
                    await updateHuntingTime(editingTimeId, { ...newTime, season: selectedSeason });
                    setEditingTimeId(null);
                  } else {
                    await addHuntingTime({ ...newTime, season: selectedSeason });
                  }
                  setNewTime({ startDate: '', endDate: '', startTime: '06:00', endTime: '19:00' });
                }}
                className="flex-1 bg-lake-green text-white font-black text-[0.6rem] uppercase tracking-widest py-3 rounded shadow hover:bg-opacity-95 transition-all flex items-center justify-center gap-2"
              >
                {editingTimeId ? <Save size={14} /> : <Plus size={14} />} {editingTimeId ? 'Aggiorna' : 'Salva'}
              </button>
              {editingTimeId && (
                <button 
                  onClick={() => {
                    setEditingTimeId(null);
                    setNewTime({ startDate: '', endDate: '', startTime: '06:00', endTime: '19:00' });
                  }}
                  className="bg-slate-200 text-slate-600 px-4 rounded shadow hover:bg-slate-300 transition-all font-black text-[0.6rem] uppercase tracking-widest"
                >
                  Annulla
                </button>
              )}
            </div>
          </div>

          {/* List Table */}
          <div className="overflow-x-auto scrollbar-hide border border-slate-100 rounded-lg">
            <table className="w-full text-left">
              <thead className="bg-white border-b border-slate-100">
                <tr className="text-[0.6rem] font-bold text-slate-400 uppercase tracking-widest">
                  <th className="px-4 py-2">Periodo</th>
                  <th className="px-4 py-2">Orario</th>
                  <th className="px-4 py-2 text-right">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {huntingTimes.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-8 text-center text-[10px] text-slate-300 italic font-medium">Nessun periodo configurato.</td>
                  </tr>
                ) : huntingTimes.map((time) => (
                  <tr key={time.id} className={cn("hover:bg-slate-50 transition-colors", editingTimeId === time.id && "bg-emerald-50/50")}>
                    <td className="px-4 py-1.5 whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-slate-900">
                          {safeFormatDate(time.startDate, 'dd MMM', { locale: it })} - {safeFormatDate(time.endDate, 'dd MMM', { locale: it })}
                        </span>
                        <span className="text-[8px] font-medium text-slate-400 uppercase tracking-tight">{safeFormatDate(time.startDate, 'yyyy')}</span>
                      </div>
                    </td>
                    <td className="px-4 py-1.5 whitespace-nowrap">
                      <span className="text-xs font-black text-lake-green bg-emerald-50 px-2 py-1 rounded">
                        {time.startTime} - {time.endTime}
                      </span>
                    </td>
                    <td className="px-4 py-1.5 text-right flex items-center justify-end gap-2">
                      <button 
                        onClick={() => {
                          setEditingTimeId(time.id);
                          setNewTime({
                            startDate: time.startDate,
                            endDate: time.endDate,
                            startTime: time.startTime,
                            endTime: time.endTime
                          });
                        }}
                        className="p-1 text-slate-400 hover:text-lake-green transition-colors"
                        title="Modifica"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button 
                        onClick={() => deleteHuntingTime(time.id)}
                        className="p-1 text-slate-300 hover:text-rose-600 transition-colors"
                        title="Elimina"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Backup & Offline Data Export Section */}
      <section className="card-polish !border-t-lake-green overflow-hidden shadow-sm">
        <div className="p-4 sm:p-6 border-b border-slate-100 bg-off-white/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-1 rounded bg-lake-green/10 text-lake-green">
                <Database size={16} />
              </span>
              <h2 className="text-sm font-bold text-slate-gray uppercase tracking-widest">Backup & Sicurezza Dati</h2>
            </div>
            <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">
              Salva offline una copia di sicurezza completa in formato JSON di tutte le tabelle del database.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={handleCopyJsonBackup}
              disabled={isExportingBackup}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 font-bold text-[11px] uppercase tracking-wider rounded-lg shadow-sm hover:bg-slate-50 transition-all disabled:opacity-50"
              title="Copia l'intero database JSON negli appunti"
            >
              {copiedBackup ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              <span>{copiedBackup ? 'Copiato!' : 'Copia JSON'}</span>
            </button>

            <button
              onClick={handleExportBackup}
              disabled={isExportingBackup}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-lake-green text-accent-gold font-black text-[11px] uppercase tracking-wider rounded-lg shadow-md hover:bg-lake-green/90 active:scale-95 transition-all disabled:opacity-50"
            >
              {isExportingBackup ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Download size={16} />
              )}
              <span>{isExportingBackup ? 'Generazione...' : 'Scarica Backup .JSON'}</span>
            </button>

            <input 
              type="file" 
              accept=".json" 
              ref={fileInputRef} 
              onChange={handleFileRestore} 
              className="hidden" 
            />

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isRestoringBackup}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-emerald-700 text-white font-black text-[11px] uppercase tracking-wider rounded-lg shadow-md hover:bg-emerald-800 active:scale-95 transition-all disabled:opacity-50"
            >
              {isRestoringBackup ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Upload size={16} />
              )}
              <span>{isRestoringBackup ? 'Ripristino...' : 'Carica Backup .JSON'}</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
            <Info size={20} className="text-lake-green shrink-0 mt-0.5" />
            <div className="text-xs text-slate-600 leading-relaxed">
              <p className="font-bold text-slate-900 mb-1">Cosa include questo backup offline?</p>
              <p>
                Il file <span className="font-mono font-bold text-slate-800 bg-white px-1 py-0.5 rounded border border-slate-200">.json</span> scaricato contiene l'estrazione completa di tutte le collezioni attive: 
                <span className="font-semibold text-slate-800"> Anagrafica soci & quote</span>, 
                <span className="font-semibold text-slate-800"> Calendario & prenotazioni</span>, 
                <span className="font-semibold text-slate-800"> Orari venatori</span>, 
                <span className="font-semibold text-slate-800"> Limiti specie & carniere</span>, 
                <span className="font-semibold text-slate-800"> Cassa & transazioni contabili</span>, 
                <span className="font-semibold text-slate-800"> Piano di bilancio</span>, 
                <span className="font-semibold text-slate-800"> Abbattimenti registrati</span>, 
                <span className="font-semibold text-slate-800"> Galleria fotografica</span>, 
                <span className="font-semibold text-slate-800"> Ricettario</span> e 
                <span className="font-semibold text-slate-800"> Voci del Tesserino venatorio</span>.
              </p>
            </div>
          </div>

          {lastBackupInfo && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-200/60">
                <div className="flex items-center gap-2">
                  <FileJson size={16} className="text-lake-green" />
                  <span className="text-xs font-bold text-slate-800">Ultimo backup elaborato:</span>
                  <span className="text-xs text-slate-500 font-mono">
                    {safeFormatDate(lastBackupInfo.metadata.exportDate, 'dd/MM/yyyy HH:mm:ss')}
                  </span>
                </div>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded-full">
                  {lastBackupInfo.metadata.totalRecords} record esportati
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {Object.entries(lastBackupInfo.metadata.counts).map(([colName, count]) => (
                  <div key={colName} className="bg-white p-2 rounded-lg border border-slate-200/60 shadow-xs">
                    <p className="text-[9px] font-bold text-slate-400 uppercase truncate">
                      {colName.replace(/_/g, ' ')}
                    </p>
                    <p className="text-sm font-extrabold text-slate-800">{count}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Floating Action Button */}
      <button
        onClick={() => setShowAddModal(true)}
        className="fixed bottom-6 right-6 w-14 h-14 bg-accent-gold text-lake-green rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-40 border-4 border-white"
      >
        <Plus size={32} />
      </button>

      {/* Add User Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-lake-green/80 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-lg p-6 sm:p-10 max-w-md w-full shadow-2xl border-t-8 border-accent-gold relative max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setShowAddModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-900 transition-colors"
              >
                <X size={24} />
              </button>
              
              <div className="flex items-center gap-3 mb-6">
                <div className="bg-off-white p-3 rounded border border-slate-100 text-lake-green">
                  <UserPlus size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-serif text-lake-green leading-none mb-1">Nuovo Utente</h3>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Inserimento manuale socio/quotista</p>
                </div>
              </div>

              <form onSubmit={handleAddUser} className="space-y-6">
                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Nome Completo</label>
                  <input 
                    required
                    type="text"
                    value={newUser.displayName}
                    onChange={(e) => setNewUser({...newUser, displayName: e.target.value})}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                    placeholder="Es. Roberto Rossi"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Email</label>
                  <input 
                    required
                    type="email"
                    value={newUser.email}
                    onChange={(e) => setNewUser({...newUser, email: e.target.value})}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                    placeholder="roberto.rossi@email.it"
                  />
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Nome Utente</label>
                      <input 
                        type="text"
                        value={newUser.username}
                        onChange={(e) => setNewUser({...newUser, username: e.target.value})}
                        className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                        placeholder="Nome utente per login"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Password</label>
                      <input 
                        type="text"
                        value={newUser.password}
                        onChange={(e) => setNewUser({...newUser, password: e.target.value})}
                        className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                        placeholder="Password"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Cake size={12} className="text-accent-gold" /> Data di Nascita
                  </label>
                  <input 
                    type="date"
                    value={newUser.birthDate || ''}
                    onChange={(e) => setNewUser({...newUser, birthDate: e.target.value})}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                  />
                  <p className="text-[9px] text-slate-400 italic">Usata per gli auguri e il banner di compleanno.</p>
                </div>

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Ruolo Predefinito</label>
                  <select 
                    value={newUser.role}
                    onChange={(e) => setNewUser({...newUser, role: e.target.value as any})}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green appearance-none"
                  >
                    <option value="quotista">Quotista</option>
                    <option value="socio">Socio</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <Wallet size={12} /> Quota Stagione {selectedSeason} (€)
                  </label>
                  <input 
                    type="number"
                    value={typeof newUser.seasonalQuota === 'number' && !isNaN(newUser.seasonalQuota) ? newUser.seasonalQuota : 0}
                    onChange={(e) => setNewUser({...newUser, seasonalQuota: parseFloat(e.target.value) || 0})}
                    className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                    placeholder="Es. 3500"
                  />
                  <p className="text-[9px] text-slate-400 italic font-medium tracking-tight">Verrà salvata per la stagione {selectedSeason} come riferimento per il calcolo del saldo.</p>
                </div>

                <div className="space-y-2">
                  <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Giornate Venatorie Fisse</label>
                  <div className="grid grid-cols-7 gap-1">
                    {weekDays.map(day => (
                      <button
                        key={day.idx}
                        type="button"
                        onClick={() => setNewUser({ ...newUser, assignedDaysOfWeek: toggleDay(newUser.assignedDaysOfWeek, day.idx) })}
                        className={cn(
                          "py-3 rounded text-[10px] font-black uppercase transition-all border",
                          newUser.assignedDaysOfWeek.includes(day.idx)
                            ? "bg-lake-green text-white border-lake-green shadow-md scale-105"
                            : "bg-off-white text-slate-400 border-slate-100 hover:border-lake-green/30"
                        )}
                        title={day.name}
                      >
                        {day.short}
                      </button>
                    ))}
                  </div>
                  <p className="text-[9px] text-slate-400 italic">Clicca per selezionare uno o più giorni fissi.</p>
                </div>

                <div className="pt-4 flex flex-col gap-3">
                  {userCreatedStatus === 'success' && (
                    <div className="bg-emerald-50 text-emerald-700 border border-emerald-100 rounded p-3 text-[10px] font-bold uppercase flex items-center justify-center gap-2 mb-2">
                      <UserCheck size={14} /> Utente inserito con successo!
                    </div>
                  )}
                  <div className="flex gap-3">
                    <button 
                      type="button"
                      onClick={() => {
                        setShowAddModal(false);
                        setUserCreatedStatus('idle');
                      }}
                      className="flex-1 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-[0.6rem] uppercase tracking-widest rounded transition-all"
                    >
                      Annulla
                    </button>
                    <button 
                      disabled={userCreatedStatus === 'success'}
                      type="submit"
                      className={cn(
                        "flex-1 py-4 font-black text-[0.6rem] uppercase tracking-widest rounded shadow-lg transition-all",
                        userCreatedStatus === 'success' ? "bg-emerald-600 text-white" : "bg-lake-green text-accent-gold hover:bg-opacity-90 active:scale-95"
                      )}
                    >
                      {userCreatedStatus === 'success' ? 'Inserito' : 'Crea Profilo'}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit User Modal */}
      {showEditModal && editingUser && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-lake-green/80 backdrop-blur-md">
          <div className="bg-white rounded-lg p-6 sm:p-10 max-w-md w-full shadow-2xl border-t-8 border-lake-green relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => { setShowEditModal(false); setEditingUser(null); }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-900 transition-colors"
            >
              <X size={24} />
            </button>
            
            <div className="flex items-center gap-3 mb-6">
              <div className="bg-off-white p-3 rounded border border-slate-100 text-lake-green">
                <Shield size={24} />
              </div>
              <div>
                <h3 className="text-xl font-serif text-lake-green leading-none mb-1">Modifica Utente</h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Aggiorna dati di {editingUser.displayName}</p>
              </div>
            </div>

            <form onSubmit={handleEditUser} className="space-y-6">
              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Nome Completo</label>
                <input 
                  required
                  type="text"
                  value={editingUser.displayName}
                  onChange={(e) => setEditingUser({...editingUser, displayName: e.target.value})}
                  className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Email</label>
                <input 
                  required
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({...editingUser, email: e.target.value})}
                  className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                />
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Nome Utente</label>
                    <input 
                      type="text"
                      value={editingUser.username || ''}
                      onChange={(e) => setEditingUser({...editingUser, username: e.target.value})}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Nuova Password (opzionale)</label>
                    <input 
                      type="password"
                      value={editingUser.password || ''}
                      onChange={(e) => setEditingUser({...editingUser, password: e.target.value})}
                      className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                      placeholder="Lascia vuoto per mantenere attuale"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                  <Cake size={12} className="text-accent-gold" /> Data di Nascita
                </label>
                <input 
                  type="date"
                  value={editingUser.birthDate || ''}
                  onChange={(e) => setEditingUser({...editingUser, birthDate: e.target.value})}
                  className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                />
                <p className="text-[9px] text-slate-400 italic">Data di nascita per auguri e banner.</p>
              </div>

              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Ruolo</label>
                <select 
                  value={editingUser.role}
                  onChange={(e) => setEditingUser({...editingUser, role: e.target.value as any})}
                  className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green appearance-none"
                >
                  <option value="quotista">Quotista</option>
                  <option value="socio">Socio</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                  <Wallet size={12} /> Quota Stagione {selectedSeason} (€)
                </label>
                <input 
                  type="number"
                  value={typeof editingUser.seasonalQuota === 'number' && !isNaN(editingUser.seasonalQuota) ? editingUser.seasonalQuota : 0}
                  onChange={(e) => setEditingUser({...editingUser, seasonalQuota: parseFloat(e.target.value) || 0})}
                  className="w-full bg-off-white border border-slate-200 rounded px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-lake-green"
                  placeholder="Es. 3500"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[0.65rem] font-black text-slate-400 uppercase tracking-widest">Giornate Venatorie Fisse</label>
                <div className="grid grid-cols-7 gap-1">
                  {weekDays.map(day => (
                    <button
                      key={day.idx}
                      type="button"
                      onClick={() => setEditingUser({ ...editingUser, assignedDaysOfWeek: toggleDay(editingUser.assignedDaysOfWeek || [], day.idx) })}
                      className={cn(
                        "py-3 rounded text-[10px] font-black uppercase transition-all border",
                        (editingUser.assignedDaysOfWeek || []).includes(day.idx)
                          ? "bg-lake-green text-white border-lake-green shadow-md scale-105"
                          : "bg-off-white text-slate-400 border-slate-100 hover:border-lake-green/30"
                      )}
                      title={day.name}
                    >
                      {day.short}
                    </button>
                  ))}
                </div>
                <p className="text-[9px] text-slate-400 italic">Clicca per selezionare uno o più giorni fissi.</p>
              </div>

              <div className="pt-4 flex gap-3">
                <button 
                  type="button"
                  onClick={() => { setShowEditModal(false); setEditingUser(null); }}
                  className="flex-1 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-[0.6rem] uppercase tracking-widest rounded transition-all"
                >
                  Annulla
                </button>
                <button 
                  type="submit"
                  className="flex-1 py-4 bg-lake-green text-accent-gold font-black text-[0.6rem] uppercase tracking-widest rounded shadow-lg hover:bg-opacity-90 active:scale-95 transition-all"
                >
                  Salva Modifiche
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Restore Backup Options Modal */}
      <AnimatePresence>
        {pendingRestoreFile && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-2xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-t-8 border-lake-green relative"
            >
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-lake-green/10 rounded-full flex items-center justify-center mb-4 text-lake-green">
                  <Upload size={32} />
                </div>
                <h3 className="text-xl font-serif text-slate-900 mb-2">Modalità di Ripristino</h3>
                <p className="text-sm text-slate-600 mb-6">
                  File selezionato: <span className="font-bold text-slate-900">{pendingRestoreFile.name}</span>
                  <br />
                  Come desideri procedere con i dati contenuti nel file di backup?
                </p>

                <div className="flex flex-col w-full gap-3">
                  <button
                    onClick={() => executeRestore(true)}
                    className="w-full py-3.5 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md shadow-amber-200"
                  >
                    Sostituisci Tutto (Cancella dati attuali)
                  </button>
                  <button
                    onClick={() => executeRestore(false)}
                    className="w-full py-3.5 bg-lake-green hover:bg-lake-green/90 text-accent-gold font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md"
                  >
                    Unisci / Aggiungi (Conserva dati attuali)
                  </button>
                  <button
                    onClick={() => {
                      setPendingRestoreFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-wider rounded-xl transition-all"
                  >
                    Annulla
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete User Confirmation Modal */}
      <AnimatePresence>
        {showDeleteConfirm && userToDelete && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-rose-950/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-xl p-6 sm:p-8 max-w-sm w-full shadow-2xl border-t-8 border-rose-500 relative"
            >
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mb-4 text-rose-500">
                  <Trash2 size={32} />
                </div>
                <h3 className="text-xl font-serif text-slate-900 mb-2">Conferma Eliminazione</h3>
                <p className="text-sm text-slate-500 mb-6">
                  Sei sicuro di voler eliminare <span className="font-bold text-slate-900">{userToDelete.displayName}</span> ({userToDelete.email})? 
                  <br />
                  <span className="text-rose-600 font-bold mt-2 block">Questa azione è irreversibile.</span>
                </p>

                <div className="flex w-full gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setUserToDelete(null);
                    }}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-[0.6rem] uppercase tracking-widest rounded transition-all"
                  >
                    Annulla
                  </button>
                  <button
                    onClick={handleDeleteUser}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black text-[0.6rem] uppercase tracking-widest rounded transition-all shadow-lg shadow-rose-200"
                  >
                    Elimina Utente
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
