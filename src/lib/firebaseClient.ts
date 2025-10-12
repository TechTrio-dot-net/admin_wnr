// src/lib/firebaseClient.ts
import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  Auth,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let _auth: Auth;
if (typeof window === "undefined") {
  // SSR/Node: default auth instance
  _auth = getAuth(app);
} else {
  // Browser: initialize with local persistence for better UX
  _auth = initializeAuth(app, { persistence: browserLocalPersistence });
  _auth.languageCode = "en";

  // DEV-ONLY: allow bypassing phone app verification during local development.
  if (process.env.NODE_ENV === "development") {
    // Narrow to a shape that *may* expose the internal settings bag.
    type AuthWithSettings = Auth & {
      settings?: { appVerificationDisabledForTesting: boolean };
    };
    const a = _auth as AuthWithSettings;
    if (a.settings) {
      a.settings.appVerificationDisabledForTesting = false; // set true if you want to bypass
    }
  }
}

export const auth = _auth;
