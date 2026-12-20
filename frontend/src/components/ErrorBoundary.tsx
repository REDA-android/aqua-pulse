import React from 'react';
import { APP_BRAND } from '../config/brand';
import { attemptGuardedModuleReload, isModuleImportError } from '../utils/lazyWithRetry';

interface State {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    const chunkErr = isModuleImportError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      message: chunkErr
        ? 'Une nouvelle version des modules est disponible. Actualisation en cours...'
        : error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error) {
    if (isModuleImportError(error)) {
      if (attemptGuardedModuleReload()) {
        return;
      }
    }
    console.error(`${APP_BRAND.name} ErrorBoundary:`, error);
  }

  handleReload = () => {
    if (this.state.isChunkError && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: '', isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#050811] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full spatial-panel rounded-2xl p-6 space-y-4 border border-rose-500/30">
            <h1 className="text-base font-bold text-white">
              {APP_BRAND.name} — Récupération d'erreur
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="h-9 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors"
            >
              {this.state.isChunkError ? 'Actualiser la page' : 'Réessayer'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
