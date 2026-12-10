import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const createGoogleProvider = (forceConsent = false): GoogleAuthProvider => {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/gmail.send');
  provider.addScope('https://www.googleapis.com/auth/calendar.events');
  provider.setCustomParameters({
    prompt: forceConsent ? 'consent select_account' : 'select_account',
  });
  return provider;
};

let isSigningIn = false;
// Store OAuth access token strictly in memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedGoogleEmail: string | null = null;
let cachedHasGmailScope = true;
let cachedHasCalendarScope = true;

export const initGoogleAuth = (
  onAuthSuccess?: (user: FirebaseUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      cachedGoogleEmail = user.email;
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      cachedGoogleEmail = null;
      cachedHasGmailScope = true;
      cachedHasCalendarScope = true;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (
  forceConsent = false
): Promise<{ user: FirebaseUser; accessToken: string }> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, createGoogleProvider(forceConsent));
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Workspace access token.');
    }
    cachedAccessToken = credential.accessToken;
    cachedGoogleEmail = result.user.email;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const setGoogleTokenScopes = (hasGmail: boolean, hasCalendar: boolean): void => {
  cachedHasGmailScope = hasGmail;
  cachedHasCalendarScope = hasCalendar;
};

export const hasGmailScope = (): boolean => Boolean(cachedAccessToken && cachedHasGmailScope);
export const hasCalendarScope = (): boolean => Boolean(cachedAccessToken && cachedHasCalendarScope);

export const getGoogleAccessToken = (): string | null => cachedAccessToken;
export const getConnectedGoogleEmail = (): string | null =>
  cachedAccessToken ? cachedGoogleEmail : null;

export const clearGoogleToken = (): void => {
  cachedAccessToken = null;
  cachedGoogleEmail = null;
  cachedHasGmailScope = true;
  cachedHasCalendarScope = true;
};

export const googleDisconnect = async (): Promise<void> => {
  cachedAccessToken = null;
  cachedGoogleEmail = null;
  cachedHasGmailScope = true;
  cachedHasCalendarScope = true;
  await signOut(auth);
};
