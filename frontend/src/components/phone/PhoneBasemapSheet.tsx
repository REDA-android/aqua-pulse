import React, { useEffect } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Check, Globe, Map, Moon, Satellite, X } from 'lucide';
import { BasemapId } from '../../types';
import { BASEMAPS } from '../MapCanvas';

interface Props {
  open: boolean;
  basemap: BasemapId;
  onSelect: (id: BasemapId) => void;
  onClose: () => void;
}

const BASEMAP_ITEMS: Array<{
  id: BasemapId;
  subtitle: string;
  icon: any;
}> = [
  { id: 'sentinel2', subtitle: 'Imagerie satellite sans nuages 10m', icon: Satellite },
  { id: 'esri', subtitle: 'Photos aériennes & satellite haute résolution', icon: Globe },
  { id: 'dark', subtitle: 'Fond sombre minimal pour couches hydriques', icon: Moon },
  { id: 'osm', subtitle: 'Topographie, routes et cours d’eau', icon: Map },
  { id: 'google', subtitle: 'Google Maps Platform interactif', icon: Globe },
];

export const PhoneBasemapSheet: React.FC<Props> = React.memo(
  ({ open, basemap, onSelect, onClose }) => {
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
        aria-label="Choisir le fond cartographique"
        className="fixed inset-0 z-50 flex flex-col justify-end"
      >
        {/* Blurred Backdrop */}
        <button
          type="button"
          aria-label="Fermer le sélecteur de fond de carte"
          onClick={onClose}
          className="absolute inset-0 bg-black/65 backdrop-blur-sm phi-transition"
        />

        {/* Native Bottom Action Sheet */}
        <div className="relative z-10 bg-[#070c18] border-t border-white/12 rounded-t-[24px] px-phi-3 pt-phi-2 pb-[calc(18px+env(safe-area-inset-bottom))] shadow-[0_-16px_48px_rgba(0,0,0,0.8)] phi-enter-up">
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-phi-2" aria-hidden="true" />

          <div className="flex items-center justify-between gap-2 pb-phi-2 border-b border-white/[0.08]">
            <div>
              <h2 className="text-sm font-bold text-white">Fond cartographique</h2>
              <p className="text-[11px] text-slate-400">Sélectionnez la couche satellite ou carte</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="w-9 h-9 rounded-xl bg-white/[0.06] text-slate-300 hover:text-white flex items-center justify-center phi-transition"
            >
              <MorphIcon icon={X} size={16} reducedMotion="user" />
            </button>
          </div>

          <div className="mt-phi-2 space-y-1.5" role="radiogroup" aria-label="Fonds cartographiques">
            {BASEMAP_ITEMS.map((item) => {
              const active = basemap === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    onSelect(item.id);
                    onClose();
                  }}
                  className={`w-full min-h-[52px] px-phi-3 py-2 rounded-2xl flex items-center gap-3 text-left border phi-transition ${
                    active
                      ? 'bg-sky-400/15 border-sky-400/45 text-white'
                      : 'bg-white/[0.03] border-white/[0.06] text-slate-200 active:bg-white/[0.08]'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-sky-400/20 text-sky-300' : 'bg-white/[0.06] text-slate-400'
                    }`}
                  >
                    <MorphIcon icon={item.icon} size={17} reducedMotion="user" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold leading-tight truncate">
                      {BASEMAPS[item.id].label}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{item.subtitle}</div>
                  </div>
                  {active && (
                    <span className="w-6 h-6 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center shrink-0">
                      <MorphIcon icon={Check} size={14} strokeWidth={2.8} reducedMotion="user" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }
);
