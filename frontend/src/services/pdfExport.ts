import { jsPDF } from 'jspdf';
import { AnalysisResponse } from '../types';

/**
 * Replaces characters outside Latin-1 with clean ASCII equivalents so jsPDF's
 * built-in Helvetica font renders French text without garbled glyphs.
 */
function pdfSafe(text: string): string {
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

function slugifyFileName(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || 'zone'
  );
}

export function exportHydricAnalysisPdf(data: AnalysisResponse): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const { location, risk, nasa_power, weathernext, gemma_advisor } = data;
  const nowStr = new Date().toLocaleString('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // --- HEADER BANNER ---
  doc.setFillColor(8, 13, 24);
  doc.rect(0, 0, pageW, 34, 'F');
  doc.setFillColor(56, 189, 248);
  doc.rect(0, 34, pageW, 1.2, 'F');

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('AQUA-PULSE | INTELLIGENCE HYDRIQUE SATELLITAIRE', margin, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(pdfSafe(`Rapport Synthétique : ${location.name}`), margin, 19.5, {
    maxWidth: contentW - 36,
  });

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const elev = weathernext.elevation_m !== null ? `${weathernext.elevation_m} m` : 'N/A';
  doc.text(
    pdfSafe(
      `Coords: ${location.latitude.toFixed(4)}°, ${location.longitude.toFixed(4)}°  |  Alt: ${elev}  |  Rayon ROI: ${(location.radius_m / 1000).toFixed(1)} km  |  Généré le ${nowStr}`
    ),
    margin,
    28.5
  );

  let y = 42;

  // --- 1. HYDRIC RISK & KPI SUMMARY ---
  const riskColor: [number, number, number] =
    risk.level === 'CRITICAL'
      ? [225, 29, 72]
      : risk.level === 'HIGH'
      ? [217, 119, 6]
      : risk.level === 'MODERATE'
      ? [202, 138, 4]
      : [16, 185, 129];

  // Risk badge card (left)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, 52, 26, 2.5, 2.5, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('INDICE DE STRESS HYDRIQUE', margin + 4, y + 6);

  doc.setTextColor(...riskColor);
  doc.setFontSize(22);
  doc.text(`${risk.score}`, margin + 4, y + 16.5);
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(10);
  doc.text('/ 100', margin + 22, y + 16.5);

  doc.setTextColor(...riskColor);
  doc.setFontSize(8);
  doc.text(pdfSafe(risk.label), margin + 4, y + 22.8, { maxWidth: 44 });

  // 4 KPI tiles (right)
  const kpiStartX = margin + 56;
  const kpiW = (contentW - 56 - 6) / 2;
  const kpis = [
    {
      label: 'BILAN EAU 7J (P - ET0)',
      value: `${weathernext.summary.net_water_balance_7d_mm > 0 ? '+' : ''}${weathernext.summary.net_water_balance_7d_mm} mm`,
      sub: `Pluie ${weathernext.summary.total_precip_7d_mm} mm | ET0 ${weathernext.summary.total_et0_7d_mm} mm`,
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
      value: `${weathernext.summary.max_temp_7d_c ?? '-'} °C`,
      sub: `Pic 30j NASA : ${nasa_power.summary.peak_temp_max_c ?? '-'} °C`,
    },
    {
      label: 'PLUIE CUMULÉE 30J',
      value: `${nasa_power.summary.total_precip_30d_mm} mm`,
      sub: `Vent max 7j : ${weathernext.summary.max_wind_7d_kmh ?? '-'} km/h`,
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
    doc.setFontSize(6.5);
    doc.text(pdfSafe(k.sub), kx + kpiW - 3, ky + 8.5, { align: 'right', maxWidth: kpiW * 0.56 });
  });

  y += 33;

  // --- 2. RISK FACTOR BREAKDOWN ---
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(pdfSafe('1. Décomposition Scientifique du Risque Hydrique'), margin, y);
  y += 4.5;

  risk.factors.forEach((f) => {
    const pct = Math.min(1, f.contribution / f.max);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafe(f.name), margin, y + 3);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(`${f.value} (${f.contribution}/${f.max})`), pageW - margin, y + 3, {
      align: 'right',
    });

    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin, y + 4.5, contentW, 2.2, 1, 1, 'F');
    doc.setFillColor(14, 165, 233);
    doc.roundedRect(margin, y + 4.5, Math.max(2, contentW * pct), 2.2, 1, 1, 'F');
    y += 9.5;
  });

  y += 3;

  // --- 3. 30-DAY HISTORICAL SMAP SOIL MOISTURE CHART ---
  const soilSeries = nasa_power.series.filter(
    (p) => p.soil_wetness_top !== null || p.soil_wetness_root !== null
  );

  if (soilSeries.length > 1) {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(
      pdfSafe(
        `2. Évolution Historique du Sol SMAP / NASA POWER (${nasa_power.window.start} -> ${nasa_power.window.end})`
      ),
      margin,
      y
    );
    y += 4;

    const chartH = 30;
    const chartX = margin + 9;
    const chartW = contentW - 11;
    const chartY = y + 2;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, chartH + 8, 2, 2, 'FD');

    // Horizontal grid lines (0%, 50%, 100%)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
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

    plotSeries((p) => p.soil_wetness_top, [14, 165, 233]); // Surface SMAP
    plotSeries((p) => p.soil_wetness_root, [16, 185, 129]); // Root Zone

    // Legend row inside chart box
    const legY = chartY + chartH + 4;
    doc.setFillColor(14, 165, 233);
    doc.rect(chartX, legY - 2, 4, 1.5, 'F');
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(7);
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

    y += chartH + 14;
  }

  // --- 4. 7-DAY WEATHERNEXT TABLE ---
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(pdfSafe('3. Prévisions Agro-Hydrologiques WeatherNext (7 jours)'), margin, y);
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
  doc.rect(margin, y, contentW, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  cols.forEach((c) => doc.text(c.title, c.x, y + 4.4, { align: c.align }));
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  weathernext.series.forEach((d, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, 5.8, 'F');
    }
    doc.setTextColor(30, 41, 59);
    doc.text(d.date, cols[0].x, y + 4);
    doc.text(
      pdfSafe(`${d.temp_min_c ?? '-'}° / ${d.temp_max_c ?? '-'}°C`),
      cols[1].x,
      y + 4,
      { align: 'center' }
    );
    doc.text(`${d.precip_mm} mm`, cols[2].x, y + 4, { align: 'right' });
    doc.text(`${d.et0_mm} mm`, cols[3].x, y + 4, { align: 'right' });

    if (d.water_balance_mm < -3) doc.setTextColor(225, 29, 72);
    else doc.setTextColor(16, 185, 129);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `${d.water_balance_mm > 0 ? '+' : ''}${d.water_balance_mm} mm`,
      cols[4].x,
      y + 4,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`${d.wind_max_kmh ?? '-'} km/h`, cols[5].x, y + 4, { align: 'right' });
    y += 5.8;
  });

  y += 6;

  // --- 5. GEMMA 3 / SCIENTIFIC FIELD BRIEF ---
  if (y > pageH - 42) {
    doc.addPage();
    y = 18;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(pdfSafe("4. Synthèse & Plan d'Action Terrain"), margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(pdfSafe(gemma_advisor.engine), pageW - margin, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  const briefLines = doc.splitTextToSize(pdfSafe(gemma_advisor.brief), contentW - 6) as string[];
  const boxHeight = Math.min(pageH - y - 16, briefLines.length * 4.1 + 6);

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
    textY += 4.1;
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
      pdfSafe('AQUA-PULSE | Sources : NASA POWER, NASA GIBS SMAP L4, Open-Meteo/WeatherNext, Sentinel-2, Gemma 3'),
      margin,
      pageH - 6.5
    );
    doc.text(`Page ${p}/${totalPages}`, pageW - margin, pageH - 6.5, { align: 'right' });
  }

  const dateTag = new Date().toISOString().slice(0, 10);
  doc.save(`AQUA-PULSE_${slugifyFileName(location.name)}_${dateTag}.pdf`);
}
