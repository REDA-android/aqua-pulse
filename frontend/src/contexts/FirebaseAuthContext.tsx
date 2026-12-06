import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  AnalysisResponse,
  CuratedItemDoc,
  CuratedKind,
  SavedAnalysisDoc,
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
  WatchZoneEvaluationResult,
} from '../types';
import {
  auth,
  cacheGeeCredentialFromResult,
  deleteCuratedItemDoc,
  deleteSavedAnalysis,
  deleteWatchedZoneDoc,
  googleProvider,
  saveAnalysisBookmark,
  saveCuratedItemDoc,
  saveWatchedZoneDoc,
  subscribeCuratedItems,
  subscribeSavedAnalyses,
  subscribeWatchedZones,
  syncUserProfile,
  updateWatchedZoneEnabledDoc,
  updateWatchedZoneStatusDoc,
} from '../services/firebase';
import {
  applyEvaluationResultsToZones,
  loadLocalWatchedZones,
  mergeWatchedZones,
  saveLocalWatchedZones,
} from '../utils/watchlistStore';

interface CuratedInput {
  idHint?: string;
  kind: CuratedKind;
  title: string;
  source: string;
  summary?: string;
  referenceUrl?: string;
  identifier?: string;
}

export interface WatchedZoneInput {
  name: string;
  latitude: number;
  longitude: number;
  metric: WatchMetric;
  spectralIndex?: string;
  operator: WatchOperator;
  threshold: number;
  severity: WatchSeverity;
  aoiAreaKm2?: number;
  aoiBbox?: [number, number, number, number];
}

interface FirebaseAuthContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  savedAnalyses: SavedAnalysisDoc[];
  curatedItems: CuratedItemDoc[];
  watchedZones: WatchedZoneDoc[];
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveAnalysis: (analysis: AnalysisResponse, spectralIndex: string, notes?: string) => Promise<void>;
  removeSavedAnalysis: (analysisId: string) => Promise<void>;
  saveCuratedItem: (item: CuratedInput) => Promise<void>;
  removeCuratedItem: (itemId: string) => Promise<void>;
  saveWatchedZone: (input: WatchedZoneInput) => Promise<WatchedZoneDoc>;
  toggleWatchedZone: (zoneId: string, enabled: boolean) => Promise<void>;
  applyWatchedZoneEvaluations: (results: WatchZoneEvaluationResult[]) => Promise<void>;
  removeWatchedZone: (zoneId: string) => Promise<void>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export const FirebaseAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savedAnalyses, setSavedAnalyses] = useState<SavedAnalysisDoc[]>([]);
  const [curatedItems, setCuratedItems] = useState<CuratedItemDoc[]>([]);
  const [cloudWatchedZones, setCloudWatchedZones] = useState<WatchedZoneDoc[]>([]);
  const [localWatchedZones, setLocalWatchedZones] = useState<WatchedZoneDoc[]>(() =>
    loadLocalWatchedZones()
  );

  const watchedZones = useMemo(
    () => mergeWatchedZones(cloudWatchedZones, localWatchedZones),
    [cloudWatchedZones, localWatchedZones]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        syncUserProfile(nextUser).catch(() => {
          // Handled and logged inside syncUserProfile
        });
      } else {
        setSavedAnalyses([]);
        setCuratedItems([]);
        setCloudWatchedZones([]);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setSavedAnalyses([]);
      setCuratedItems([]);
      setCloudWatchedZones([]);
      return;
    }

    const unsubSaved = subscribeSavedAnalyses(
      user.uid,
      (items) => setSavedAnalyses(items),
      () => {
        setAuthError('Impossible de synchroniser les zones enregistrées.');
      }
    );

    const unsubCurated = subscribeCuratedItems(
      user.uid,
      (items) => setCuratedItems(items),
      () => {
        setAuthError('Impossible de synchroniser votre collection scientifique.');
      }
    );

    const unsubWatched = subscribeWatchedZones(
      user.uid,
      (items) => setCloudWatchedZones(items),
      () => {
        // Keep local fallback active even if Firestore permission/offline occurs
      }
    );

    return () => {
      unsubSaved();
      unsubCurated();
      unsubWatched();
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      cacheGeeCredentialFromResult(result);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Connexion Google interrompue.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (err: any) {
      setAuthError(err?.message || 'Déconnexion impossible.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const saveAnalysis = useCallback(
    async (analysis: AnalysisResponse, spectralIndex: string, notes?: string) => {
      if (!user) {
        setAuthError('Connectez-vous avec Google pour sauvegarder une analyse.');
        return;
      }
      setAuthError(null);
      await saveAnalysisBookmark(user.uid, analysis, spectralIndex, notes);
    },
    [user]
  );

  const removeSavedAnalysis = useCallback(async (analysisId: string) => {
    setAuthError(null);
    await deleteSavedAnalysis(analysisId);
  }, []);

  const saveCuratedItem = useCallback(
    async (item: CuratedInput) => {
      if (!user) {
        setAuthError('Connectez-vous avec Google pour enregistrer dans votre dataset.');
        return;
      }
      setAuthError(null);
      await saveCuratedItemDoc(user.uid, item);
    },
    [user]
  );

  const removeCuratedItem = useCallback(async (itemId: string) => {
    setAuthError(null);
    await deleteCuratedItemDoc(itemId);
  }, []);

  const saveWatchedZone = useCallback(
    async (input: WatchedZoneInput): Promise<WatchedZoneDoc> => {
      const now = Date.now();
      if (user) {
        try {
          const docId = await saveWatchedZoneDoc(user.uid, { ...input, enabled: true });
          const created: WatchedZoneDoc = {
            id: docId,
            ownerId: user.uid,
            name: input.name.trim(),
            latitude: input.latitude,
            longitude: input.longitude,
            metric: input.metric,
            spectralIndex: input.spectralIndex,
            operator: input.operator,
            threshold: input.threshold,
            severity: input.severity,
            enabled: true,
            aoiAreaKm2: input.aoiAreaKm2,
            aoiBbox: input.aoiBbox,
            updatedAtMs: now,
            storageSource: 'cloud',
          };
          return created;
        } catch {
          // Graceful fallback to local offline cache if Firestore write fails
        }
      }

      const localDoc: WatchedZoneDoc = {
        id: `local_wz_${now}_${Math.random().toString(36).slice(2, 6)}`,
        ownerId: user?.uid || 'local',
        name: input.name.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        metric: input.metric,
        spectralIndex: input.spectralIndex,
        operator: input.operator,
        threshold: input.threshold,
        severity: input.severity,
        enabled: true,
        aoiAreaKm2: input.aoiAreaKm2,
        aoiBbox: input.aoiBbox,
        updatedAtMs: now,
        storageSource: 'local',
      };
      setLocalWatchedZones((prev) => {
        const next = [localDoc, ...prev].slice(0, 40);
        saveLocalWatchedZones(next);
        return next;
      });
      return localDoc;
    },
    [user]
  );

  const toggleWatchedZone = useCallback(
    async (zoneId: string, enabled: boolean) => {
      const isCloud = cloudWatchedZones.some((z) => z.id === zoneId);
      if (isCloud && user) {
        await updateWatchedZoneEnabledDoc(zoneId, enabled);
        return;
      }
      setLocalWatchedZones((prev) => {
        const next = prev.map((z) =>
          z.id === zoneId ? { ...z, enabled, updatedAtMs: Date.now() } : z
        );
        saveLocalWatchedZones(next);
        return next;
      });
    },
    [cloudWatchedZones, user]
  );

  const applyWatchedZoneEvaluations = useCallback(
    async (results: WatchZoneEvaluationResult[]) => {
      if (results.length === 0) return;

      // Update local cache zones synchronously
      setLocalWatchedZones((prev) => {
        const next = applyEvaluationResultsToZones(prev, results);
        saveLocalWatchedZones(next);
        return next;
      });

      // Persist status updates for cloud-backed zones
      if (user) {
        const cloudIds = new Set(cloudWatchedZones.map((z) => z.id));
        const cloudUpdates = results.filter((r) => cloudIds.has(r.id));
        await Promise.allSettled(
          cloudUpdates.map((r) =>
            updateWatchedZoneStatusDoc(r.id, {
              lastValue: r.measured_value,
              lastTriggered: r.triggered,
              lastCheckedAtMs: Date.parse(r.evaluated_at) || Date.now(),
              lastSummary: r.summary,
            })
          )
        );
      }
    },
    [cloudWatchedZones, user]
  );

  const removeWatchedZone = useCallback(
    async (zoneId: string) => {
      const isCloud = cloudWatchedZones.some((z) => z.id === zoneId);
      if (isCloud && user) {
        await deleteWatchedZoneDoc(zoneId);
      }
      setLocalWatchedZones((prev) => {
        const next = prev.filter((z) => z.id !== zoneId);
        saveLocalWatchedZones(next);
        return next;
      });
    },
    [cloudWatchedZones, user]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<FirebaseAuthContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      authError,
      savedAnalyses,
      curatedItems,
      watchedZones,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      saveAnalysis,
      removeSavedAnalysis,
      saveCuratedItem,
      removeCuratedItem,
      saveWatchedZone,
      toggleWatchedZone,
      applyWatchedZoneEvaluations,
      removeWatchedZone,
    }),
    [
      user,
      authReady,
      authBusy,
      authError,
      savedAnalyses,
      curatedItems,
      watchedZones,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      saveAnalysis,
      removeSavedAnalysis,
      saveCuratedItem,
      removeCuratedItem,
      saveWatchedZone,
      toggleWatchedZone,
      applyWatchedZoneEvaluations,
      removeWatchedZone,
    ]
  );

  return <FirebaseAuthContext.Provider value={value}>{children}</FirebaseAuthContext.Provider>;
};

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseAuthProvider');
  }
  return ctx;
}
