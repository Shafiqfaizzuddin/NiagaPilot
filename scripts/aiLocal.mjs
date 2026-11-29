import { loadEnv } from 'vite'
import { createLocalAiServer, allowedWebOrigins } from '../server/localAiServer.js'

const values = loadEnv('development', process.cwd(), '')
const required = ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']
const missing = required.filter((name) => !values[name]?.trim())
if (missing.length) {
  console.error(`Local AI configuration is missing: ${missing.join(', ')}. Add these to ignored .env.local.`)
  process.exit(1)
}
for (const name of [...required, 'OLLAMA_BASE_URL', 'OLLAMA_MODEL', 'OLLAMA_RECEIPT_MODEL']) {
  if (values[name]) process.env[name] = values[name]
}
let origins
try { origins = allowedWebOrigins(values.LOCAL_AI_ALLOWED_ORIGINS) } catch (error) {
  console.error(error.message)
  process.exit(1)
}
const server = createLocalAiServer(origins)
server.on('error', (error) => {
  console.error(`Could not start the local AI service (${error.code || 'server error'}).`)
  process.exitCode = 1
})
server.listen(8787, '127.0.0.1', () => {
  console.log('Local AI service listening on http://127.0.0.1:8787')
  console.log(`Allowed web origins: ${[...origins].join(', ')}`)
})
