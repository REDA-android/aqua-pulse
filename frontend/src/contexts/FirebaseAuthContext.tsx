import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { AnalysisResponse, SavedAnalysisDoc } from '../types';
import {
  auth,
  deleteSavedAnalysis,
  googleProvider,
  saveAnalysisBookmark,
  subscribeSavedAnalyses,
  syncUserProfile,
} from '../services/firebase';

interface FirebaseAuthContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  savedAnalyses: SavedAnalysisDoc[];
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveAnalysis: (analysis: AnalysisResponse, spectralIndex: string, notes?: string) => Promise<void>;
  removeSavedAnalysis: (analysisId: string) => Promise<void>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export const FirebaseAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savedAnalyses, setSavedAnalyses] = useState<SavedAnalysisDoc[]>([]);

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
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setSavedAnalyses([]);
      return;
    }

    const unsubscribe = subscribeSavedAnalyses(
      user.uid,
      (items) => setSavedAnalyses(items),
      () => {
        setAuthError('Impossible de synchroniser les zones enregistrées.');
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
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

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<FirebaseAuthContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      authError,
      savedAnalyses,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      saveAnalysis,
      removeSavedAnalysis,
    }),
    [
      user,
      authReady,
      authBusy,
      authError,
      savedAnalyses,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      saveAnalysis,
      removeSavedAnalysis,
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
