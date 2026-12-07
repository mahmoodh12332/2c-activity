/// <reference types="vite/client" />
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string,
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string) || 'desktop-activity.firebaseapp.com',
  projectId: (env.VITE_FIREBASE_PROJECT_ID as string) || 'desktop-activity',
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string) || 'desktop-activity.firebasestorage.app',
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || '996479875037',
  appId: (env.VITE_FIREBASE_APP_ID as string) || '1:996479875037:web:ade2438fef507045626834',
  measurementId: (env.VITE_FIREBASE_MEASUREMENT_ID as string) || 'G-CD0JLBVG9C',
};

if (!firebaseConfig.apiKey) {
  // eslint-disable-next-line no-console
  console.error('Missing VITE_FIREBASE_API_KEY. Copy .env.example to .env at the repo root.');
}

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
export const functions = getFunctions(app, 'us-central1');

if (env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
