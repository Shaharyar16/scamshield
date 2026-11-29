// The Firebase app alone (no Auth, AI, App Check or Firestore), so cheap features like Remote Config can start
// on the landing page without pulling in the rest. lib/firebase.ts builds Auth, App Check and AI on top of it.
import { getApp, getApps, initializeApp } from "firebase/app";

const env = import.meta.env;

export const app = getApps().length
  ? getApp()
  : initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    });
