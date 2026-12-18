import React, { useMemo } from 'react';
import { Button, Spinner, TabBar } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  BellRing,
  Database,
  FlaskConical,
  MessageSquare,
  RotateCcw,
  Satellite,
  X,
} from 'lucide';
import { StudioTab } from '../types';
import { computeLandscapeSplit, LandscapeSplitMode } from '../utils/viewportLayout';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { useLanguage } from '../contexts/LanguageContext';
import type { I18nKey } from '../utils/i18n';

interface Props {
  splitMode: LandscapeSplitMode;
  onChangeSplitMode: (mode: LandscapeSplitMode) => void;
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  hasSelectedCoords: boolean;
  isLoading: boolean;
  onReset: () => void;
  activeAlertCount?: number;
  children: React.ReactNode;
}

const LANDSCAPE_TABS: Array<{ id: StudioTab; labelKey: I18nKey; icon: any }> = [
  { id: 'telemetry', labelKey: 'nav.telemetry', icon: Activity },
  { id: 'satellite', labelKey: 'nav.satellite', icon: Satellite },
  { id: 'monitoring', labelKey: 'nav.monitoring', icon: BellRing },
  { id: 'catalog', labelKey: 'nav.catalog', icon: Database },
  { id: 'lab', labelKey: 'nav.lab', icon: FlaskConical },
  { id: 'assistant', labelKey: 'nav.assistant', icon: MessageSquare },
];

export const MobileLandscapePanel: React.FC<Props> = React.memo(
  ({
    splitMode,
    onChangeSplitMode,
    activeTab,
    onChangeTab,
    hasSelectedCoords,
    isLoading,
    onReset,
    activeAlertCount = 0,
    children,
  }) => {
    const { t } = useLanguage();
    const split = computeLandscapeSplit(splitMode);
    const isHidden = splitMode === 'map-only';
    const renderedWidthPct = isHidden ? 38.2 : split.panelPct;

    const tabItems = useMemo(
      () =>
        LANDSCAPE_TABS.map((tab) => ({
          value: tab.id,
          label:
            tab.id === 'monitoring' && activeAlertCount > 0
              ? `${t(tab.labelKey)} (${activeAlertCount})`
              : t(tab.labelKey),
          icon: <MorphIcon icon={tab.icon} size={14} strokeWidth={2.1} reducedMotion="user" />,
        })),
      [activeAlertCount, t]
    );

    return (
      <aside
        aria-label="Panneau Studio Paysage Orbis"
        aria-hidden={isHidden}
        data-landscape-split={splitMode}
        style={{ width: `${renderedWidthPct}%` }}
        className={`fixed top-0 right-0 bottom-0 z-30 flex flex-col overflow-visible phi-split-transition ${
          isHidden
            ? 'translate-x-full opacity-0 pointer-events-none invisible'
            : 'translate-x-0 opacity-100 pointer-events-auto visible'
        }`}
      >
        <LiquidGlassSurface
          cornerRadius={22}
          bezelWidth={22}
          tone="elevated"
          overflowVisible
          className="w-full h-full"
          style={{ borderTopRightRadius: '0px', borderBottomRightRadius: '0px' }}
          contentClassName="flex flex-col overflow-visible"
        >
          {/* Compact Landscape Header: Glisse TabBar + Close (with lens clearance) */}
          <div className="flex items-center gap-2 px-3 pt-3.5 pb-2.5 border-b border-white/[0.08] shrink-0 overflow-visible">
            <nav
              aria-label="Sections du Studio"
              className="flex-1 min-w-0 aq-cqi-host overflow-visible"
              style={{ '--aq-dock-tabs': LANDSCAPE_TABS.length } as React.CSSProperties}
            >
              <TabBar
                className="aq-dock-tabbar"
                items={tabItems}
                value={activeTab}
                onValueChange={(v) => onChangeTab(v as StudioTab)}
                aria-label="Sections du Studio"
              />
            </nav>

            {hasSelectedCoords && (
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={onReset}
                tabIndex={isHidden ? -1 : 0}
                aria-label="Réinitialiser la zone"
                icon={<MorphIcon icon={RotateCcw} size={13} reducedMotion="user" />}
                className="shrink-0"
              />
            )}

            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => onChangeSplitMode('map-only')}
              tabIndex={isHidden ? -1 : 0}
              aria-label="Masquer le panneau Studio"
              icon={<MorphIcon icon={X} size={14} reducedMotion="user" />}
              className="shrink-0"
            />
          </div>

          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="mx-phi-2 mt-phi-2 px-phi-2 py-phi-1 rounded-xl bg-sky-500/12 border border-sky-400/30 flex items-center gap-phi-2 text-[11px] shrink-0"
            >
              <Spinner size="sm" className="text-sky-400 shrink-0" />
              <span className="font-semibold text-sky-200 truncate">Analyse satellitaire en cours...</span>
            </div>
          )}

          <main
            role="main"
            className="flex-1 overflow-y-auto overflow-x-hidden rounded-bl-[22px] scroller p-phi-3 space-y-phi-3"
          >
            {!isHidden ? children : null}
          </main>
        </LiquidGlassSurface>
      </aside>
    );
  }
);

