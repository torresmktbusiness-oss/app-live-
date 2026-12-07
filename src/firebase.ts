import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { ConsumptionRecord } from './shared/types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogleAccount(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function syncUserPrivateProfile(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) return;
  const path = `users/${user.uid}/private/info`;
  const ref = doc(db, 'users', user.uid, 'private', 'info');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: user.uid,
        email: user.email.slice(0, 254),
        displayName: (user.displayName || 'Usuário').slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: user.email.slice(0, 254),
        displayName: (user.displayName || 'Usuário').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestoreConsumptionSnapshot {
  accumulatedSeconds: number;
  scrollCount: number;
  status: 'free' | 'blocked' | 'subscribed';
  startedAt?: string;
}

export async function readUserConsumptionFromFirestore(
  user: User
): Promise<FirestoreConsumptionSnapshot | null> {
  if (!user.emailVerified) return null;
  const path = `free_consumption/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'free_consumption', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      accumulatedSeconds?: number;
      scrollCount?: number;
      status?: 'free' | 'blocked' | 'subscribed';
      startedAt?: Timestamp;
    };
    return {
      accumulatedSeconds: typeof data.accumulatedSeconds === 'number' ? data.accumulatedSeconds : 0,
      scrollCount: typeof data.scrollCount === 'number' ? data.scrollCount : 0,
      status: data.status ?? 'free',
      startedAt: data.startedAt?.toDate ? data.startedAt.toDate().toISOString() : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncUserConsumptionToFirestore(
  user: User,
  record: ConsumptionRecord
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `free_consumption/${user.uid}`;
  const ref = doc(db, 'free_consumption', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const initialStatus = record.status === 'blocked' ? 'blocked' : 'free';
      await setDoc(ref, {
        actorId: user.uid,
        actorType: 'user',
        userId: user.uid,
        accumulatedSeconds: Math.max(0, record.accumulatedSeconds),
        scrollCount: Math.max(0, Math.floor(record.scrollCount)),
        status: initialStatus,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existingData = snap.data() as {
      accumulatedSeconds?: number;
      scrollCount?: number;
      status?: string;
    };

    // Firestore rules lock non-admin updates once status is blocked or subscribed
    if (existingData.status !== 'free') {
      return;
    }

    const nextSeconds = Math.max(
      typeof existingData.accumulatedSeconds === 'number' ? existingData.accumulatedSeconds : 0,
      record.accumulatedSeconds
    );
    const nextScrolls = Math.max(
      typeof existingData.scrollCount === 'number' ? existingData.scrollCount : 0,
      Math.floor(record.scrollCount)
    );
    const nextStatus = record.status === 'blocked' ? 'blocked' : 'free';

    if (
      nextSeconds > (existingData.accumulatedSeconds ?? 0) ||
      nextScrolls > (existingData.scrollCount ?? 0) ||
      nextStatus !== existingData.status
    ) {
      await updateDoc(ref, {
        accumulatedSeconds: nextSeconds,
        scrollCount: nextScrolls,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    // Non-fatal sync errors are logged via structured FirestoreErrorInfo
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch (wrapped) {
      console.warn('Firestore consumption sync skipped:', wrapped);
    }
  }
}
