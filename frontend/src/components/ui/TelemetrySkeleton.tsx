import React from 'react';

interface TelemetrySkeletonProps {
  compact?: boolean;
}

/**
 * React Bits Pro App UI structured shimmer skeleton matching TelemetryView's
 * RiskHeroCard + 2x2 HydricKpiGrid + chart layout during live NASA/WeatherNext fetch.
 */
export const TelemetrySkeleton: React.FC<TelemetrySkeletonProps> = React.memo(
  ({ compact = false }) => {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Chargement de la télémétrie satellitaire"
        data-testid="telemetry-skeleton"
        className="space-y-3"
      >
        {/* Risk Hero Skeleton */}
        <div className={`spatial-card rounded-2xl ${compact ? 'p-3.5' : 'p-4'} space-y-3`}>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full aq-shimmer shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="h-4 w-28 rounded-full aq-shimmer" />
              <div className="h-4 w-44 rounded-lg aq-shimmer" />
              <div className="h-3 w-36 rounded-md aq-shimmer" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="h-9 rounded-xl aq-shimmer" />
            <div className="h-9 rounded-xl aq-shimmer" />
          </div>
        </div>

        {/* 2x2 KPI Grid Skeleton */}
        <div className="grid grid-cols-2 gap-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="spatial-card rounded-xl p-3 space-y-2">
              <div className="h-3 w-20 rounded aq-shimmer" />
              <div className="h-6 w-24 rounded-md aq-shimmer" />
              <div className="h-2.5 w-28 rounded aq-shimmer" />
            </div>
          ))}
        </div>

        {/* Spectral Chart Skeleton */}
        <div className="spatial-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-3.5 w-36 rounded aq-shimmer" />
            <div className="h-3.5 w-16 rounded aq-shimmer" />
          </div>
          <div className="h-28 w-full rounded-xl aq-shimmer" />
        </div>
      </div>
    );
  }
);
