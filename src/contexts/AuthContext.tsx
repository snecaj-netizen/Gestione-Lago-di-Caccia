import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  User
} from 'firebase/auth';
import { auth, db } from '../firebase';
import { getLocalCollection, saveLocalCollection, subscribeMockCollection, sanitizeClientUser } from '../services';
import { UserProfile } from '../types';
import { doc, onSnapshot } from 'firebase/firestore';
import { safeLocalStorage } from '../lib/safeLocalStorage';
import { setAuthToken, clearAuthToken } from '../lib/authSession';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  adminNeedsSetup: boolean;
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

  // Purge any legacy insecure client-side session/password caches
  useEffect(() => {
    safeLocalStorage.removeItem('lake_password');
    safeLocalStorage.removeItem('lake_app_user');
    safeLocalStorage.removeItem('lake_app_profile');
  }, []);

  // Apply default 120% font size or user custom size immediately
  useEffect(() => {
    try {
      const activeUid = user?.uid;
      let targetSize = 120;
      if (activeUid) {
        const userSize = safeLocalStorage.getItem(`lake_font_size_${activeUid}`);
        if (userSize) {
          const parsed = parseInt(userSize, 10);
          if (!isNaN(parsed) && parsed >= 80 && parsed <= 160) targetSize = parsed;
        }
      }
      if (targetSize === 120) {
        const globalSize = safeLocalStorage.getItem('lake_font_size');
        if (globalSize) {
          const parsed = parseInt(globalSize, 10);
          if (!isNaN(parsed) && parsed >= 80 && parsed <= 160) targetSize = parsed;
        }
      }
      document.documentElement.style.fontSize = `${(targetSize / 100) * 16}px`;
    } catch {}
  }, [user?.uid]);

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
