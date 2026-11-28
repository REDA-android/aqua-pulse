export interface LocalGeoTarget {
  fileName: string;
  latitude: number;
  longitude: number;
}

function extractPointFromGeoJson(obj: any): { lat: number; lon: number } | null {
  if (!obj || typeof obj !== 'object') return null;

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    for (const f of obj.features) {
      const pt = extractPointFromGeoJson(f);
      if (pt) return pt;
    }
  }
  if (obj.type === 'Feature' && obj.geometry) {
    return extractPointFromGeoJson(obj.geometry);
  }
  if (obj.type === 'Point' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
    return { lon: Number(obj.coordinates[0]), lat: Number(obj.coordinates[1]) };
  }
  if (obj.type === 'Polygon' && Array.isArray(obj.coordinates?.[0])) {
    const ring: number[][] = obj.coordinates[0];
    if (ring.length > 0) {
      const lon = ring.reduce((acc, p) => acc + Number(p[0]), 0) / ring.length;
      const lat = ring.reduce((acc, p) => acc + Number(p[1]), 0) / ring.length;
      return { lat, lon };
    }
  }
  if (typeof obj.latitude === 'number' && typeof obj.longitude === 'number') {
    return { lat: obj.latitude, lon: obj.longitude };
  }
  return null;
}

/**
 * Standard Real File System Access API: window.showDirectoryPicker()
 * Scans a real local folder for GeoJSON / JSON coordinate targets.
 */
export async function pickGeoFolderNative(): Promise<LocalGeoTarget[]> {
  if (!('showDirectoryPicker' in window)) {
    throw new Error("L'API showDirectoryPicker n'est pas disponible sur ce navigateur.");
  }

  // @ts-ignore
  const dirHandle: FileSystemDirectoryHandle = await window.showDirectoryPicker({ mode: 'read' });
  const targets: LocalGeoTarget[] = [];

  // @ts-ignore
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && /\.(geojson|json)$/i.test(entry.name)) {
      const file = await entry.getFile();
      try {
        const parsed = JSON.parse(await file.text());
        const pt = extractPointFromGeoJson(parsed);
        if (pt && !Number.isNaN(pt.lat) && !Number.isNaN(pt.lon)) {
          targets.push({ fileName: entry.name, latitude: pt.lat, longitude: pt.lon });
        }
      } catch {
        // Ignore non-geo JSON files
      }
    }
  }

  return targets;
}

/**
 * Mandatory Fallback: <input type="file" webkitdirectory>
 */
export async function parseGeoFilesFallback(fileList: FileList): Promise<LocalGeoTarget[]> {
  const targets: LocalGeoTarget[] = [];
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    if (/\.(geojson|json)$/i.test(file.name)) {
      try {
        const parsed = JSON.parse(await file.text());
        const pt = extractPointFromGeoJson(parsed);
        if (pt && !Number.isNaN(pt.lat) && !Number.isNaN(pt.lon)) {
          targets.push({ fileName: file.name, latitude: pt.lat, longitude: pt.lon });
        }
      } catch {
        // Ignore non-geo JSON files
      }
    }
  }
  return targets;
}
