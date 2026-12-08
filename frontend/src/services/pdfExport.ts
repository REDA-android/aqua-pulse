import { jsPDF } from 'jspdf';
import type { AnalysisResponse, LiveSpectralTile } from '../types';
import { buildSpectralTimeSeries } from '../utils/spectralTimeSeries';
import { getSpectralLegendSpec, recommendSpectralIndex, SpectralScope } from '../utils/spectralAdvisor';
import { APP_BRAND, buildPdfReportFilename } from '../config/brand';

export interface PdfReportOptions {
  activeSpectralIndex?: string;
  spectralTile?: LiveSpectralTile | null;
  compareMode?: boolean;
  compareRightIndex?: string;
  compareRightTile?: LiveSpectralTile | null;
  spectralScope?: SpectralScope;
}

/**
 * Replaces characters outside Latin-1 with clean ASCII equivalents so jsPDF's
 * built-in Helvetica font renders French text without garbled glyphs.
 */
export function pdfSafe(text: string): string {
  return text
    .replace(/→/g, '->')
    .replace(/—|–/g, '-')
    .replace(/−/g, '-')
    .replace(/·/g, '|')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...');
}

/**
 * Renders the crisp TERRA-PULSE app icon (sky-to-emerald gradient badge + planetary orbital emblem)
 * onto an offscreen canvas so jsPDF embeds the authentic brand logo in the report header.
 */
export function createTerraPulseLogoPngDataUrl(): string | null {
  if (typeof document === 'undefined') return null;
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Rounded gradient square (#38bdf8 -> #34d399, matching app header badge)
  const r = 42;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(size - r, 0);
  ctx.quadraticCurveTo(size, 0, size, r);
  ctx.lineTo(size, size - r);
  ctx.quadraticCurveTo(size, size, size - r, size);
  ctx.lineTo(r, size);
  ctx.quadraticCurveTo(0, size, 0, size - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(1, '#34d399');
  ctx.fillStyle = grad;
  ctx.fill();

  // Inner deep-navy planetary globe (#080d18)
  ctx.fillStyle = '#080d18';
  ctx.beginPath();
  ctx.arc(96, 96, 52, 0, Math.PI * 2);
  ctx.fill();

  // Meridians & equator lines
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.ellipse(96, 96, 24, 50, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(46, 96);
  ctx.lineTo(146, 96);
  ctx.stroke();

  // Tilted orbital satellite ring
  ctx.save();
  ctx.translate(96, 96);
  ctx.rotate(-0.36);
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(0, 0, 74, 26, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Spectral pulse center node
  ctx.fillStyle = '#34d399';
  ctx.beginPath();
  ctx.arc(96, 96, 11, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/png');
}

export function buildHydricPdfDocument(
  data: AnalysisResponse,
  options: PdfReportOptions = {}
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const { location, risk, nasa_power, weathernext, gemma_advisor, earth_science } = data;
  const activeSpectralIndex = (
    options.activeSpectralIndex ||
    location.spectral_index ||
    'NDWI'
  ).toUpperCase();
  const spectralTile = options.spectralTile ?? null;
  const suggestion = recommendSpectralIndex(data);
  const legendSpec = getSpectralLegendSpec(activeSpectralIndex, spectralTile);
  const spectralSeries = buildSpectralTimeSeries(
    nasa_power,
    activeSpectralIndex
  );
  const activeThreshold = location.threshold ?? 0.05;

  const nowStr = new Date().toLocaleString('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // --- HEADER BANNER WITH APP LOGO ---
  doc.setFillColor(8, 13, 24);
  doc.rect(0, 0, pageW, 36, 'F');
  doc.setFillColor(56, 189, 248);
  doc.rect(0, 36, pageW, 1.2, 'F');

  const logoPng = createTerraPulseLogoPngDataUrl();
  const textStartX = logoPng ? margin + 17 : margin;
  if (logoPng) {
    doc.addImage(logoPng, 'PNG', margin, 8, 13.5, 13.5);
  } else {
    doc.setFillColor(56, 189, 248);
    doc.roundedRect(margin, 8, 13.5, 13.5, 3, 3, 'F');
    doc.setTextColor(8, 13, 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(APP_BRAND.initials, margin + 6.75, 16.5, { align: 'center' });
  }

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(APP_BRAND.pdfHeaderLine, textStartX, 11.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text(pdfSafe(`Rapport : ${location.name}`), textStartX, 19.5, {
    maxWidth: contentW - (textStartX - margin),
  });

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const elev = weathernext.elevation_m !== null ? `${weathernext.elevation_m} m` : 'N/A';
  doc.text(
    pdfSafe(
      `Coords: ${location.latitude.toFixed(4)}°, ${location.longitude.toFixed(4)}°  |  Alt: ${elev}  |  Rayon ROI: ${(location.radius_m / 1000).toFixed(1)} km  |  Généré le ${nowStr}`
    ),
    margin,
    30.5
  );

  let y = 43;

  // --- 1. HYDRIC RISK & KPI SUMMARY ---
  const riskColor: [number, number, number] =
    risk.level === 'CRITICAL'
      ? [225, 29, 72]
      : risk.level === 'HIGH'
      ? [217, 119, 6]
      : risk.level === 'MODERATE'
      ? [202, 138, 4]
      : [16, 185, 129];

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, 52, 26, 2.5, 2.5, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('INDICE DE STRESS HYDRIQUE', margin + 4, y + 6);

  doc.setTextColor(...riskColor);
  doc.setFontSize(22);
  doc.text(`${risk.score}`, margin + 4, y + 16.5);
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(10);
  doc.text('/ 100', margin + 22, y + 16.5);

  doc.setTextColor(...riskColor);
  doc.setFontSize(7.8);
  doc.text(pdfSafe(risk.label), margin + 4, y + 22.8, { maxWidth: 44 });

  const kpiStartX = margin + 56;
  const kpiW = (contentW - 56 - 6) / 2;
  const wxUnavailable = Boolean(weathernext.degraded && weathernext.series.length === 0);
  const kpis = [
    {
      label: 'BILAN EAU 7J (P - ET0)',
      value: wxUnavailable
        ? 'N/A'
        : `${weathernext.summary.net_water_balance_7d_mm > 0 ? '+' : ''}${weathernext.summary.net_water_balance_7d_mm} mm`,
      sub: wxUnavailable
        ? 'Prévisions Open-Meteo indisponibles'
        : `Pluie ${weathernext.summary.total_precip_7d_mm} mm | ET0 ${weathernext.summary.total_et0_7d_mm} mm`,
    },
    {
      label: 'SOL SMAP / RACINAIRE (30J)',
      value:
        nasa_power.summary.latest_soil_wetness_root !== null
          ? `${Math.round(nasa_power.summary.latest_soil_wetness_root * 100)}% rac.`
          : 'N/A',
      sub:
        nasa_power.summary.mean_soil_wetness_top !== null
          ? `Surface SMAP moy. : ${Math.round(nasa_power.summary.mean_soil_wetness_top * 100)}%`
          : 'NASA POWER GWETTOP/ROOT',
    },
    {
      label: 'PIC THERMIQUE 7J',
      value: !wxUnavailable && weathernext.summary.max_temp_7d_c !== null ? `${weathernext.summary.max_temp_7d_c} °C` : 'N/A',
      sub: `Pic 30j NASA : ${nasa_power.summary.peak_temp_max_c ?? '-'} °C`,
    },
    {
      label: 'PLUIE CUMULÉE 30J',
      value: `${nasa_power.summary.total_precip_30d_mm} mm`,
      sub: !wxUnavailable && weathernext.summary.max_wind_7d_kmh !== null ? `Vent max 7j : ${weathernext.summary.max_wind_7d_kmh} km/h` : 'Vent 7j : N/A',
    },
  ];

  kpis.forEach((k, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = kpiStartX + col * (kpiW + 6);
    const ky = y + row * 14;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(kx, ky, kpiW, 12, 2, 2, 'FD');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(pdfSafe(k.label), kx + 3, ky + 4);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9.5);
    doc.text(pdfSafe(k.value), kx + 3, ky + 8.5);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.text(pdfSafe(k.sub), kx + kpiW - 3, ky + 8.5, { align: 'right', maxWidth: kpiW * 0.56 });
  });

  y += 31;

  // --- 2. ACTIVE SPECTRAL INDICES & TERRAIN ADVISOR ---
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(pdfSafe('1. Indices Spectraux Actifs & Couverture Sentinel-2'), margin, y);
  y += 3.5;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, 20, 2, 2, 'FD');

  const scopeLabel = options.spectralScope === 'zone' ? 'Zone sélectionnée' : 'Carte complète';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(2, 132, 199);
  doc.text(
    pdfSafe(`Indice Principal : ${activeSpectralIndex} (${legendSpec.title})`),
    margin + 3.5,
    y + 5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(51, 65, 85);
  const exprText = spectralTile?.s2_expression
    ? `Formule S2 : ${spectralTile.s2_expression}  |  Scène : ${spectralTile.scene_date} (${spectralTile.cloud_cover_pct}% nuages)`
    : `Plage : ${legendSpec.fullRange} (fenêtre ${legendSpec.displayRange})  |  Périmètre : ${scopeLabel}`;
  doc.text(pdfSafe(exprText), margin + 3.5, y + 10.2, { maxWidth: contentW - 7 });

  const compareLine =
    options.compareMode && options.compareRightIndex
      ? `Comparaison Split active : ${activeSpectralIndex} vs ${options.compareRightIndex}  |  `
      : '';
  doc.setTextColor(71, 85, 105);
  doc.text(
    pdfSafe(
      `${compareLine}Suggestion terrain : ${suggestion.index} (${suggestion.terrainType}) | Alt. ${suggestion.secondaryIndex}`
    ),
    margin + 3.5,
    y + 15.6,
    { maxWidth: contentW - 7 }
  );

  y += 25;

  // --- 3. CURRENT ACTIVE SPECTRAL TREND CHART (30 DAYS) ---
  if (spectralSeries) {
    const deltaStr =
      spectralSeries.stats.delta !== null
        ? ` | Delta ${spectralSeries.stats.delta >= 0 ? '+' : ''}${spectralSeries.stats.delta}`
        : '';
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      pdfSafe(
        `2. Tendance Spectrale 30j (${activeSpectralIndex} : Min ${spectralSeries.stats.min} | Moy ${spectralSeries.stats.mean} | Max ${spectralSeries.stats.max}${deltaStr})`
      ),
      margin,
      y
    );
    y += 3.5;

    const sChartH = 25;
    const sChartX = margin + 11;
    const sChartW = contentW - 14;
    const sChartY = y + 2;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, sChartH + 7, 2, 2, 'FD');

    const [yMin, yMax] = spectralSeries.yDomain;
    const ySpan = Math.max(0.05, yMax - yMin);
    const toY = (v: number) =>
      sChartY + sChartH - 2 - ((v - yMin) / ySpan) * (sChartH - 4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    [yMax, (yMax + yMin) / 2, yMin].forEach((tick) => {
      const gy = toY(tick);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(sChartX, gy, sChartX + sChartW, gy);
      doc.text(tick.toFixed(2), margin + 1.5, gy + 1.1);
    });

    if (activeThreshold >= yMin && activeThreshold <= yMax) {
      const ty = toY(activeThreshold);
      doc.setDrawColor(245, 158, 11);
      doc.setLineWidth(0.35);
      doc.line(sChartX, ty, sChartX + sChartW, ty);
    }

    doc.setDrawColor(2, 132, 199);
    doc.setLineWidth(0.7);
    let prevPt: { x: number; y: number } | null = null;
    spectralSeries.points.forEach((pt, idx) => {
      const px = sChartX + (idx / Math.max(1, spectralSeries.points.length - 1)) * sChartW;
      const py = toY(pt.indexValue);
      if (prevPt) {
        doc.line(prevPt.x, prevPt.y, px, py);
      }
      prevPt = { x: px, y: py };
    });

    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`${spectralSeries.points[0].date} -> ${spectralSeries.points[spectralSeries.points.length - 1].date}`),
      sChartX + sChartW,
      sChartY + sChartH + 3.2,
      { align: 'right' }
    );
    doc.setTextColor(2, 132, 199);
    doc.text(
      pdfSafe(`Courbe ${activeSpectralIndex} estimée NASA POWER (seuil ${activeThreshold})`),
      sChartX,
      sChartY + sChartH + 3.2
    );

    y += sChartH + 12;
  }

  // --- 4. 30-DAY HISTORICAL SMAP SOIL MOISTURE CHART ---
  const soilSeries = nasa_power.series.filter(
    (p) => p.soil_wetness_top !== null || p.soil_wetness_root !== null
  );

  if (soilSeries.length > 1) {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      pdfSafe(
        `3. Historique Humidité du Sol NASA POWER (${nasa_power.window.start} -> ${nasa_power.window.end})`
      ),
      margin,
      y
    );
    y += 3.5;

    const chartH = 26;
    const chartX = margin + 9;
    const chartW = contentW - 11;
    const chartY = y + 2;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, chartH + 8, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(100, 116, 139);
    [1, 0.5, 0].forEach((level) => {
      const gy = chartY + chartH - level * (chartH - 4) - 2;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(chartX, gy, chartX + chartW, gy);
      doc.text(`${Math.round(level * 100)}%`, margin + 1.5, gy + 1.2);
    });

    const plotSeries = (
      extractor: (p: (typeof soilSeries)[number]) => number | null,
      color: [number, number, number]
    ) => {
      doc.setDrawColor(...color);
      doc.setLineWidth(0.65);
      let prev: { x: number; y: number } | null = null;
      soilSeries.forEach((pt, idx) => {
        const val = extractor(pt);
        if (val === null) {
          prev = null;
          return;
        }
        const px = chartX + (idx / (soilSeries.length - 1)) * chartW;
        const py = chartY + chartH - 2 - Math.max(0, Math.min(1, val)) * (chartH - 4);
        if (prev) {
          doc.line(prev.x, prev.y, px, py);
        }
        prev = { x: px, y: py };
      });
    };

    plotSeries((p) => p.soil_wetness_top, [14, 165, 233]);
    plotSeries((p) => p.soil_wetness_root, [16, 185, 129]);

    const legY = chartY + chartH + 4;
    doc.setFillColor(14, 165, 233);
    doc.rect(chartX, legY - 2, 4, 1.5, 'F');
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(6.8);
    doc.text('Surface SMAP (0-5 cm)', chartX + 5.5, legY - 0.5);

    doc.setFillColor(16, 185, 129);
    doc.rect(chartX + 42, legY - 2, 4, 1.5, 'F');
    doc.text('Zone Racinaire (0-100 cm)', chartX + 47.5, legY - 0.5);

    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`${soilSeries[0].date} -> ${soilSeries[soilSeries.length - 1].date}`),
      chartX + chartW,
      legY - 0.5,
      { align: 'right' }
    );

    y += chartH + 13;
  }

  // --- 5. RISK FACTOR BREAKDOWN ---
  if (y > pageH - 55) {
    doc.addPage();
    y = 18;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(pdfSafe('4. Décomposition Scientifique du Risque Hydrique'), margin, y);
  y += 4;

  risk.factors.forEach((f) => {
    const pct = Math.min(1, f.contribution / f.max);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafe(f.name), margin, y + 3);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(`${f.value} (${f.contribution}/${f.max})`), pageW - margin, y + 3, {
      align: 'right',
    });

    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin, y + 4.3, contentW, 2, 1, 1, 'F');
    doc.setFillColor(14, 165, 233);
    doc.roundedRect(margin, y + 4.3, Math.max(2, contentW * pct), 2, 1, 1, 'F');
    y += 8.8;
  });

  y += 3;

  // --- 6. 7-DAY WEATHERNEXT TABLE ---
  if (y > pageH - 60) {
    doc.addPage();
    y = 18;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(pdfSafe('5. Prévisions Agro-Hydrologiques WeatherNext (7 jours)'), margin, y);
  y += 4;

  const cols = [
    { title: 'Date', x: margin + 2, align: 'left' as const },
    { title: 'Min / Max', x: margin + 45, align: 'center' as const },
    { title: 'Pluie', x: margin + 84, align: 'right' as const },
    { title: 'ET0', x: margin + 114, align: 'right' as const },
    { title: 'Bilan Net', x: margin + 146, align: 'right' as const },
    { title: 'Vent Max', x: pageW - margin - 2, align: 'right' as const },
  ];

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentW, 6.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(51, 65, 85);
  cols.forEach((c) => doc.text(c.title, c.x, y + 4.2, { align: c.align }));
  y += 6.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  weathernext.series.forEach((d, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, 5.5, 'F');
    }
    doc.setTextColor(30, 41, 59);
    doc.text(d.date, cols[0].x, y + 3.8);
    doc.text(
      pdfSafe(`${d.temp_min_c ?? '-'}° / ${d.temp_max_c ?? '-'}°C`),
      cols[1].x,
      y + 3.8,
      { align: 'center' }
    );
    doc.text(`${d.precip_mm} mm`, cols[2].x, y + 3.8, { align: 'right' });
    doc.text(`${d.et0_mm} mm`, cols[3].x, y + 3.8, { align: 'right' });

    if (d.water_balance_mm < -3) doc.setTextColor(225, 29, 72);
    else doc.setTextColor(16, 185, 129);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `${d.water_balance_mm > 0 ? '+' : ''}${d.water_balance_mm} mm`,
      cols[4].x,
      y + 3.8,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`${d.wind_max_kmh ?? '-'} km/h`, cols[5].x, y + 3.8, { align: 'right' });
    y += 5.5;
  });

  y += 5;

  // --- 7. EARTH SCIENCE PROFILE SUMMARY (IF AVAILABLE) ---
  if (earth_science) {
    if (y > pageH - 42) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(pdfSafe('6. Données Sciences de la Terre (SoilGrids, USGS, GBIF, Copernicus)'), margin, y);
    y += 4;

    const soilSummary =
      earth_science.soilgrids.status === 'live'
        ? `Pédologie (${earth_science.soilgrids.texture_class ?? 'Sol'}): pH ${earth_science.soilgrids.ph_h2o ?? '-'} | Argile ${earth_science.soilgrids.clay_pct ?? '-'}% | Sable ${earth_science.soilgrids.sand_pct ?? '-'}% | Carbone ${earth_science.soilgrids.organic_carbon_g_kg ?? '-'} g/kg`
        : 'Pédologie SoilGrids: indisponible pour ce point';
    const bioSummary =
      earth_science.gbif_biodiversity.status === 'live'
        ? `Biodiversité GBIF: ${earth_science.gbif_biodiversity.total_occurrences} obs. (${earth_science.gbif_biodiversity.distinct_species_sampled} espèces) | Séismes USGS (30j): ${earth_science.usgs_seismic.event_count}`
        : `Séismes USGS (30j): ${earth_science.usgs_seismic.event_count}`;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, 13, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafe(soilSummary), margin + 3, y + 4.8, { maxWidth: contentW - 6 });
    doc.text(pdfSafe(bioSummary), margin + 3, y + 10.2, { maxWidth: contentW - 6 });
    y += 17;
  }

  // --- 8. GEMMA / SCIENTIFIC FIELD BRIEF ---
  if (y > pageH - 42) {
    doc.addPage();
    y = 18;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(pdfSafe("Synthèse & Plan d'Action Terrain"), margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(pdfSafe(gemma_advisor.engine), pageW - margin, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  const briefLines = doc.splitTextToSize(pdfSafe(gemma_advisor.brief), contentW - 6) as string[];
  const boxHeight = Math.min(pageH - y - 16, briefLines.length * 4.0 + 6);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y - 1, contentW, Math.max(18, boxHeight), 2, 2, 'FD');

  let textY = y + 3.5;
  for (const line of briefLines) {
    if (textY > pageH - 16) {
      doc.addPage();
      textY = 18;
    }
    doc.text(line, margin + 3, textY);
    textY += 4.0;
  }

  // --- FOOTER ON ALL PAGES ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 11, pageW - margin, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      pdfSafe(APP_BRAND.pdfFooterSources),
      margin,
      pageH - 6.5
    );
    doc.text(`Page ${p}/${totalPages}`, pageW - margin, pageH - 6.5, { align: 'right' });
  }

  return doc;
}

export function exportHydricAnalysisPdf(
  data: AnalysisResponse,
  options: PdfReportOptions = {}
): void {
  const doc = buildHydricPdfDocument(data, options);
  const dateTag = new Date().toISOString().slice(0, 10);
  doc.save(buildPdfReportFilename(data.location.name, dateTag));
}
