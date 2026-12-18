export type AgentBasemapId = 'apple4k' | 'sentinel2' | 'esri' | 'dark' | 'osm' | 'google';
export type AgentViewMode = '2d' | '3d';
export type AgentStudioTab =
  | 'telemetry'
  | 'satellite'
  | 'monitoring'
  | 'catalog'
  | 'lab'
  | 'assistant';

export type AgentUiAction =
  | {
      id: string;
      createdAt: number;
      type: 'fly_to';
      latitude: number;
      longitude: number;
      placeName?: string;
      analyze?: boolean;
    }
  | {
      id: string;
      createdAt: number;
      type: 'apply_spectral_index';
      index: string;
      scope?: 'map' | 'zone';
    }
  | {
      id: string;
      createdAt: number;
      type: 'set_basemap';
      basemap: AgentBasemapId;
    }
  | {
      id: string;
      createdAt: number;
      type: 'set_view_mode';
      viewMode: AgentViewMode;
    }
  | {
      id: string;
      createdAt: number;
      type: 'open_tab';
      tab: AgentStudioTab;
    }
  | {
      id: string;
      createdAt: number;
      type: 'reset_zone';
    };

export interface AgentAppStateSnapshot {
  sessionId: string;
  updatedAt: number;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  mapCenter: { lat: number; lon: number } | null;
  basemap: AgentBasemapId;
  viewMode: AgentViewMode;
  activeSpectralIndex: string;
  overlayMode: string;
  activeTab: AgentStudioTab;
  placeName?: string;
  riskScore?: number | null;
  riskLevel?: string | null;
  riskLabel?: string | null;
  aoiName?: string | null;
  aoiAreaKm2?: number | null;
}

export interface AgentToolStep {
  id: string;
  tool: string;
  status: 'completed' | 'error';
  summary: string;
  durationMs: number;
}

const VALID_BASEMAPS: ReadonlySet<string> = new Set([
  'apple4k',
  'sentinel2',
  'esri',
  'dark',
  'osm',
  'google',
]);

const VALID_TABS: ReadonlySet<string> = new Set([
  'telemetry',
  'satellite',
  'monitoring',
  'catalog',
  'lab',
  'assistant',
]);

const MAX_SESSIONS = 80;
const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_ACTIONS_PER_SESSION = 25;

const stateStore = new Map<string, AgentAppStateSnapshot>();
const actionQueueStore = new Map<string, AgentUiAction[]>();
let latestSessionId = 'default';
let actionSeq = 0;

export function normalizeAgentSessionId(raw: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'default';
}

function makeActionId(): string {
  actionSeq += 1;
  return `act_${Date.now()}_${actionSeq}`;
}

function pruneExpiredSessions(now = Date.now()): void {
  for (const [key, state] of stateStore.entries()) {
    if (now - state.updatedAt > SESSION_TTL_MS) {
      stateStore.delete(key);
      actionQueueStore.delete(key);
    }
  }
  while (stateStore.size > MAX_SESSIONS) {
    const oldestKey = stateStore.keys().next().value;
    if (!oldestKey) break;
    stateStore.delete(oldestKey);
    actionQueueStore.delete(oldestKey);
  }
}

export function validateAndBuildAction(raw: unknown): AgentUiAction {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Action payload must be an object.');
  }
  const rec = raw as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type.trim() : '';
  const createdAt = Date.now();
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 48) : makeActionId();

  if (type === 'fly_to') {
    const lat = Number(rec.latitude);
    const lon = Number(rec.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new Error('Invalid fly_to latitude (-90..90).');
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error('Invalid fly_to longitude (-180..180).');
    }
    const placeName =
      typeof rec.placeName === 'string' && rec.placeName.trim()
        ? rec.placeName.trim().slice(0, 120)
        : undefined;
    return {
      id,
      createdAt,
      type: 'fly_to',
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lon.toFixed(6)),
      placeName,
      analyze: rec.analyze === undefined ? true : Boolean(rec.analyze),
    };
  }

  if (type === 'apply_spectral_index') {
    const idx = typeof rec.index === 'string' ? rec.index.trim().toUpperCase() : '';
    if (!/^[A-Z0-9_-]{2,20}$/.test(idx)) {
      throw new Error('Invalid spectral index code (2-20 alphanumeric chars).');
    }
    const scope = rec.scope === 'zone' ? 'zone' : 'map';
    return {
      id,
      createdAt,
      type: 'apply_spectral_index',
      index: idx,
      scope,
    };
  }

  if (type === 'set_basemap') {
    const basemap = typeof rec.basemap === 'string' ? rec.basemap.trim().toLowerCase() : '';
    if (!VALID_BASEMAPS.has(basemap)) {
      throw new Error(`Unsupported basemap '${basemap}'.`);
    }
    return {
      id,
      createdAt,
      type: 'set_basemap',
      basemap: basemap as AgentBasemapId,
    };
  }

  if (type === 'set_view_mode') {
    const mode = typeof rec.viewMode === 'string' ? rec.viewMode.trim().toLowerCase() : '';
    if (mode !== '2d' && mode !== '3d') {
      throw new Error("set_view_mode requires '2d' or '3d'.");
    }
    return {
      id,
      createdAt,
      type: 'set_view_mode',
      viewMode: mode,
    };
  }

  if (type === 'open_tab') {
    const tab = typeof rec.tab === 'string' ? rec.tab.trim().toLowerCase() : '';
    if (!VALID_TABS.has(tab)) {
      throw new Error(`Unsupported tab '${tab}'.`);
    }
    return {
      id,
      createdAt,
      type: 'open_tab',
      tab: tab as AgentStudioTab,
    };
  }

  if (type === 'reset_zone') {
    return {
      id,
      createdAt,
      type: 'reset_zone',
    };
  }

  throw new Error(`Unsupported UI action type '${type}'.`);
}

function parseFiniteCoord(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

export function sanitizeAgentState(raw: unknown): AgentAppStateSnapshot {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const sessionId = normalizeAgentSessionId(rec.sessionId);

  let selectedCoords: AgentAppStateSnapshot['selectedCoords'] = null;
  if (rec.selectedCoords && typeof rec.selectedCoords === 'object') {
    const sc = rec.selectedCoords as Record<string, unknown>;
    const lat = parseFiniteCoord(sc.lat, -90, 90);
    const lon = parseFiniteCoord(sc.lon, -180, 180);
    if (lat !== null && lon !== null) {
      selectedCoords = {
        lat,
        lon,
        name: typeof sc.name === 'string' && sc.name.trim() ? sc.name.trim().slice(0, 120) : undefined,
      };
    }
  }

  let mapCenter: AgentAppStateSnapshot['mapCenter'] = null;
  if (rec.mapCenter && typeof rec.mapCenter === 'object') {
    const mc = rec.mapCenter as Record<string, unknown>;
    const lat = parseFiniteCoord(mc.lat, -90, 90);
    const lon = parseFiniteCoord(mc.lon, -180, 180);
    if (lat !== null && lon !== null) {
      mapCenter = { lat, lon };
    }
  }

  const rawBasemap = typeof rec.basemap === 'string' ? rec.basemap.trim().toLowerCase() : 'apple4k';
  const basemap = (VALID_BASEMAPS.has(rawBasemap) ? rawBasemap : 'apple4k') as AgentBasemapId;
  const viewMode: AgentViewMode = rec.viewMode === '3d' ? '3d' : '2d';
  const rawIdx = typeof rec.activeSpectralIndex === 'string' ? rec.activeSpectralIndex.trim().toUpperCase() : 'NDWI';
  const activeSpectralIndex = /^[A-Z0-9_-]{2,20}$/.test(rawIdx) ? rawIdx : 'NDWI';
  const overlayMode = typeof rec.overlayMode === 'string' ? rec.overlayMode.trim().slice(0, 32) : 'none';
  const rawTab = typeof rec.activeTab === 'string' ? rec.activeTab.trim().toLowerCase() : 'telemetry';
  const activeTab = (VALID_TABS.has(rawTab) ? rawTab : 'telemetry') as AgentStudioTab;

  return {
    sessionId,
    updatedAt: Date.now(),
    selectedCoords,
    mapCenter,
    basemap,
    viewMode,
    activeSpectralIndex,
    overlayMode,
    activeTab,
    placeName: typeof rec.placeName === 'string' && rec.placeName.trim() ? rec.placeName.trim().slice(0, 120) : undefined,
    riskScore: typeof rec.riskScore === 'number' && Number.isFinite(rec.riskScore) ? rec.riskScore : null,
    riskLevel: typeof rec.riskLevel === 'string' ? rec.riskLevel.slice(0, 32) : null,
    riskLabel: typeof rec.riskLabel === 'string' ? rec.riskLabel.slice(0, 120) : null,
    aoiName: typeof rec.aoiName === 'string' ? rec.aoiName.slice(0, 80) : null,
    aoiAreaKm2: typeof rec.aoiAreaKm2 === 'number' && Number.isFinite(rec.aoiAreaKm2) ? rec.aoiAreaKm2 : null,
  };
}

export function upsertAgentState(raw: unknown): AgentAppStateSnapshot {
  pruneExpiredSessions();
  const state = sanitizeAgentState(raw);
  stateStore.set(state.sessionId, state);
  latestSessionId = state.sessionId;
  return state;
}

export function getAgentState(sessionId?: unknown): AgentAppStateSnapshot | null {
  pruneExpiredSessions();
  const key = sessionId ? normalizeAgentSessionId(sessionId) : latestSessionId;
  return stateStore.get(key) ?? stateStore.get(latestSessionId) ?? null;
}

export function resolveTargetSessionId(sessionId?: unknown): string {
  const cleaned = sessionId ? normalizeAgentSessionId(sessionId) : '';
  if (cleaned && cleaned !== 'default') return cleaned;
  return latestSessionId || 'default';
}

export function enqueueAgentActions(
  sessionIdInput: unknown,
  rawActions: unknown[]
): AgentUiAction[] {
  pruneExpiredSessions();
  const sessionId = resolveTargetSessionId(sessionIdInput);
  const validated = rawActions.map((item) => validateAndBuildAction(item));
  const current = actionQueueStore.get(sessionId) ?? [];
  const merged = [...current, ...validated].slice(-MAX_PENDING_ACTIONS_PER_SESSION);
  actionQueueStore.set(sessionId, merged);
  return validated;
}

export function drainPendingActions(sessionIdInput: unknown): {
  sessionId: string;
  actions: AgentUiAction[];
} {
  pruneExpiredSessions();
  const sessionId = normalizeAgentSessionId(sessionIdInput);
  const actions = actionQueueStore.get(sessionId) ?? [];
  if (actions.length > 0) {
    actionQueueStore.delete(sessionId);
  }
  return { sessionId, actions };
}

export function clearAgentBridgeStoresForTest(): void {
  stateStore.clear();
  actionQueueStore.clear();
  latestSessionId = 'default';
  actionSeq = 0;
}

export function getOrbisAgentManifest() {
  return {
    app: 'Orbis',
    sdk: {
      cloned_repo: 'https://github.com/google-antigravity/antigravity-sdk-python.git',
      local_directory: 'antigravity-sdk-python',
      python_agent: 'agents/orbis_agent.py',
      mcp_server: 'agents/orbis_mcp_server.py',
    },
    endpoints: {
      manifest: '/api/agent/manifest',
      state: '/api/agent/state',
      actions: '/api/agent/actions',
      chat: '/api/agent/chat',
      analyze: '/api/analyze',
      earth_science: '/api/earth-science',
      spectral_catalog: '/api/catalog/indices',
      geocode: '/api/geocode',
    },
    supported_actions: [
      { type: 'fly_to', fields: ['latitude', 'longitude', 'placeName?', 'analyze?'] },
      { type: 'apply_spectral_index', fields: ['index', 'scope?'] },
      { type: 'set_basemap', values: Array.from(VALID_BASEMAPS) },
      { type: 'set_view_mode', values: ['2d', '3d'] },
      { type: 'open_tab', values: Array.from(VALID_TABS) },
      { type: 'reset_zone', fields: [] },
    ],
    active_sessions: stateStore.size,
  };
}
