import React from 'react';
import { MorphIcon } from 'morphicons/react';
import { Map, Compass, Activity, Gauge, Layers, Satellite, Database, Sparkles, Bot } from 'lucide';
import { MobileTab } from '../types';

interface Props {
  activeTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
  hasData: boolean;
}

export const BottomNav: React.FC<Props> = ({ activeTab, onSelectTab, hasData }) => {
  const items: { id: MobileTab; label: string; idleIcon: any; activeIcon: any }[] = [
    { id: 'map', label: 'Carte', idleIcon: Map, activeIcon: Compass },
    { id: 'telemetry', label: 'Hydrique', idleIcon: Activity, activeIcon: Gauge },
    { id: 'alphaearth', label: 'Sat & GEE', idleIcon: Layers, activeIcon: Satellite },
    { id: 'catalog', label: 'Catalogue', idleIcon: Database, activeIcon: Database },
    { id: 'gemma', label: 'Gemma IA', idleIcon: Sparkles, activeIcon: Bot },
  ];

  return (
    <nav
      aria-label="Navigation principale mobile"
      className="fixed bottom-0 inset-x-0 z-50 bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/80 safe-pb"
    >
      <div className="max-w-lg mx-auto grid grid-cols-5 px-1.5 pt-1.5">
        {items.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={`Onglet ${item.label}`}
              className={`min-h-[54px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all relative ${
                isActive
                  ? 'text-cyan-400 font-bold bg-cyan-500/10'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MorphIcon
                icon={isActive ? item.activeIcon : item.idleIcon}
                size={20}
                strokeWidth={isActive ? 2.4 : 1.8}
                reducedMotion="user"
              />
              <span className="text-[10px] tracking-tight">{item.label}</span>
              {hasData && item.id === 'telemetry' && !isActive && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 absolute top-2 right-3 shadow shadow-emerald-400/80" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
