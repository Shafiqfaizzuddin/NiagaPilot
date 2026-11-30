import { createPrivateKey } from 'node:crypto'
import { loadEnv } from 'vite'

const values = loadEnv('development', process.cwd(), '')
const hybridOnly = process.argv.includes('--hybrid')
const required = [
  'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_APP_ID',
  ...(hybridOnly && values.VITE_APPCHECK_DEBUG !== 'true' && !values.APPCHECK_DEBUG_TOKEN?.trim()
    ? ['VITE_RECAPTCHA_ENTERPRISE_SITE_KEY'] : []),
  ...(hybridOnly ? [] : ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']),
]
const missing = required.filter((name) => !values[name]?.trim())
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}`)
  process.exit(1)
}

if (hybridOnly) {
  console.log('Firebase web and App Check settings are present. Check the App Check registration and Firebase AI Logic setup separately.')
  process.exit(0)
}

if (values.FIREBASE_PROJECT_ID !== values.VITE_FIREBASE_PROJECT_ID) {
  console.error('The Firebase Admin and web app project IDs do not match.')
  process.exit(1)
}
if (!values.FIREBASE_CLIENT_EMAIL.endsWith(`@${values.FIREBASE_PROJECT_ID}.iam.gserviceaccount.com`)) {
  console.error('The Firebase service account email does not match the project ID.')
  process.exit(1)
}

const privateKey = values.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
try {
  createPrivateKey(privateKey)
} catch (error) {
  const hasHeader = privateKey.includes('-----BEGIN PRIVATE KEY-----')
  const hasFooter = privateKey.includes('-----END PRIVATE KEY-----')
  const hasLineBreaks = privateKey.includes('\n')
  console.error(`FIREBASE_PRIVATE_KEY is not a valid private key (header: ${hasHeader}, footer: ${hasFooter}, line breaks: ${hasLineBreaks}; crypto: ${error.code || 'invalid'}).`)
  process.exit(1)
}

const baseUrl = values.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/'
let ollamaUrl
try { ollamaUrl = new URL(baseUrl) } catch { ollamaUrl = null }
const localOllama = ollamaUrl && ['localhost', '127.0.0.1', '[::1]'].includes(ollamaUrl.hostname)
if (!ollamaUrl || !localOllama || ollamaUrl.protocol !== 'http:' ||
    ollamaUrl.pathname !== '/' || ollamaUrl.search || ollamaUrl.hash || ollamaUrl.username || ollamaUrl.password) {
  console.error('OLLAMA_BASE_URL must be local loopback HTTP, with no path or credentials.')
  process.exit(1)
}
try {
  const { allowedWebOrigins } = await import('../server/localAiServer.js')
  allowedWebOrigins(values.LOCAL_AI_ALLOWED_ORIGINS)
} catch {
  console.error('LOCAL_AI_ALLOWED_ORIGINS must contain exact HTTPS or local development origins.')
  process.exit(1)
}
console.log('Firebase, local Ollama, and allowed web origins are structurally valid.')

if (process.argv.includes('--online')) {
  for (const name of ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) {
    process.env[name] = values[name]
  }
  const { getAdminServices } = await import('../server/admin.js')
  const { auth, db } = getAdminServices()
  const checks = [
    ['Firebase Authentication', () => auth.listUsers(1)],
    ['Cloud Firestore', () => db.doc('niagapilotHealthcheck/status').get()],
  ]
  for (const [label, operation] of checks) {
    let timer
    try {
      await Promise.race([
        operation(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 15000) }),
      ])
      console.log(`${label}: connected`)
    } catch (error) {
      console.error(`${label}: connection failed (${error.code || 'network or permissions'})`)
      process.exitCode = 1
    } finally {
      clearTimeout(timer)
    }
  }
}

if (process.argv.includes('--provider')) {
  if (values.OLLAMA_MODEL) process.env.OLLAMA_MODEL = values.OLLAMA_MODEL
  process.env.OLLAMA_BASE_URL = baseUrl
  const { callOllama } = await import('../server/ollama.js')
  try {
    await callOllama([
      { role: 'system', content: 'Reply with one short greeting.' },
      { role: 'user', content: 'Say hello.' },
    ], 40)
    console.log('Ollama: connected')
  } catch (error) {
    console.error(`Ollama: connection failed (${error.code || 'provider error'})`)
    process.exitCode = 1
  }
}

process.exit(process.exitCode || 0)
