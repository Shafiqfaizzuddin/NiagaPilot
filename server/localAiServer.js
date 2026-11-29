import { createServer } from 'node:http'
import { ApiError } from './errors.js'
import test from '../local-api/ai/test.js'
import briefing from '../local-api/ai/briefing.js'
import financialAnalysis from '../local-api/ai/financial-analysis.js'
import history from '../local-api/ai/history.js'
import receipt from '../local-api/ai/receipt.js'
import receiptReady from '../local-api/ai/receipt-ready.js'
import receiptExplanation from '../local-api/ai/receipt-explanation.js'
import { RECEIPT_SCHEMA_VERSION } from '../src/validations/receiptInferenceSchema.js'

const MAX_BODY_BYTES = 4_300_000
const routes = new Map([
  ['/api/ai/test', test],
  ['/api/ai/briefing', briefing],
  ['/api/ai/financial-analysis', financialAnalysis],
  ['/api/ai/history', history],
  ['/api/ai/receipt', receipt],
  ['/api/ai/receipt-ready', receiptReady],
  ['/api/ai/receipt-explanation', receiptExplanation],
])

export function allowedWebOrigins(value = '') {
  const origins = value.split(',').map((item) => item.trim()).filter(Boolean)
  if (!origins.length) return new Set(['http://localhost:5173', 'http://127.0.0.1:5173'])
  for (const origin of origins) {
    let parsed
    try { parsed = new URL(origin) } catch { throw new Error('LOCAL_AI_ALLOWED_ORIGINS contains an invalid origin.') }
    const loopback = ['localhost', '127.0.0.1'].includes(parsed.hostname)
    if (parsed.origin !== origin || (parsed.protocol !== 'https:' && !(loopback && parsed.protocol === 'http:'))) {
      throw new Error('LOCAL_AI_ALLOWED_ORIGINS must contain exact HTTPS origins or local development origins.')
    }
  }
  return new Set(origins)
}

function json(response, status, value) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.end(JSON.stringify(value))
}

async function bodyFrom(request) {
  const declaredLength = Number(request.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new ApiError(413, 'payload_too_large', 'The request is too large.')
  }
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new ApiError(413, 'payload_too_large', 'The request is too large.')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    throw new ApiError(400, 'invalid_request', 'Send a JSON object.')
  }
}

export function createLocalAiServer(origins = allowedWebOrigins(process.env.LOCAL_AI_ALLOWED_ORIGINS)) {
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Vary', 'Origin')
    if (request.headers.host !== `127.0.0.1:${request.socket.localPort}`) {
      json(response, 403, { error: { code: 'invalid_host', message: 'Use the loopback service address.' } })
      return
    }
    const origin = request.headers.origin
    if (!origin || !origins.has(origin)) {
      json(response, 403, { error: { code: 'origin_forbidden', message: 'This website is not allowed to use the local AI service.' } })
      return
    }
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return }
    if (request.url === '/health' && request.method === 'GET') {
      json(response, 200, { status: 'local-service-running', receiptSchemaVersion: RECEIPT_SCHEMA_VERSION })
      return
    }
    const handler = routes.get(request.url)
    if (!handler || request.method !== 'POST') {
      json(response, 404, { error: { code: 'not_found', message: 'Local AI route not found.' } })
      return
    }
    if (!request.headers['content-type']?.startsWith('application/json')) {
      json(response, 415, { error: { code: 'invalid_content_type', message: 'Send application/json.' } })
      return
    }
    try {
      const body = await bodyFrom(request)
      const adapter = {
        setHeader: (name, value) => response.setHeader(name, value),
        status(code) { response.statusCode = code; return this },
        json(value) { json(response, response.statusCode || 200, value); return this },
      }
      await handler({ method: request.method, headers: request.headers, body }, adapter)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500
      json(response, status, { error: { code: error instanceof ApiError ? error.code : 'internal_error', message: error instanceof ApiError ? error.message : 'The local AI request could not be completed.' } })
    }
  })
}
