import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirebaseAuthProvider } from './contexts/FirebaseAuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import 'glisse/styles.css';
import './index.css';

// Force Glisse dark Liquid Glass theme & hardware-aware adaptive performance tier
if (typeof document !== 'undefined' && typeof navigator !== 'undefined') {
  document.documentElement.dataset.theme = 'dark';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
  const lowRam = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  if (lowCores || lowRam) {
    document.documentElement.dataset.perfTier = 'lite';
  }
}

// Tier 1 Google Maps Platform quota defense (auto-provisioned key)
(window as any).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <LanguageProvider>
        <FirebaseAuthProvider>
          <App />
        </FirebaseAuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
