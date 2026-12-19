import React, { useEffect } from 'react';
import type { User } from 'firebase/auth';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  Cloud,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
  UserRound,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide';
import { LiquidGlassSurface } from '../LiquidGlassSurface';

interface Props {
  open: boolean;
  onClose: () => void;
  user: User | null;
  authBusy: boolean;
  authError: string | null;
  onSignIn: () => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
  onClearError: () => void;
  savedCount: number;
  watchedCount: number;
  chatCount: number;
  isEco: boolean;
  isOffline: boolean;
  networkSummary: string;
  onToggleEco: () => void;
}

/**
 * Mobile Account & Cloud Sync Sheet:
 * Gives smartphone users a clear, touch-friendly Connection panel with Google Sign-In,
 * Firestore sync summary, network Eco toggle, and explicit Sign-Out (preventing accidental 1-tap logouts).
 */
export const PhoneAuthSheet: React.FC<Props> = React.memo(
  ({
    open,
    onClose,
    user,
    authBusy,
    authError,
    onSignIn,
    onSignOut,
    onClearError,
    savedCount,
    watchedCount,
    chatCount,
    isEco,
    isOffline,
    networkSummary,
    onToggleEco,
  }) => {
    useEffect(() => {
      if (!open) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connexion et synchronisation cloud"
        data-testid="phone-auth-sheet"
        className="fixed inset-0 z-50 flex flex-col justify-end"
      >
        <button
          type="button"
          aria-label="Fermer le panneau de connexion"
          onClick={onClose}
          className="absolute inset-0 bg-black/65 backdrop-blur-sm phi-transition"
        />

        <LiquidGlassSurface
          cornerRadius={26}
          bezelWidth={20}
          tone="elevated"
          style={{ borderBottomLeftRadius: '0px', borderBottomRightRadius: '0px' }}
          className="relative z-10 max-h-[82dvh] shadow-[0_-16px_48px_rgba(0,0,0,0.8)] phi-enter-up"
          contentClassName="flex flex-col max-h-[82dvh]"
        >
          <div
            style={{
              paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
              paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
            }}
            className="pt-2.5 pb-3 border-b border-white/[0.1] shrink-0"
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-2.5" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                  <MorphIcon icon={user ? ShieldCheck : UserRound} size={17} reducedMotion="user" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-white leading-tight truncate">
                    {user ? 'Compte & Synchronisation' : 'Connexion Orbis'}
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate">
                    {user ? 'Synchronisation Firestore active' : 'Sauvegarde cloud multi-appareils'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer Connexion"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] text-slate-300 active:text-white active:bg-white/15 flex items-center justify-center shrink-0"
              >
                <MorphIcon icon={X} size={17} reducedMotion="user" />
              </button>
            </div>
          </div>

          <div
            style={{
              paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
              paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
              paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
            }}
            className="flex-1 overflow-y-auto overflow-x-hidden mobile-scroller py-3.5 space-y-3.5"
          >
            {authError && (
              <div
                role="alert"
                className="px-3 py-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 flex items-start gap-2.5 text-xs text-rose-100"
              >
                <MorphIcon icon={AlertTriangle} size={15} className="text-rose-300 shrink-0 mt-0.5" reducedMotion="user" />
                <span className="flex-1 leading-snug">{authError}</span>
                <button
                  type="button"
                  onClick={onClearError}
                  aria-label="Masquer l'erreur de connexion"
                  className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-rose-200 active:bg-white/10 shrink-0"
                >
                  <MorphIcon icon={X} size={14} reducedMotion="user" />
                </button>
              </div>
            )}

            {user ? (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.09] flex items-center gap-3">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full ring-2 ring-sky-400/40 shrink-0"
                    />
                  ) : (
                    <span className="w-11 h-11 rounded-full bg-sky-400/20 border border-sky-400/40 text-sky-200 flex items-center justify-center text-sm font-bold shrink-0">
                      {(user.displayName || user.email || 'U')[0].toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold text-white truncate">
                      {user.displayName || 'Utilisateur Orbis'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {user.email || 'Session Google active'}
                    </p>
                    <p className="text-[11px] text-emerald-300 font-mono tabular-nums mt-1">
                      {savedCount} zones · {watchedCount} alertes · {chatCount} chats IA
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="phone-auth-signout-btn"
                  disabled={authBusy}
                  onClick={async () => {
                    await onSignOut();
                    onClose();
                  }}
                  className="w-full min-h-[48px] px-4 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-100 text-xs font-semibold flex items-center justify-center gap-2 active:bg-rose-500/25 disabled:opacity-50"
                >
                  {authBusy ? (
                    <MorphIcon icon={Loader2} size={15} className="animate-spin" reducedMotion="user" />
                  ) : (
                    <MorphIcon icon={LogOut} size={15} reducedMotion="user" />
                  )}
                  <span>Se déconnecter</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.09] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
                    <MorphIcon icon={Cloud} size={15} className="text-sky-400 shrink-0" reducedMotion="user" />
                    <span>Synchroniser vos analyses sur mobile et ordinateur</span>
                  </div>
                  <p className="text-[11.5px] text-slate-300 leading-relaxed">
                    Connectez votre compte Google pour sauvegarder vos zones géologiques, alertes AOI et discussions IA dans le cloud.
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="phone-auth-signin-btn"
                  disabled={authBusy}
                  onClick={() => void onSignIn()}
                  className="w-full min-h-[48px] px-4 rounded-2xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 active:scale-[0.99] transition-transform disabled:opacity-50"
                >
                  {authBusy ? (
                    <MorphIcon icon={Loader2} size={16} className="animate-spin" reducedMotion="user" />
                  ) : (
                    <MorphIcon icon={LogIn} size={16} strokeWidth={2.3} reducedMotion="user" />
                  )}
                  <span>{authBusy ? 'Connexion en cours...' : 'Se connecter avec Google'}</span>
                </button>
              </div>
            )}

            {/* Quick Network / Eco Switch (always reachable even on ultra-narrow 320px phones) */}
            <div className="pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                data-testid="phone-sheet-eco-toggle"
                aria-pressed={isEco}
                onClick={onToggleEco}
                className={`w-full min-h-[48px] px-3.5 py-2 rounded-2xl border flex items-center justify-between gap-3 text-left phi-transition ${
                  isEco
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-200 active:bg-white/[0.08]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isOffline
                        ? 'bg-amber-500/20 text-amber-300'
                        : isEco
                        ? 'bg-emerald-500/25 text-emerald-300'
                        : 'bg-white/[0.06] text-emerald-400'
                    }`}
                  >
                    <MorphIcon
                      icon={isOffline ? WifiOff : isEco ? Zap : Wifi}
                      size={15}
                      reducedMotion="user"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold leading-tight">
                      {isOffline ? 'Mode Hors-ligne actif' : isEco ? 'Mode Éco actif' : 'Mode Éco (Connexion faible)'}
                    </p>
                    <p className="text-[10.5px] text-slate-400 truncate mt-0.5">
                      {networkSummary || 'Allège les tuiles satellites et animations'}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-mono font-bold uppercase shrink-0 text-sky-300">
                  {isEco ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>
        </LiquidGlassSurface>
      </div>
    );
  }
);
