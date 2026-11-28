import React from 'react';
import { Map, Activity, Layers, Sparkles } from 'lucide-react';
import { MobileTab } from '../types';

interface Props {
  activeTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
  hasData: boolean;
}

export const BottomNav: React.FC<Props> = ({ activeTab, onSelectTab, hasData }) => {
  const items: { id: MobileTab; label: string; icon: React.ReactNode }[] = [
    { id: 'map', label: 'Carte', icon: <Map className="w-5 h-5" aria-hidden="true" /> },
    { id: 'telemetry', label: 'Télémétrie', icon: <Activity className="w-5 h-5" aria-hidden="true" /> },
    { id: 'alphaearth', label: 'AlphaEarth', icon: <Layers className="w-5 h-5" aria-hidden="true" /> },
    { id: 'gemma', label: 'Gemma IA', icon: <Sparkles className="w-5 h-5" aria-hidden="true" /> },
  ];

  return (
    <nav
      aria-label="Navigation principale mobile"
      className="fixed bottom-0 inset-x-0 z-50 bg-slate-950/95 backdrop-blur border-t border-slate-800 safe-pb"
    >
      <div className="max-w-lg mx-auto grid grid-cols-4 px-2 pt-1.5">
        {items.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={`Onglet ${item.label}`}
              className={`min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors relative ${
                isActive ? 'text-cyan-400 font-bold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span className="text-[11px]">{item.label}</span>
              {hasData && item.id === 'telemetry' && !isActive && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 absolute top-2 right-5" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
