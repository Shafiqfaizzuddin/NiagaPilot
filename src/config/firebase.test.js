// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initializeAppCheck } from 'firebase/app-check'
import { getAuth } from 'firebase/auth'

const state = vi.hoisted(() => ({ calls: [] }))
vi.mock('firebase/app', () => ({
  getApps: vi.fn(() => []), getApp: vi.fn(), initializeApp: vi.fn(() => ({ name: 'test-app' })),
}))
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(() => ({ currentUser: null })) }))
vi.mock('firebase/firestore', () => ({ getFirestore: vi.fn(() => ({})) }))
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(() => { state.calls.push('app-check'); return { name: 'app-check' } }),
  ReCaptchaEnterpriseProvider: class { constructor(siteKey) { this.siteKey = siteKey } },
  CustomProvider: class { constructor(options) { this.options = options } },
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  state.calls.length = 0
  for (const name of [
    'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_APP_ID',
  ]) vi.stubEnv(name, 'public-test-value')
  vi.stubEnv('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY', 'public-site-key')
  vi.stubEnv('VITE_APPCHECK_DEBUG', 'false')
  vi.mocked(getAuth).mockImplementation(() => { state.calls.push('auth'); return {} })
})

afterEach(() => {
  vi.unstubAllEnvs()
  delete self.FIREBASE_APPCHECK_DEBUG_TOKEN
})

describe('browser Firebase App Check initialization', () => {
  it('starts App Check before Auth with a public site key and token refresh', async () => {
    const configured = await import('./firebase.js')
    expect(configured.isAppCheckConfigured).toBe(true)
    expect(state.calls).toEqual(['app-check', 'auth'])
    expect(initializeAppCheck).toHaveBeenCalledWith(configured.firebaseApp, {
      provider: expect.objectContaining({ siteKey: 'public-site-key' }), isTokenAutoRefreshEnabled: true,
    })
  })

  it('enables generated debug tokens only when explicitly opted in during development', async () => {
    vi.stubEnv('VITE_APPCHECK_DEBUG', 'true')
    await import('./firebase.js')
    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(true)
  })

  it('supports a registered local debug token without a production site key', async () => {
    vi.stubEnv('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY', '')
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = 'local-test-token'
    const configured = await import('./firebase.js')
    expect(configured.isAppCheckConfigured).toBe(true)
    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe('local-test-token')
    expect(initializeAppCheck).toHaveBeenCalledWith(configured.firebaseApp, {
      provider: expect.objectContaining({ options: expect.objectContaining({ getToken: expect.any(Function) }) }),
      isTokenAutoRefreshEnabled: true,
    })
  })

  it('keeps Auth available while reporting missing App Check setup', async () => {
    vi.stubEnv('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY', '')
    const configured = await import('./firebase.js')
    expect(configured.isAppCheckConfigured).toBe(false)
    expect(configured.appCheck).toBeNull()
    expect(initializeAppCheck).not.toHaveBeenCalled()
    expect(getAuth).toHaveBeenCalledOnce()
  })
})
