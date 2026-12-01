import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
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
import { AnalysisResponse, AssistantMode, SavedAnalysisDoc } from '../types';
import {
  BLUEPRINT_LIMITS,
  sanitizeChatMode,
  sanitizeChatText,
  sanitizeId,
  sanitizeSavedAnalysisPayload,
  truncateNonEmpty,
} from './firestoreValidation';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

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
    const safeTitle = truncateNonEmpty(params.title, BLUEPRINT_LIMITS.CHAT_TITLE_MAX, 'Session AQUA-PULSE');
    const safePlace = params.placeName
      ? params.placeName.trim().slice(0, BLUEPRINT_LIMITS.PLACE_NAME_MAX)
      : undefined;

    if (!createdChatSessions.has(safeSessionId)) {
      const sessionPayload: Record<string, unknown> = {
        ownerId: safeUid,
        title: safeTitle,
        mode: safeMode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (safePlace) sessionPayload.placeName = safePlace;
      await setDoc(sessionRef, sessionPayload);
      createdChatSessions.add(safeSessionId);
    } else {
      const updatePayload: Record<string, unknown> = {
        title: safeTitle,
        mode: safeMode,
        updatedAt: serverTimestamp(),
      };
      if (safePlace) updatePayload.placeName = safePlace;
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
