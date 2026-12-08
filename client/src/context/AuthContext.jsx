import { apiUrl } from '../utils/apiBase';
import {
  createContext, useContext, useState, useEffect, useCallback,
} from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, updateProfile,
} from 'firebase/auth';
import {
  doc, setDoc, getDoc, serverTimestamp,
} from 'firebase/firestore';
import { auth, db, firebaseReady } from '../firebase/config';

export const ROLES = { PATIENT: 'patient', CAREGIVER: 'caregiver', ADMIN: 'admin' };

const AuthContext = createContext(null);

// Local fallback account used when Firebase env vars are not configured (demo mode)
const DEMO_ACCOUNTS = {
  patient: { email: 'patient@demo.carelingo', name: 'Aunty Mei', role: 'patient' },
  caregiver: { email: 'family@demo.carelingo', name: 'Sarah (Daughter)', role: 'caregiver' },
  admin: { email: 'admin@demo.carelingo', name: 'Clinic Administrator', role: 'admin' },
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);        // { uid, email, role, name }
  const [profile, setProfile] = useState(null);  // Firestore profile document
  const [loading, setLoading] = useState(true);
  const [demoMode] = useState(!firebaseReady);

  // Restore session (Firebase) or demo session (localStorage)
  useEffect(() => {
    if (demoMode) {
      const saved = localStorage.getItem('carelingo_demo_session');
      if (saved) setUser(JSON.parse(saved));
      setLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) { setUser(null); setProfile(null); setLoading(false); return; }
      // Fetch the profile doc to learn the role (never trust the client).
      // Fail-closed: if the profile cannot be read (e.g. rules locked/revoked),
      // refuse the session rather than assuming a role.
      try {
        let snap = await getDoc(doc(db, 'users', fbUser.uid));
        // Fresh registrations write the profile a moment AFTER auth creation; retry reads
        // briefly before attempting recovery so we don't race register()'s own writes.
        for (let i = 0; i < 3 && !snap.exists(); i++) {
          await new Promise((r) => setTimeout(r, 900));
          snap = await getDoc(doc(db, 'users', fbUser.uid));
        }
        if (!snap.exists()) {
          // Auth account exists but profile is missing — recover automatically by
          // creating a minimal patient profile (name falls back to displayName/email).
          // Role stays 'patient' (least privilege); admins are provisioned server-side.
          await setDoc(doc(db, 'users', fbUser.uid), {
            name: fbUser.displayName || fbUser.email,
            email: fbUser.email,
            role: 'patient',
            createdAt: serverTimestamp(),
          }, { merge: true });
          // The write may race a concurrent recovery from login(); retry the read once
          await new Promise((r) => setTimeout(r, 1200));
          snap = await getDoc(doc(db, 'users', fbUser.uid));
        }
        if (!snap.exists()) throw new Error('profile-missing');
        const snap2 = snap;
        const data = snap2.data();
        // Also ensure the role-matching collection doc exists (patients/caregivers)
        if (data.role === 'patient') {
          const pref = await getDoc(doc(db, 'patients', fbUser.uid));
          if (!pref.exists()) {
            await setDoc(doc(db, 'patients', fbUser.uid), {
              userId: fbUser.uid,
              name: data.name || fbUser.displayName || fbUser.email,
              preferredLanguage: 'en',
              createdAt: serverTimestamp(),
            }, { merge: true });
          }
        } else if (data.role === 'caregiver') {
          const pref = await getDoc(doc(db, 'caregivers', fbUser.uid));
          if (!pref.exists()) {
            await setDoc(doc(db, 'caregivers', fbUser.uid), {
              userId: fbUser.uid,
              name: data.name || fbUser.displayName || fbUser.email,
              createdAt: serverTimestamp(),
            }, { merge: true });
          }
        }
        setUser({
          uid: fbUser.uid,
          email: fbUser.email,
          role: data.role || 'patient',
          name: data.name || fbUser.displayName || fbUser.email,
        });
        setProfile({ id: snap2.id, ...data });
      } catch (e) {
        // Another recovery path may be mid-flight (login() creates the profile too).
        // Retry once after a delay before giving up.
        await new Promise((r) => setTimeout(r, 1800));
        try {
          const retry = await getDoc(doc(db, 'users', fbUser.uid));
          if (retry.exists()) {
            const data = retry.data();
            setUser({
              uid: fbUser.uid,
              email: fbUser.email,
              role: data.role || 'patient',
              name: data.name || fbUser.displayName || fbUser.email,
            });
            setProfile({ id: retry.id, ...data });
            setLoading(false);
            return;
          }
        } catch { /* fall through to sign-out */ }
        console.error('[CareLingo] profile fetch failed — signing out:', e.message);
        await signOut(auth);
        setUser(null);
      }
      setLoading(false);
    });
    return unsub;
  }, [demoMode]);

  const fetchProfile = useCallback(async (uid) => {
    if (demoMode) return null;
    const snap = await getDoc(doc(db, 'users', uid));
    setProfile(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    return snap.exists() ? snap.data() : null;
  }, [demoMode]);

  // ----- Registration -----
  const register = useCallback(async ({ name, email, password, role }) => {
    if (demoMode) {
      const acct = { uid: `demo-${role}`, email, role, name };
      localStorage.setItem('carelingo_demo_session', JSON.stringify(acct));
      setUser(acct);
      return acct;
    }
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (name) await updateProfile(cred.user, { displayName: name });
    // users/{uid}: the ONLY place a role is ever written, at signup, from a fixed allow-list.
    // 'admin' is rejected here — admins are provisioned via server/scripts/createAdmin.js only.
    if (role === ROLES.ADMIN) throw new Error('Administrator accounts cannot self-register.');
    await setDoc(doc(db, 'users', cred.user.uid), {
      name, email, role, createdAt: serverTimestamp(),
    });
    if (role === ROLES.PATIENT) {
      await setDoc(doc(db, 'patients', cred.user.uid), {
        userId: cred.user.uid, name, preferredLanguage: 'en', createdAt: serverTimestamp(),
      });
    }
    if (role === ROLES.CAREGIVER) {
      await setDoc(doc(db, 'caregivers', cred.user.uid), {
        userId: cred.user.uid, name, createdAt: serverTimestamp(),
      });
    }
    setUser({ uid: cred.user.uid, email, role, name });
    return { uid: cred.user.uid, email, role, name };
  }, [demoMode]);

  // ----- Login -----
  const login = useCallback(async ({ email, password, expectedRole }) => {
    if (demoMode) {
      const acct = Object.values(DEMO_ACCOUNTS).find((a) => a.role === expectedRole);
      if (!acct) throw new Error('Unknown portal.');
      localStorage.setItem('carelingo_demo_session', JSON.stringify(acct));
      setUser(acct);
      return acct;
    }
    const cred = await signInWithEmailAndPassword(auth, email, password);
    let snap = await getDoc(doc(db, 'users', cred.user.uid));
    if (!snap.exists()) {
      // Recovery: auth account exists but Firestore profile is missing (e.g. created
      // during a rules outage). Create a minimal patient profile, then continue.
      try {
        // The auth-state listener may have already recovered the doc concurrently.
        // setDoc(merge) on an existing doc is an UPDATE under the security rules and
        // would be denied (role/email are not updatable) — so re-check first.
        snap = await getDoc(doc(db, 'users', cred.user.uid));
        if (!snap.exists()) {
          await setDoc(doc(db, 'users', cred.user.uid), {
            name: cred.user.displayName || cred.user.email,
            email: cred.user.email,
            role: 'patient',
            createdAt: serverTimestamp(),
          }, { merge: true });
          // patients create requires userId == uid (rules); wrap so one denial doesn't block login
          try {
            await setDoc(doc(db, 'patients', cred.user.uid), {
              userId: cred.user.uid,
              name: cred.user.displayName || cred.user.email,
              preferredLanguage: 'en',
              createdAt: serverTimestamp(),
            }, { merge: true });
          } catch { /* patients doc can be recreated later on profile save */ }
          // Cached read may lag the just-confirmed write — retry with backoff
          snap = await getDoc(doc(db, 'users', cred.user.uid));
          for (let i = 0; i < 4 && !snap.exists(); i++) {
            await new Promise((r) => setTimeout(r, 1000 + i * 700));
            snap = await getDoc(doc(db, 'users', cred.user.uid));
          }
        }
      } catch (e) {
        await signOut(auth);
        throw new Error('Your account exists but its profile could not be loaded. Please try again shortly or contact support.');
      }
    }
    const role = snap.data().role;
    if (expectedRole && role !== expectedRole) {
      await signOut(auth);
      throw new Error(
        `This account is registered as "${role}" — please use the correct portal.`
      );
    }
    setUser({ uid: cred.user.uid, email: cred.user.email, role, name: snap.data()?.name || cred.user.email });
    return { uid: cred.user.uid, role, name: snap.data()?.name };
  }, [demoMode]);

  // ----- Admin login: verify role via BACKEND (server checks custom claims), not just Firestore -----
  const adminLogin = useCallback(async ({ email, password }) => {
    if (demoMode) return login({ email, password, expectedRole: 'admin' });
    const cred = await signInWithEmailAndPassword(auth, email, password);
    // Freshly-set custom claims only appear in tokens issued AFTER they were set,
    // so force-refresh once and retry the backend check.
    const verify = async () => {
      const idToken = await cred.user.getIdToken(true);
      return fetch(apiUrl('/api/auth/verify-admin'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      });
    };
    let res = await verify();
    if (res.status === 403) {
      res = await verify(); // one retry with a freshly minted token
    }
    if (!res.ok) {
      await signOut(auth);
      const data = await res.json().catch(() => ({}));
      throw new Error(
        data.error === 'Not authorised as clinic administrator.'
          ? 'Not authorised as clinic administrator. If this account was just provisioned, sign in again in a minute.'
          : data.error || 'Admin verification failed.'
      );
    }
    const snap = await getDoc(doc(db, 'users', cred.user.uid));
    const name = snap.exists() ? snap.data().name : cred.user.email;
    setUser({ uid: cred.user.uid, email: cred.user.email, role: 'admin', name });
    return { uid: cred.user.uid, role: 'admin', name };
  }, [demoMode, login]);

  // ----- Password reset -----
  const resetPassword = useCallback(async (email) => {
    if (demoMode) {
      return 'Demo mode: password reset emails require Firebase configuration.';
    }
    await sendPasswordResetEmail(auth, email);
    return 'Password reset email sent. Please check your inbox.';
  }, [demoMode]);

  // ----- Logout -----
  const logout = useCallback(async () => {
    if (demoMode) {
      localStorage.removeItem('carelingo_demo_session');
      setUser(null);
      return;
    }
    await signOut(auth);
    setUser(null);
    setProfile(null);
  }, [demoMode]);

  // ----- Profile updates (persisted to Firestore / demo state) -----
  const updateMyProfile = useCallback(async (updates) => {
    if (!user) throw new Error('Not logged in.');
    if (demoMode) {
      const acct = { ...user, name: updates.name ?? user.name };
      localStorage.setItem('carelingo_demo_session', JSON.stringify(acct));
      setUser(acct);
      return;
    }
    const allowed = {};
    // Whitelist: never let clients write role/uid/email
    if (updates.name !== undefined) allowed.name = updates.name;
    if (updates.preferredLanguage !== undefined) allowed.preferredLanguage = updates.preferredLanguage;
    if (updates.phone !== undefined) allowed.phone = updates.phone;
    if (updates.age !== undefined) allowed.age = Number(updates.age);
    await setDoc(doc(db, 'users', user.uid), allowed, { merge: true });
    if (user.role === 'patient') {
      // userId included so a missing patients doc can be (re)created safely under rules
      await setDoc(doc(db, 'patients', user.uid), { userId: user.uid, ...allowed }, { merge: true });
    }
    setUser((u) => ({ ...u, name: allowed.name ?? u.name }));
    setProfile((p) => ({ ...(p || {}), ...allowed }));
  }, [user, demoMode]);

  const value = {
    user, profile, loading, demoMode,
    register, login, adminLogin, logout, resetPassword, fetchProfile, updateMyProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
