import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BANDWIDTH_STORAGE_KEY,
  BandwidthMode,
  BandwidthProfile,
  NetworkSnapshot,
  parseBandwidthMode,
  readBrowserNetworkSnapshot,
  resolveEffectiveBandwidthProfile,
} from '../utils/networkProfile';

interface NetworkConnectionLike {
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function readStoredMode(): BandwidthMode {
  if (typeof localStorage === 'undefined') return 'auto';
  try {
    return parseBandwidthMode(localStorage.getItem(BANDWIDTH_STORAGE_KEY));
  } catch {
    return 'auto';
  }
}

export function useNetworkProfile(): {
  profile: BandwidthProfile;
  toggleEcoMode: () => void;
  setBandwidthMode: (mode: BandwidthMode) => void;
} {
  const [mode, setModeState] = useState<BandwidthMode>(readStoredMode);
  const [snapshot, setSnapshot] = useState<NetworkSnapshot>(readBrowserNetworkSnapshot);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setSnapshot(readBrowserNetworkSnapshot());

    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);

    const conn = (navigator as Navigator & { connection?: NetworkConnectionLike }).connection;
    conn?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      conn?.removeEventListener?.('change', sync);
    };
  }, []);

  const setBandwidthMode = useCallback((next: BandwidthMode) => {
    setModeState(next);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(BANDWIDTH_STORAGE_KEY, next);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const profile = useMemo(
    () => resolveEffectiveBandwidthProfile(mode, snapshot),
    [mode, snapshot]
  );

  const toggleEcoMode = useCallback(() => {
    setBandwidthMode(profile.isEco ? 'normal' : 'eco');
  }, [profile.isEco, setBandwidthMode]);

  return { profile, toggleEcoMode, setBandwidthMode };
}
