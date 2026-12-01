import React from 'react';
import { MorphIcon } from 'morphicons/react';
import { Activity, Database, Map, MessageSquare, Satellite } from 'lucide';
import { StudioTab } from '../types';
import { SheetDetent } from '../utils/viewportLayout';

interface Props {
  activeTab: StudioTab;
  sheetDetent: SheetDetent;
  riskScore: number | null;
  onSelectMap: () => void;
  onSelectStudioTab: (tab: StudioTab) => void;
}

export const MobileBottomNav: React.FC<Props> = React.memo(
  ({ activeTab, sheetDetent, riskScore, onSelectMap, onSelectStudioTab }) => {
    const isMapActive = sheetDetent === 'compact';

    const items: Array<{
      id: 'map' | StudioTab;
      label: string;
      icon: any;
      active: boolean;
      onClick: () => void;
      badge?: string;
    }> = [
      {
        id: 'map',
        label: 'Carte',
        icon: Map,
        active: isMapActive,
        onClick: onSelectMap,
      },
      {
        id: 'telemetry',
        label: 'Hydrique',
        icon: Activity,
        active: !isMapActive && activeTab === 'telemetry',
        onClick: () => onSelectStudioTab('telemetry'),
        badge: riskScore !== null ? String(Math.round(riskScore)) : undefined,
      },
      {
        id: 'satellite',
        label: 'Satellite',
        icon: Satellite,
        active: !isMapActive && activeTab === 'satellite',
        onClick: () => onSelectStudioTab('satellite'),
      },
      {
        id: 'catalog',
        label: 'Catalogue',
        icon: Database,
        active: !isMapActive && activeTab === 'catalog',
        onClick: () => onSelectStudioTab('catalog'),
      },
      {
        id: 'assistant',
        label: 'Assistant',
        icon: MessageSquare,
        active: !isMapActive && activeTab === 'assistant',
        onClick: () => onSelectStudioTab('assistant'),
      },
    ];

    return (
      <nav
        aria-label="Navigation principale mobile"
        className="fixed inset-x-0 bottom-0 z-40 bg-[#070b15]/95 backdrop-blur-xl border-t border-white/[0.08] safe-bottom-nav phi-panel-transition"
      >
        <div className="grid grid-cols-5 h-phi-nav items-center px-phi-1">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-phi-1 rounded-xl phi-transition px-phi-1 ${
                item.active ? 'text-sky-300' : 'text-slate-400 active:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0.5 w-6 h-[2px] rounded-full bg-sky-400 phi-transition ${
                  item.active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                }`}
              />
              <span className="relative inline-flex items-center justify-center">
                <MorphIcon
                  icon={item.icon}
                  size={19}
                  strokeWidth={item.active ? 2.3 : 1.8}
                  reducedMotion="user"
                />
                {item.badge && (
                  <span className="absolute -top-1.5 -right-3.5 text-[9px] font-mono font-bold tabular-nums text-emerald-300">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="text-phi-micro font-semibold tracking-tight leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </nav>
    );
  }
);
