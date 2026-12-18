import DOMPurify from 'dompurify';
import type { VectorDiagramDocument, VectorDiagramLayer } from '../types';

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toggleVectorLayerVisibility(
  layers: VectorDiagramLayer[],
  layerId: string
): VectorDiagramLayer[] {
  return layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l));
}

export function moveVectorLayer(
  layers: VectorDiagramLayer[],
  layerId: string,
  direction: 'up' | 'down'
): VectorDiagramLayer[] {
  const idx = layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return layers;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= layers.length) return layers;
  const copy = [...layers];
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  return copy;
}

export function updateVectorLayerColor(
  layers: VectorDiagramLayer[],
  layerId: string,
  color: string
): VectorDiagramLayer[] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : null;
  if (!clean) return layers;
  return layers.map((l) => (l.id === layerId ? { ...l, color: clean } : l));
}

export function updateVectorLabelText(
  layers: VectorDiagramLayer[],
  layerId: string,
  labelId: string,
  nextText: string
): VectorDiagramLayer[] {
  const safe = nextText.replace(/[<>]/g, '').slice(0, 80);
  return layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    return {
      ...layer,
      labels: layer.labels.map((lbl) => (lbl.id === labelId ? { ...lbl, text: safe } : lbl)),
    };
  });
}

export function serializeVectorDiagramToSvg(
  doc: Pick<VectorDiagramDocument, 'title' | 'width' | 'height' | 'layers'>
): string {
  const groups = doc.layers
    .filter((l) => l.visible)
    .map((layer) => {
      const safeOpacity = Number.isFinite(layer.opacity)
        ? Math.max(0.05, Math.min(1, layer.opacity))
        : 1;
      const labelsSvg = layer.labels
        .map(
          (lbl) =>
            `<text data-label-id="${escapeXml(lbl.id)}" x="${lbl.x}" y="${lbl.y}" fill="${escapeXml(
              lbl.color || '#f8fafc'
            )}" font-size="${lbl.fontSize || 13}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600">${escapeXml(
              lbl.text
            )}</text>`
        )
        .join('');
      return `<g data-layer-id="${escapeXml(layer.id)}" data-layer-name="${escapeXml(
        layer.name
      )}" opacity="${safeOpacity}" style="color:${escapeXml(layer.color)}">${
        layer.elementsSvg
      }${labelsSvg}</g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}" width="100%" height="100%" role="img" aria-label="${escapeXml(
    doc.title
  )}">
<rect width="${doc.width}" height="${doc.height}" rx="16" fill="#070d1a"/>
${groups}
</svg>`;
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  if (typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    return DOMPurify.sanitize(rawSvg, {
      USE_PROFILES: { svg: true },
      ADD_ATTR: ['data-layer-id', 'data-layer-name', 'data-label-id', 'style'],
    });
  }
  return (rawSvg || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*(['"])[\s\S]*?\1/gi, '');
}
