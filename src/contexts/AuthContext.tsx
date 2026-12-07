import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  User
} from 'firebase/auth';
import { auth, db } from '../firebase';
import { getLocalCollection, saveLocalCollection, subscribeMockCollection, sanitizeClientUser, updateUserProfile } from '../services';
import { UserProfile } from '../types';
import { doc, onSnapshot } from 'firebase/firestore';
import { safeLocalStorage } from '../lib/safeLocalStorage';
import { setAuthToken, clearAuthToken } from '../lib/authSession';

const DEFAULT_FONT_SCALE = 100;
const MIN_FONT_SCALE = 85;
const MAX_FONT_SCALE = 150;

const clampFontScale = (val: number): number => {
  if (!Number.isFinite(val)) return DEFAULT_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, Math.round(val)));
};

const readStoredFontScale = (uid?: string | null): number | null => {
  if (uid) {
    const perUser = safeLocalStorage.getItem(`lake_font_scale_${uid}`);
    if (perUser !== null) {
      const parsed = Number(perUser);
      if (Number.isFinite(parsed) && parsed >= MIN_FONT_SCALE && parsed <= MAX_FONT_SCALE) {
        return clampFontScale(parsed);
      }
    }
  }
  const globalScale = safeLocalStorage.getItem('lake_font_scale');
  if (globalScale !== null) {
    const parsed = Number(globalScale);
    if (Number.isFinite(parsed) && parsed >= MIN_FONT_SCALE && parsed <= MAX_FONT_SCALE) {
      return clampFontScale(parsed);
    }
  }
  return null;
};

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  adminNeedsSetup: boolean;
  fontScale: number;
  setFontScale: (scale: number) => void;
  signIn: () => Promise<void>;
  signInWithCredentials: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  claimAdminPassword: (password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [adminNeedsSetup, setAdminNeedsSetup] = useState<boolean>(false);
  const [fontScale, setFontScaleState] = useState<number>(() => readStoredFontScale() ?? DEFAULT_FONT_SCALE);
  const pendingScaleSyncRef = useRef<number | null>(null);

  // Purge any legacy insecure client-side session/password caches
  useEffect(() => {
    safeLocalStorage.removeItem('lake_password');
    safeLocalStorage.removeItem('lake_app_user');
    safeLocalStorage.removeItem('lake_app_profile');
  }, []);

  // Apply font scale directly as percentage on <html> so 100% is true 100%
  useEffect(() => {
    try {
      document.documentElement.style.fontSize = `${fontScale}%`;
      safeLocalStorage.setItem('lake_font_scale', fontScale.toString());
      const activeUid = profile?.uid || user?.uid;
      if (activeUid) {
        safeLocalStorage.setItem(`lake_font_scale_${activeUid}`, fontScale.toString());
      }
    } catch {}
  }, [fontScale, profile?.uid, user?.uid]);

  // Synchronize font scale with logged-in user's saved profile preference
  useEffect(() => {
    const activeUid = profile?.uid;
    if (!activeUid) return;

    const isMigrated = safeLocalStorage.getItem('lake_font_v2') === '1';
    const lastScaleUid = safeLocalStorage.getItem('lake_font_scale_uid');
    const localScale = readStoredFontScale(activeUid);
    const serverScale =
      typeof profile.fontSize === 'number' &&
      profile.fontSize >= MIN_FONT_SCALE &&
      profile.fontSize <= MAX_FONT_SCALE
        ? clampFontScale(profile.fontSize)
        : null;

    if (!isMigrated) {
      safeLocalStorage.setItem('lake_font_v2', '1');
      safeLocalStorage.setItem('lake_font_scale_uid', activeUid);
      safeLocalStorage.removeItem('lake_font_size');
      safeLocalStorage.removeItem(`lake_font_size_${activeUid}`);

      // Preserve user's explicit lake_font_scale from the app UI if present, otherwise use server (if not legacy 120) or 100%
      if (localScale !== null) {
        setFontScaleState(localScale);
        if (serverScale !== localScale) {
          pendingScaleSyncRef.current = localScale;
          updateUserProfile(activeUid, { fontSize: localScale }).catch(() => {});
        }
        return;
      }

      if (serverScale !== null) {
        setFontScaleState(serverScale);
      } else {
        setFontScaleState(DEFAULT_FONT_SCALE);
      }
      return;
    }

    // If user switched account on this device, load that user's saved zoom
    if (lastScaleUid !== activeUid) {
      safeLocalStorage.setItem('lake_font_scale_uid', activeUid);
      const userSpecificLocal = safeLocalStorage.getItem(`lake_font_scale_${activeUid}`);
      const parsedUserLocal = userSpecificLocal !== null ? clampFontScale(Number(userSpecificLocal)) : null;
      const target = serverScale ?? parsedUserLocal ?? DEFAULT_FONT_SCALE;
      setFontScaleState(target);
      return;
    }

    // If a local change is currently syncing to Firestore, ignore stale snapshot echoes
    if (pendingScaleSyncRef.current !== null) {
      if (serverScale === pendingScaleSyncRef.current) {
        pendingScaleSyncRef.current = null;
      }
      return;
    }

    if (serverScale !== null && serverScale !== fontScale) {
      setFontScaleState(serverScale);
    }
  }, [profile?.uid, profile?.fontSize]);

  const setFontScale = useCallback((nextScale: number) => {
    const clamped = clampFontScale(nextScale);
    pendingScaleSyncRef.current = clamped;
    setFontScaleState(clamped);
    safeLocalStorage.setItem('lake_font_v2', '1');
    safeLocalStorage.setItem('lake_font_scale', clamped.toString());

    const activeUid = profile?.uid || user?.uid;
    if (activeUid) {
      safeLocalStorage.setItem('lake_font_scale_uid', activeUid);
      safeLocalStorage.setItem(`lake_font_scale_${activeUid}`, clamped.toString());
      setProfile(prev => (prev ? { ...prev, fontSize: clamped } : prev));
      updateUserProfile(activeUid, { fontSize: clamped }).catch(() => {});
    }
  }, [profile?.uid, user?.uid]);

  // Synchronize profile in real-time when user is logged in
  useEffect(() => {
    if (!user?.uid) return;

    if (!db) {
      const unsub = subscribeMockCollection('users', (list) => {
        const found = list.find((u: any) =>
          u.uid === user.uid || (user.email && (u.email === user.email || u.username === user.email))
        );
        if (found) {
          setProfile(found);
        }
      });
      return () => unsub();
    } else {
      const userDocRef = doc(db, 'users', user.uid);
      const unsub = onSnapshot(userDocRef, (snap) => {
        if (snap.exists()) {
          const freshData = sanitizeClientUser({ ...snap.data(), uid: snap.id });
          setProfile(freshData);
        }
      }, (err) => {
        console.warn("Firestore profile subscription error:", err);
      });
      return () => unsub();
    }
  }, [user?.uid, user?.email]);

  // Boot session via server HttpOnly cookie (/api/auth/me) & Firebase Google Auth listener
  useEffect(() => {
    let mounted = true;

    const bootstrapSession = async () => {
      try {
        // 1. Check auth configuration / first-run admin setup state
        try {
          const statusRes = await fetch('/api/auth/status', { credentials: 'same-origin' });
          if (statusRes.ok) {
            const statusData = await statusRes.json();
            if (mounted) {
              if (!db) {
                const localUsers = getLocalCollection('users');
                const adminDoc = localUsers.find((u: any) =>
                  String(u.email || '').toLowerCase() === 'snecaj@gmail.com' || u.role === 'admin'
                );
                const hasLocalPass = Boolean(adminDoc && (adminDoc.passwordHash || adminDoc.password));
                setAdminNeedsSetup(!hasLocalPass);
              } else {
                setAdminNeedsSetup(Boolean(statusData.adminNeedsSetup));
              }
            }
          }
        } catch {}

        // 2. Restore active session seamlessly via HttpOnly cookie (unless explicitly logged out)
        const explicitLogout = safeLocalStorage.getItem('lake_explicit_logout') === 'true';
        if (!explicitLogout) {
          try {
            const meRes = await fetch('/api/auth/me', { credentials: 'same-origin' });
            if (meRes.ok) {
              const meData = await meRes.json();
              if (mounted && meData?.token && meData?.user) {
                setAuthToken(meData.token);
                if (!db) {
                  const localUsers = getLocalCollection('users');
                  const matchedLocal = localUsers.find((u: any) => u.uid === meData.user.uid) || meData.user;
                  const sanitized = sanitizeClientUser(matchedLocal);
                  setUser({ uid: sanitized.uid, email: sanitized.email, displayName: sanitized.displayName } as User);
                  setProfile(sanitized);
                } else {
                  setUser({
                    uid: meData.user.uid,
                    email: meData.user.email,
                    displayName: meData.user.displayName
                  } as User);
                  setProfile(meData.user as UserProfile);
                }
                setLoading(false);
                return;
              }
            }
          } catch {}
        }
      } finally {
        if (mounted && !auth) {
          setLoading(false);
        }
      }
    };

    bootstrapSession();

    const unsubscribe = auth
      ? onAuthStateChanged(auth, async (firebaseUser) => {
          if (!mounted) return;
          if (firebaseUser) {
            try {
              const idToken = await firebaseUser.getIdToken();
              const res = await fetch('/api/auth/firebase', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ idToken })
              });
              const data = await res.json();
              if (!mounted) return;

              if (res.ok && data?.token && data?.user) {
                setAuthToken(data.token);
                setUser(firebaseUser);
                setProfile(data.user);
              } else {
                clearAuthToken();
                setUser(firebaseUser);
                setProfile(data?.user || {
                  uid: firebaseUser.uid,
                  email: firebaseUser.email || '',
                  displayName: firebaseUser.displayName || 'Utente',
                  role: 'quotista',
                  isActive: false,
                  assignedDaysOfWeek: []
                });
              }
            } catch (err) {
              console.error("Firebase session verification error:", err);
            } finally {
              if (mounted) setLoading(false);
            }
          } else {
            if (mounted) {
              setLoading(false);
            }
          }
        })
      : () => {};

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const signIn = async () => {
    if (!auth) {
      throw new Error("Autenticazione Firebase non disponibile.");
    }
    safeLocalStorage.removeItem('lake_explicit_logout');
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const signInWithCredentials = async (usernameInput: string, passwordInput: string, rememberMe = true) => {
    setLoading(true);
    safeLocalStorage.removeItem('lake_explicit_logout');
    try {
      const cleanUser = (usernameInput || '').trim().toLowerCase();
      const rawPass = passwordInput || '';

      if (!cleanUser || !rawPass.trim()) {
        throw new Error('Inserisci nome utente e password.');
      }

      if (!db) {
        const localUsers = getLocalCollection('users');
        const found = localUsers.find((u: any) =>
          (u.username && u.username.trim().toLowerCase() === cleanUser) ||
          (u.email && u.email.trim().toLowerCase() === cleanUser) ||
          (u.displayName && u.displayName.trim().toLowerCase() === cleanUser)
        );
        if (!found) {
          throw new Error('Credenziali non valide: utente non trovato.');
        }

        const res = await fetch('/api/auth/local-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            uid: found.uid,
            email: found.email,
            role: found.role,
            isActive: found.isActive,
            password: rawPass,
            storedPasswordHash: found.passwordHash,
            storedLegacyPassword: found.password,
            rememberMe
          })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Credenziali non valide.');
        }

        if (data.upgradedHash) {
          found.passwordHash = data.upgradedHash;
          found.password = '';
          saveLocalCollection('users', localUsers);
        }

        const sanitized = sanitizeClientUser(found);
        setAuthToken(data.token);
        setUser({ uid: sanitized.uid, email: sanitized.email, displayName: sanitized.displayName } as User);
        setProfile(sanitized);
        return;
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: usernameInput, password: rawPass, rememberMe })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Errore durante l\'accesso.');
      }

      setAuthToken(data.token);
      setUser({
        uid: data.user.uid,
        email: data.user.email,
        displayName: data.user.displayName
      } as User);
      setProfile(data.user);
      setAdminNeedsSetup(false);
    } finally {
      setLoading(false);
    }
  };

  const claimAdminPassword = async (passwordInput: string) => {
    setLoading(true);
    safeLocalStorage.removeItem('lake_explicit_logout');
    try {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: 'snecaj@gmail.com', password: passwordInput })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Impossibile configurare la password amministratore.');
      }

      setAuthToken(data.token);
      if (!db && data.passwordHash) {
        const localUsers = getLocalCollection('users');
        const idx = localUsers.findIndex((u: any) =>
          String(u.email || '').toLowerCase() === 'snecaj@gmail.com' || u.role === 'admin'
        );
        const adminProfile = {
          uid: idx !== -1 ? localUsers[idx].uid : 'admin-id',
          email: 'snecaj@gmail.com',
          username: 'snecaj@gmail.com',
          displayName: idx !== -1 ? localUsers[idx].displayName : 'Stefano',
          role: 'admin' as const,
          isActive: true,
          assignedDaysOfWeek: idx !== -1 ? (localUsers[idx].assignedDaysOfWeek || [0, 3]) : [0, 3],
          seasonalQuota: idx !== -1 ? (localUsers[idx].seasonalQuota ?? 500) : 500,
          passwordHash: data.passwordHash,
          password: ''
        };
        if (idx !== -1) localUsers[idx] = adminProfile;
        else localUsers.push(adminProfile);
        saveLocalCollection('users', localUsers);

        const sanitized = sanitizeClientUser(adminProfile);
        setUser({ uid: sanitized.uid, email: sanitized.email, displayName: sanitized.displayName } as User);
        setProfile(sanitized);
      } else if (data.user) {
        setUser({
          uid: data.user.uid,
          email: data.user.email,
          displayName: data.user.displayName
        } as User);
        setProfile(data.user);
      }
      setAdminNeedsSetup(false);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    if (auth) {
      try {
        await signOut(auth);
      } catch {}
    }
    clearAuthToken();
    safeLocalStorage.removeItem('lake_password');
    safeLocalStorage.removeItem('lake_app_user');
    safeLocalStorage.removeItem('lake_app_profile');
    safeLocalStorage.setItem('lake_explicit_logout', 'true');
    setUser(null);
    setProfile(null);
  };

  const finalProfile =
    profile && (profile.email === 'snecaj@gmail.com' || profile.uid === 'admin-id')
      ? { ...profile, displayName: profile.displayName || 'Stefano' }
      : profile;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile: finalProfile,
        loading,
        adminNeedsSetup,
        fontScale,
        setFontScale,
        signIn,
        signInWithCredentials,
        claimAdminPassword,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
