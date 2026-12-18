import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  UserCredential,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';
import {
  AnalysisResponse,
  AssistantMode,
  ChatMessageItem,
  ChatSessionDoc,
  CuratedItemDoc,
  CuratedKind,
  SavedAnalysisDoc,
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
} from '../types';
import {
  BLUEPRINT_LIMITS,
  sanitizeChatMode,
  sanitizeChatText,
  sanitizeCuratedItemPayload,
  sanitizeId,
  sanitizeSavedAnalysisPayload,
  sanitizeWatchedZonePayload,
  sanitizeWatchedZoneStatusUpdate,
  truncateNonEmpty,
} from './firestoreValidation';

const app = initializeApp(firebaseConfig);
export const FIREBASE_AUTH_PROJECT_ID = firebaseConfig.projectId;
const FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-aquapulse-6fbc37ed-39bb-46e8-bb42-87a148f2b6d0';
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);
// Standard Firebase sign-in (profile/email only — no restricted Earth Engine OAuth scope)
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never stored in localStorage or sessionStorage)
let cachedGeeAccessToken: string | null = null;
const geeTokenListeners = new Set<(token: string | null) => void>();

function notifyGeeTokenListeners(): void {
  for (const listener of geeTokenListeners) {
    listener(cachedGeeAccessToken);
  }
}

export function setGeeAccessToken(token: string | null): void {
  const normalized = token && token.trim() ? token.trim() : null;
  if (cachedGeeAccessToken === normalized) return;
  cachedGeeAccessToken = normalized;
  notifyGeeTokenListeners();
}

export function subscribeGeeAccessToken(listener: (token: string | null) => void): () => void {
  geeTokenListeners.add(listener);
  return () => {
    geeTokenListeners.delete(listener);
  };
}

export function cacheGeeCredentialFromResult(result: UserCredential): string | null {
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? null;
  if (accessToken) {
    setGeeAccessToken(accessToken);
  }
  return accessToken;
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    setGeeAccessToken(null);
  }
});

const CUSTOM_GEE_OAUTH_CLIENT_ID =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_GEE_OAUTH_CLIENT_ID
    ? String(import.meta.env.VITE_GEE_OAUTH_CLIENT_ID).trim()
    : '';

let gisScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services indisponible hors navigateur.'));
  }
  const win = window as Window & { google?: { accounts?: { oauth2?: unknown } } };
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (!gisScriptPromise) {
    gisScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://accounts.google.com/gsi/client"]'
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Chargement Google Identity échoué.')), {
          once: true,
        });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisScriptPromise = null;
        reject(new Error('Impossible de charger Google Identity Services.'));
      };
      document.head.appendChild(script);
    });
  }
  return gisScriptPromise;
}

async function requestGeeTokenViaCustomClientId(clientId: string): Promise<string> {
  await loadGoogleIdentityServices();
  const oauth2 = (window as any)?.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Client OAuth Google Identity Services indisponible.');
  }
  return new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/earthengine',
      prompt: 'select_account',
      callback: (response: { access_token?: string; error?: string; error_description?: string }) => {
        if (response?.error) {
          reject(
            new Error(
              response.error_description ||
                `Autorisation OAuth Earth Engine refusée (${response.error}).`
            )
          );
          return;
        }
        if (!response?.access_token) {
          reject(new Error("Aucun jeton OAuth Earth Engine renvoyé par Google."));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (err: { type?: string; message?: string }) => {
        if (err?.type === 'popup_closed') {
          reject(Object.assign(new Error('Popup OAuth fermée.'), { code: 'auth/popup-closed-by-user' }));
          return;
        }
        reject(new Error(err?.message || 'Erreur lors de la fenêtre OAuth Google Earth Engine.'));
      },
    });
    tokenClient.requestAccessToken();
  });
}

export async function signInWithGoogleEarthEngine(): Promise<{
  user: User | null;
  accessToken: string;
}> {
  if (!CUSTOM_GEE_OAUTH_CLIENT_ID) {
    throw new Error(
      'Mode public Open Data actif : aucune connexion Google Earth Engine requise.'
    );
  }
  const accessToken = await requestGeeTokenViaCustomClientId(CUSTOM_GEE_OAUTH_CLIENT_ID);
  setGeeAccessToken(accessToken);
  return { user: auth.currentUser, accessToken };
}

export function hasCustomGeeOAuthClient(): boolean {
  return Boolean(CUSTOM_GEE_OAUTH_CLIENT_ID);
}

export function getGeeAccessToken(): string | null {
  return cachedGeeAccessToken;
}

export function clearGeeAccessToken(): void {
  setGeeAccessToken(null);
}

const createdChatSessions = new Set<string>();
const knownSavedAnalysisIds = new Set<string>();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function syncUserProfile(user: User): Promise<void> {
  const uid = sanitizeId(user.uid, 'user');
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const displayName = truncateNonEmpty(
    user.displayName || user.email?.split('@')[0],
    BLUEPRINT_LIMITS.DISPLAY_NAME_MAX,
    'Utilisateur'
  );
  const email = truncateNonEmpty(user.email, BLUEPRINT_LIMITS.EMAIL_MAX, 'user@example.com');
  const photoURL = user.photoURL ? user.photoURL.slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX) : undefined;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) payload.photoURL = photoURL;
      await setDoc(ref, payload);
    } else {
      const updates: Record<string, unknown> = {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      };
      if (photoURL) updates.photoURL = photoURL;
      await updateDoc(ref, updates);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSavedAnalyses(
  uid: string,
  onData: (items: SavedAnalysisDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'savedAnalyses';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(40)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedAnalysisDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          placeName: String(data.placeName || ''),
          latitude: Number(data.latitude || 0),
          longitude: Number(data.longitude || 0),
          riskScore: Number(data.riskScore || 0),
          riskLevel: data.riskLevel || 'MODERATE',
          riskLabel: String(data.riskLabel || ''),
          spectralIndex: String(data.spectralIndex || 'NDWI'),
          notes: typeof data.notes === 'string' ? data.notes : undefined,
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });
      knownSavedAnalysisIds.clear();
      for (const item of items) {
        knownSavedAnalysisIds.add(item.id);
      }
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveAnalysisBookmark(
  uid: string,
  analysis: AnalysisResponse,
  spectralIndex: string,
  notes?: string
): Promise<string> {
  const sanitized = sanitizeSavedAnalysisPayload(uid, analysis, spectralIndex, notes);
  const coordSlug = `${Math.round(sanitized.latitude * 1000)}_${Math.round(sanitized.longitude * 1000)}`
    .replace(/-/g, 'm');
  const docId = sanitizeId(`${uid.slice(0, 12)}_${coordSlug}`, 'zone');
  const path = `savedAnalyses/${docId}`;
  const ref = doc(db, 'savedAnalyses', docId);

  try {
    if (!knownSavedAnalysisIds.has(docId)) {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownSavedAnalysisIds.add(docId);
    } else {
      const updatePayload: Record<string, unknown> = {
        placeName: sanitized.placeName,
        riskScore: sanitized.riskScore,
        riskLevel: sanitized.riskLevel,
        riskLabel: sanitized.riskLabel,
        spectralIndex: sanitized.spectralIndex,
        updatedAt: serverTimestamp(),
      };
      if (sanitized.notes !== undefined) {
        updatePayload.notes = sanitized.notes;
      }
      await updateDoc(ref, updatePayload);
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSavedAnalysis(analysisId: string): Promise<void> {
  const safeId = sanitizeId(analysisId, 'zone');
  const path = `savedAnalyses/${safeId}`;
  try {
    await deleteDoc(doc(db, 'savedAnalyses', safeId));
    knownSavedAnalysisIds.delete(safeId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function persistChatTurn(params: {
  uid: string;
  sessionId: string;
  title: string;
  mode: AssistantMode;
  placeName?: string;
  userText: string;
  modelText: string;
}): Promise<void> {
  const safeUid = sanitizeId(params.uid, 'user');
  const safeSessionId = sanitizeId(params.sessionId, 'chat');
  const safeMode = sanitizeChatMode(params.mode);
  const sessionPath = `chatSessions/${safeSessionId}`;
  const sessionRef = doc(db, 'chatSessions', safeSessionId);

  try {
    const safeTitle = truncateNonEmpty(params.title, BLUEPRINT_LIMITS.CHAT_TITLE_MAX, 'Session Orbis');
    const safePlace = params.placeName
      ? params.placeName.trim().slice(0, BLUEPRINT_LIMITS.PLACE_NAME_MAX)
      : undefined;

    const updatePayload: Record<string, unknown> = {
      title: safeTitle,
      mode: safeMode,
      updatedAt: serverTimestamp(),
    };
    if (safePlace) updatePayload.placeName = safePlace;

    if (!createdChatSessions.has(safeSessionId)) {
      const existingSnap = await getDoc(sessionRef);
      if (existingSnap.exists()) {
        await updateDoc(sessionRef, updatePayload);
      } else {
        const sessionPayload: Record<string, unknown> = {
          ownerId: safeUid,
          title: safeTitle,
          mode: safeMode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safePlace) sessionPayload.placeName = safePlace;
        await setDoc(sessionRef, sessionPayload);
      }
      createdChatSessions.add(safeSessionId);
    } else {
      await updateDoc(sessionRef, updatePayload);
    }

    const now = Date.now();
    const userMsgId = sanitizeId(`u_${now}`, 'u');
    const modelMsgId = sanitizeId(`m_${now + 1}`, 'm');

    const safeUserText = sanitizeChatText(params.userText);
    if (safeUserText) {
      await setDoc(doc(db, 'chatSessions', safeSessionId, 'messages', userMsgId), {
        ownerId: safeUid,
        sessionId: safeSessionId,
        role: 'user',
        text: safeUserText,
        mode: safeMode,
        createdAt: serverTimestamp(),
      });
    }

    const safeModelText = sanitizeChatText(params.modelText);
    if (safeModelText) {
      await setDoc(doc(db, 'chatSessions', safeSessionId, 'messages', modelMsgId), {
        ownerId: safeUid,
        sessionId: safeSessionId,
        role: 'model',
        text: safeModelText,
        mode: safeMode,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sessionPath);
  }
}

export function subscribeChatSessions(
  uid: string,
  onData: (sessions: ChatSessionDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const safeUid = sanitizeId(uid, 'user');
  const path = 'chatSessions';
  const q = query(collection(db, path), where('ownerId', '==', safeUid), limit(30));

  return onSnapshot(
    q,
    (snapshot) => {
      const sessions: ChatSessionDoc[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            title: String(data.title || 'Session Orbis'),
            lastMode: sanitizeChatMode(String(data.mode || 'standard')),
            placeName: typeof data.placeName === 'string' ? data.placeName : undefined,
            messageCount: 0,
            createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
            updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
          };
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(sessions);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchChatSessionMessages(
  uid: string,
  sessionId: string
): Promise<ChatMessageItem[]> {
  const safeUid = sanitizeId(uid, 'user');
  const safeSessionId = sanitizeId(sessionId, 'chat');
  const path = `chatSessions/${safeSessionId}/messages`;

  try {
    const q = query(collection(db, path), where('ownerId', '==', safeUid), limit(80));
    const snap = await getDocs(q);
    createdChatSessions.add(safeSessionId);

    const items: ChatMessageItem[] = snap.docs.map((d) => {
      const data = d.data();
      const idTs = Number(d.id.split('_')[1] || 0);
      const createdAtMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : idTs || Date.now();
      return {
        id: d.id,
        role: data.role === 'user' ? 'user' : 'model',
        text: String(data.text || ''),
        mode: sanitizeChatMode(String(data.mode || 'standard')),
        createdAt: createdAtMs,
      };
    });

    items.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      const aIdTs = Number(a.id.split('_')[1] || 0);
      const bIdTs = Number(b.id.split('_')[1] || 0);
      if (aIdTs !== bIdTs) return aIdTs - bIdTs;
      if (a.role !== b.role) return a.role === 'user' ? -1 : 1;
      return a.id.localeCompare(b.id);
    });

    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteChatSessionDoc(uid: string, sessionId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const safeSessionId = sanitizeId(sessionId, 'chat');
  const sessionPath = `chatSessions/${safeSessionId}`;

  try {
    const msgsQuery = query(
      collection(db, 'chatSessions', safeSessionId, 'messages'),
      where('ownerId', '==', safeUid)
    );
    const msgsSnap = await getDocs(msgsQuery);
    await Promise.all(msgsSnap.docs.map((m) => deleteDoc(m.ref)));
    await deleteDoc(doc(db, 'chatSessions', safeSessionId));
    createdChatSessions.delete(safeSessionId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, sessionPath);
  }
}

export function subscribeCuratedItems(
  uid: string,
  onData: (items: CuratedItemDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'curatedItems';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(60)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CuratedItemDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          kind: (data.kind || 'dataset') as CuratedKind,
          title: String(data.title || ''),
          source: String(data.source || ''),
          summary: typeof data.summary === 'string' ? data.summary : undefined,
          referenceUrl: typeof data.referenceUrl === 'string' ? data.referenceUrl : undefined,
          identifier: typeof data.identifier === 'string' ? data.identifier : undefined,
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveCuratedItemDoc(
  uid: string,
  item: {
    idHint?: string;
    kind: CuratedKind;
    title: string;
    source: string;
    summary?: string;
    referenceUrl?: string;
    identifier?: string;
  }
): Promise<string> {
  const sanitized = sanitizeCuratedItemPayload(uid, item);
  const rawId = item.idHint || `${uid.slice(0, 8)}_${sanitized.kind}_${Date.now()}`;
  const docId = sanitizeId(rawId, 'cur');
  const path = `curatedItems/${docId}`;
  const ref = doc(db, 'curatedItems', docId);
  try {
    await setDoc(ref, {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCuratedItemDoc(itemId: string): Promise<void> {
  const safeId = sanitizeId(itemId, 'cur');
  const path = `curatedItems/${safeId}`;
  try {
    await deleteDoc(doc(db, 'curatedItems', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeWatchedZones(
  uid: string,
  onData: (items: WatchedZoneDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'watchedZones';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(40)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WatchedZoneDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawBbox = Array.isArray(data.aoiBbox) && data.aoiBbox.length === 4
          ? (data.aoiBbox.map(Number) as [number, number, number, number])
          : undefined;
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          name: String(data.name || ''),
          latitude: Number(data.latitude || 0),
          longitude: Number(data.longitude || 0),
          metric: (data.metric || 'hydric_risk') as WatchMetric,
          spectralIndex: typeof data.spectralIndex === 'string' ? data.spectralIndex : undefined,
          operator: (data.operator || 'gt') as WatchOperator,
          threshold: Number(data.threshold ?? 0),
          severity: (data.severity || 'warning') as WatchSeverity,
          enabled: data.enabled !== false,
          aoiAreaKm2: typeof data.aoiAreaKm2 === 'number' ? data.aoiAreaKm2 : undefined,
          aoiBbox: rawBbox,
          lastValue: typeof data.lastValue === 'number' ? data.lastValue : undefined,
          lastTriggered: typeof data.lastTriggered === 'boolean' ? data.lastTriggered : undefined,
          lastCheckedAtMs: typeof data.lastCheckedAtMs === 'number' ? data.lastCheckedAtMs : undefined,
          lastSummary: typeof data.lastSummary === 'string' ? data.lastSummary : undefined,
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
          storageSource: 'cloud',
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveWatchedZoneDoc(
  uid: string,
  input: {
    idHint?: string;
    name: string;
    latitude: number;
    longitude: number;
    metric: WatchMetric;
    spectralIndex?: string;
    operator: WatchOperator;
    threshold: number;
    severity: WatchSeverity;
    enabled?: boolean;
    aoiAreaKm2?: number;
    aoiBbox?: [number, number, number, number];
  }
): Promise<string> {
  const sanitized = sanitizeWatchedZonePayload(uid, input);
  const rawId = input.idHint || `${uid.slice(0, 8)}_wz_${Date.now()}`;
  const docId = sanitizeId(rawId, 'wz');
  const path = `watchedZones/${docId}`;
  const ref = doc(db, 'watchedZones', docId);
  try {
    await setDoc(ref, {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWatchedZoneEnabledDoc(zoneId: string, enabled: boolean): Promise<void> {
  const safeId = sanitizeId(zoneId, 'wz');
  const path = `watchedZones/${safeId}`;
  try {
    await updateDoc(doc(db, 'watchedZones', safeId), {
      enabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWatchedZoneStatusDoc(
  zoneId: string,
  status: {
    lastValue?: number | null;
    lastTriggered: boolean;
    lastCheckedAtMs: number;
    lastSummary: string;
  }
): Promise<void> {
  const safeId = sanitizeId(zoneId, 'wz');
  const path = `watchedZones/${safeId}`;
  const clean = sanitizeWatchedZoneStatusUpdate(status);
  try {
    await updateDoc(doc(db, 'watchedZones', safeId), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWatchedZoneDoc(zoneId: string): Promise<void> {
  const safeId = sanitizeId(zoneId, 'wz');
  const path = `watchedZones/${safeId}`;
  try {
    await deleteDoc(doc(db, 'watchedZones', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


