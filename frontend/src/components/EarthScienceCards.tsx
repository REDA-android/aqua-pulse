import React from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Layers,
  Activity,
  Sprout,
  Satellite,
  ExternalLink,
  Loader2,
  Mountain,
  Radar,
  ChevronDown,
} from 'lucide';
import { EarthScienceProfile } from '../types';
import { normalizeUnavailableLabel } from '../utils/mobileFormatting';

interface Props {
  profile: EarthScienceProfile | null | undefined;
  elevationM: number | null;
  loading: boolean;
  isPhone?: boolean;
}

const formatCount = (n: number): string => {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
};

const MutedUnavailable: React.FC<{ label?: string }> = ({ label = 'Indisponible' }) => (
  <span className="text-[11px] font-mono text-slate-400 tabular-nums">{label}</span>
);

const MobileAccordionRow: React.FC<{
  icon: any;
  iconClass: string;
  title: string;
  summaryText: React.ReactNode;
  children: React.ReactNode;
}> = ({ icon, iconClass, title, summaryText, children }) => (
  <details className="group">
    <summary className="min-h-[46px] px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none list-none active:bg-white/[0.03]">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <MorphIcon icon={icon} size={14} className={`${iconClass} shrink-0`} reducedMotion="user" />
        <span className="text-xs font-medium text-white truncate">{title}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {summaryText}
        <MorphIcon
          icon={ChevronDown}
          size={15}
          className="text-slate-400 phi-transition group-open:rotate-180"
          reducedMotion="user"
        />
      </div>
    </summary>
    <div className="orbis-inset-strip px-3.5 pb-3.5 pt-2.5 space-y-2.5">{children}</div>
  </details>
);

export const EarthScienceCards: React.FC<Props> = React.memo(
  ({ profile, elevationM, loading, isPhone = false }) => {
    if (loading && !profile) {
      return (
        <div
          aria-label="Chargement des données scientifiques SoilGrids, USGS, GBIF et Copernicus"
          className="orbis-section p-3.5 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
            <MorphIcon icon={Loader2} size={13} className="animate-spin text-sky-400" reducedMotion="user" />
            <span>Observatoire SVT &amp; Géosciences</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Synchronisation SoilGrids (ISRIC), USGS Séismes, GBIF Biodiversité et ESA Copernicus...
          </p>
          <div className="orbis-hairline-grid grid-cols-2">
            <div className="orbis-cell h-12 aq-shimmer" />
            <div className="orbis-cell h-12 aq-shimmer" />
          </div>
        </div>
      );
    }

    if (!profile) return null;

    const { soilgrids, soil_depths, usgs_seismic, gbif_biodiversity, copernicus_esa } = profile;

    const clay = soilgrids.clay_pct ?? 0;
    const silt = soilgrids.silt_pct ?? 0;
    const sand = soilgrids.sand_pct ?? 0;
    const textureSum = clay + silt + sand;
    const clayW = textureSum > 0 ? (clay / textureSum) * 100 : 0;
    const siltW = textureSum > 0 ? (silt / textureSum) * 100 : 0;
    const sandW = textureSum > 0 ? (sand / textureSum) * 100 : 0;

    const soilBody = (
      <>
        {soilgrids.status === 'live' ? (
          <>
            <div className="orbis-hairline-grid grid-cols-3">
              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">pH (H₂O)</span>
                <span className="text-sm font-mono font-bold text-white tabular-nums">
                  {soilgrids.ph_h2o !== null ? soilgrids.ph_h2o.toFixed(1) : 'N/A'}
                </span>
                {soilgrids.subsoil_ph_h2o !== null && (
                  <span className="block text-[9.5px] font-mono text-slate-500 tabular-nums">
                    15–30cm: {soilgrids.subsoil_ph_h2o.toFixed(1)}
                  </span>
                )}
              </div>

              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Carbone</span>
                <span className="text-sm font-mono font-bold text-white tabular-nums">
                  {soilgrids.organic_carbon_g_kg !== null ? soilgrids.organic_carbon_g_kg : 'N/A'}
                </span>
                <span className="block text-[9.5px] font-mono text-slate-500">g / kg</span>
              </div>

              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Azote</span>
                <span className="text-sm font-mono font-bold text-white tabular-nums">
                  {soilgrids.nitrogen_g_kg !== null ? soilgrids.nitrogen_g_kg : 'N/A'}
                </span>
                <span className="block text-[9.5px] font-mono text-slate-500">g / kg</span>
              </div>
            </div>

            {textureSum > 0 && (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">
                    Texture : <strong className="text-white font-medium">{soilgrids.texture_class ?? 'Mixte'}</strong>
                  </span>
                </div>
                <div
                  className="h-1.5 rounded-full overflow-hidden flex bg-white/[0.06]"
                  aria-label={`Composition du sol : Argile ${clay}%, Limon ${silt}%, Sable ${sand}%`}
                >
                  <div className="bg-amber-500/85 h-full" style={{ width: `${clayW}%` }} />
                  <div className="bg-sky-400/80 h-full" style={{ width: `${siltW}%` }} />
                  <div className="bg-yellow-300/75 h-full" style={{ width: `${sandW}%` }} />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-amber-500/85" />
                    Argile {clay}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-sky-400/80" />
                    Limon {silt}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-yellow-300/75" />
                    Sable {sand}%
                  </span>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {isPhone
              ? normalizeUnavailableLabel(soilgrids.note)
              : soilgrids.note || 'Données pédologiques indisponibles à cette position.'}
          </p>
        )}

        {soil_depths && soil_depths.status === 'live' && (
          <div className="pt-2 border-t border-white/[0.07] space-y-1.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-slate-300 uppercase tracking-wider">
                Profil Sol Multi-Profondeurs
              </span>
              <span className="font-mono text-slate-500">Open-Meteo</span>
            </div>
            <div className="orbis-hairline-grid grid-cols-3 text-[10.5px] font-mono tabular-nums">
              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] text-slate-500 block">0–1 cm</span>
                <span className="text-white font-semibold">
                  {soil_depths.moisture_0_1cm !== null
                    ? `${Math.round(soil_depths.moisture_0_1cm * 100)}%`
                    : 'N/A'}
                </span>
                {soil_depths.temp_0cm_c !== null && (
                  <span className="block text-[9.5px] text-amber-300/90">
                    {soil_depths.temp_0cm_c}°C
                  </span>
                )}
              </div>
              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] text-slate-500 block">9–27 cm</span>
                <span className="text-white font-semibold">
                  {soil_depths.moisture_9_27cm !== null
                    ? `${Math.round(soil_depths.moisture_9_27cm * 100)}%`
                    : 'N/A'}
                </span>
                {soil_depths.temp_18cm_c !== null && (
                  <span className="block text-[9.5px] text-amber-300/90">
                    {soil_depths.temp_18cm_c}°C
                  </span>
                )}
              </div>
              <div className="orbis-cell px-2.5 py-2">
                <span className="text-[9.5px] text-slate-500 block">27–81 cm</span>
                <span className="text-white font-semibold">
                  {soil_depths.moisture_27_81cm !== null
                    ? `${Math.round(soil_depths.moisture_27_81cm * 100)}%`
                    : 'N/A'}
                </span>
                <span className="block text-[9.5px] text-slate-500">m³/m³</span>
              </div>
            </div>
          </div>
        )}
      </>
    );

    const usgsBody = (
      <>
        <div className="orbis-hairline-grid grid-cols-3">
          <div className="orbis-cell px-2.5 py-2">
            <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Altitude MNT</span>
            <span className="text-sm font-mono font-bold text-white tabular-nums">
              {elevationM !== null ? `${Math.round(elevationM)} m` : 'N/A'}
            </span>
          </div>
          <div className="orbis-cell px-2.5 py-2">
            <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Séismes (3a)</span>
            <span className="text-sm font-mono font-bold text-white tabular-nums">
              {usgs_seismic.status === 'live' ? usgs_seismic.event_count : 'N/A'}
            </span>
          </div>
          <div className="orbis-cell px-2.5 py-2">
            <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Mag. max</span>
            <span
              className={`text-sm font-mono font-bold tabular-nums ${
                usgs_seismic.max_magnitude !== null && usgs_seismic.max_magnitude >= 4.5
                  ? 'text-rose-300'
                  : 'text-white'
              }`}
            >
              {usgs_seismic.max_magnitude !== null
                ? `M${usgs_seismic.max_magnitude.toFixed(1)}`
                : usgs_seismic.status === 'live'
                ? 'Calme'
                : 'N/A'}
            </span>
          </div>
        </div>

        {usgs_seismic.status === 'live' ? (
          usgs_seismic.events.length > 0 ? (
            <div className="divide-y divide-white/[0.06]">
              {usgs_seismic.events.slice(0, 3).map((ev) => (
                <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-rose-300 shrink-0 tabular-nums">
                        M{ev.magnitude.toFixed(1)}
                      </span>
                      <span className="text-slate-200 truncate">{ev.place}</span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                      {ev.date} · {ev.distance_km} km
                      {ev.depth_km !== null ? ` · prof. ${ev.depth_km} km` : ''}
                    </span>
                  </div>
                  {ev.url && (
                    <a
                      href={ev.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Détails USGS pour ${ev.place}`}
                      className="text-slate-400 hover:text-sky-300 p-1 shrink-0 transition-colors"
                    >
                      <MorphIcon icon={ExternalLink} size={12} reducedMotion="user" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Aucun séisme de magnitude ≥ 2.0 détecté dans un rayon de {usgs_seismic.radius_km} km.
            </p>
          )
        ) : (
          <p className="text-[11px] text-slate-400">
            {isPhone ? normalizeUnavailableLabel(usgs_seismic.note) : usgs_seismic.note}
          </p>
        )}
      </>
    );

    const gbifBody =
      gbif_biodiversity.status === 'live' ? (
        <>
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono py-1.5 border-y border-white/[0.07] text-slate-300 tabular-nums">
            <span>Flore : {gbif_biodiversity.kingdom_counts.plantae}</span>
            <span>Faune : {gbif_biodiversity.kingdom_counts.animalia}</span>
            <span>Fungi : {gbif_biodiversity.kingdom_counts.fungi}</span>
          </div>

          {gbif_biodiversity.top_species.length > 0 ? (
            <div className="divide-y divide-white/[0.06]">
              {gbif_biodiversity.top_species.slice(0, 5).map((sp) => (
                <a
                  key={`${sp.scientific_name}-${sp.occurrence_url}`}
                  href={sp.occurrence_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1.5 flex items-center justify-between gap-2 text-[11px] hover:text-emerald-200 transition-colors group"
                >
                  <div className="min-w-0 flex-1">
                    <span className="italic font-medium text-slate-100 group-hover:text-emerald-200 block truncate">
                      {sp.scientific_name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {sp.kingdom}
                      {sp.family ? ` · ${sp.family}` : ''}
                      {sp.year ? ` · ${sp.year}` : ''}
                    </span>
                  </div>
                  <MorphIcon
                    icon={ExternalLink}
                    size={11}
                    className="text-slate-500 group-hover:text-emerald-300 shrink-0"
                    reducedMotion="user"
                  />
                </a>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Aucune observation d&apos;espèce géolocalisée dans ce secteur GBIF.
            </p>
          )}
        </>
      ) : (
        <p className="text-[11px] text-slate-400">
          {isPhone ? normalizeUnavailableLabel(gbif_biodiversity.note) : gbif_biodiversity.note}
        </p>
      );

    const copernicusBody =
      copernicus_esa.status === 'live' ? (
        <div className="orbis-hairline-grid grid-cols-2">
          <div className="orbis-cell p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              <MorphIcon icon={Activity} size={11} reducedMotion="user" />
              <span>Sentinel-2</span>
            </div>
            {copernicus_esa.latest_optical ? (
              <>
                <p className="text-xs font-bold text-white font-mono tabular-nums">
                  {copernicus_esa.latest_optical.date}
                </p>
                <p className="text-[10px] font-mono text-slate-400 tabular-nums">
                  {copernicus_esa.latest_optical.cloud_cover_pct !== null
                    ? `Nuages ${copernicus_esa.latest_optical.cloud_cover_pct}%`
                    : copernicus_esa.latest_optical.platform || 'L2A 10m'}
                </p>
              </>
            ) : (
              <MutedUnavailable label="N/A" />
            )}
          </div>

          <div className="orbis-cell p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              <MorphIcon icon={Radar} size={11} reducedMotion="user" />
              <span>Sentinel-1</span>
            </div>
            {copernicus_esa.latest_radar ? (
              <>
                <p className="text-xs font-bold text-white font-mono tabular-nums">
                  {copernicus_esa.latest_radar.date}
                </p>
                <p className="text-[10px] font-mono text-slate-400">
                  {copernicus_esa.latest_radar.platform || 'SAR GRD'} · Sols
                </p>
              </>
            ) : (
              <MutedUnavailable label="N/A" />
            )}
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-slate-400">
          {isPhone ? normalizeUnavailableLabel(copernicus_esa.note) : copernicus_esa.note}
        </p>
      );

    if (isPhone) {
      return (
        <div
          className="orbis-section divide-y divide-white/[0.07] overflow-hidden"
          data-testid="earth-science-section"
        >
          <MobileAccordionRow
            icon={Layers}
            iconClass="text-amber-400"
            title="Pédologie · SoilGrids"
            summaryText={
              soilgrids.status === 'live' && soilgrids.ph_h2o !== null ? (
                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  pH {soilgrids.ph_h2o.toFixed(1)}
                </span>
              ) : (
                <MutedUnavailable label="N/A" />
              )
            }
          >
            {soilBody}
          </MobileAccordionRow>

          <MobileAccordionRow
            icon={Mountain}
            iconClass="text-rose-400"
            title="Géologie & Sismicité · USGS"
            summaryText={
              usgs_seismic.status === 'live' ? (
                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {usgs_seismic.event_count} séismes
                </span>
              ) : (
                <MutedUnavailable label="N/A" />
              )
            }
          >
            {usgsBody}
          </MobileAccordionRow>

          <MobileAccordionRow
            icon={Sprout}
            iconClass="text-emerald-400"
            title="Biodiversité · GBIF"
            summaryText={
              gbif_biodiversity.status === 'live' ? (
                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {formatCount(gbif_biodiversity.total_occurrences)} obs.
                </span>
              ) : (
                <MutedUnavailable label="N/A" />
              )
            }
          >
            {gbifBody}
          </MobileAccordionRow>

          <MobileAccordionRow
            icon={Satellite}
            iconClass="text-sky-400"
            title="ESA Copernicus Data Space"
            summaryText={
              copernicus_esa.status === 'live' && copernicus_esa.latest_optical ? (
                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {copernicus_esa.latest_optical.date}
                </span>
              ) : (
                <MutedUnavailable label="N/A" />
              )
            }
          >
            {copernicusBody}
          </MobileAccordionRow>
        </div>
      );
    }

    return (
      <div className="space-y-3" data-testid="earth-science-section">
        <div className="orbis-section p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MorphIcon icon={Layers} size={13} className="text-amber-400 shrink-0" reducedMotion="user" />
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 truncate">
                Pédologie · SoilGrids
              </h3>
            </div>
            <span className="text-[10px] font-mono text-slate-500 shrink-0">
              ISRIC {soilgrids.depth_label}
            </span>
          </div>
          {soilBody}
        </div>

        <div className="orbis-section p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MorphIcon icon={Mountain} size={13} className="text-rose-400 shrink-0" reducedMotion="user" />
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 truncate">
                Géologie &amp; Sismicité · USGS
              </h3>
            </div>
            <span className="text-[10px] font-mono text-slate-500 shrink-0">
              Rayon {usgs_seismic.radius_km} km
            </span>
          </div>
          {usgsBody}
        </div>

        <div className="orbis-section p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MorphIcon icon={Sprout} size={13} className="text-emerald-400 shrink-0" reducedMotion="user" />
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 truncate">
                Biodiversité · GBIF
              </h3>
            </div>
            {gbif_biodiversity.status === 'live' && (
              <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                {formatCount(gbif_biodiversity.total_occurrences)} obs.
              </span>
            )}
          </div>
          {gbifBody}
        </div>

        <div className="orbis-section p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MorphIcon icon={Satellite} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 truncate">
                ESA Copernicus Data Space
              </h3>
            </div>
            <span className="text-[10px] font-mono text-slate-500 shrink-0">STAC / OData</span>
          </div>
          {copernicusBody}
        </div>
      </div>
    );
  }
);
