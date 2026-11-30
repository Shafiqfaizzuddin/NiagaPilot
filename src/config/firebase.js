import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { CustomProvider, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const missingFirebaseConfig = Object.entries({
  VITE_FIREBASE_API_KEY: firebaseConfig.apiKey,
  VITE_FIREBASE_AUTH_DOMAIN: firebaseConfig.authDomain,
  VITE_FIREBASE_PROJECT_ID: firebaseConfig.projectId,
  VITE_FIREBASE_STORAGE_BUCKET: firebaseConfig.storageBucket,
  VITE_FIREBASE_MESSAGING_SENDER_ID: firebaseConfig.messagingSenderId,
  VITE_FIREBASE_APP_ID: firebaseConfig.appId,
}).filter(([, value]) => !value).map(([key]) => key)

export const isFirebaseConfigured = missingFirebaseConfig.length === 0
export const firebaseApp = isFirebaseConfigured
  ? getApps().length ? getApp() : initializeApp(firebaseConfig)
  : null
const appCheckSiteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY
const useLocalDebugProvider = import.meta.env.DEV && (
  import.meta.env.VITE_APPCHECK_DEBUG === 'true' || Boolean(self.FIREBASE_APPCHECK_DEBUG_TOKEN)
)
export const isAppCheckConfigured = Boolean(firebaseApp && (appCheckSiteKey || useLocalDebugProvider))
if (isAppCheckConfigured && useLocalDebugProvider && !self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true
}
export const appCheck = isAppCheckConfigured && typeof window !== 'undefined'
  ? initializeAppCheck(firebaseApp, {
    provider: appCheckSiteKey
      ? new ReCaptchaEnterpriseProvider(appCheckSiteKey)
      : new CustomProvider({ getToken: async () => { throw new Error('Local App Check debug mode was not activated.') } }),
    isTokenAutoRefreshEnabled: true,
  })
  : null
export const auth = firebaseApp ? getAuth(firebaseApp) : null
export const db = firebaseApp ? getFirestore(firebaseApp) : null
