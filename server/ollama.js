import { ApiError } from './errors.js'

const DEFAULT_MODEL = 'qwen2.5vl:3b'
const DEFAULT_RECEIPT_MODEL = 'qwen3.5:4b-q4_K_M'
const DEFAULT_BASE_URL = 'http://127.0.0.1:11434/'

export function ollamaModel() {
  return process.env.OLLAMA_MODEL || DEFAULT_MODEL
}

export function ollamaReceiptModel() {
  return process.env.OLLAMA_RECEIPT_MODEL || DEFAULT_RECEIPT_MODEL
}

function configuration(model = ollamaModel()) {
  let url
  try { url = new URL(process.env.OLLAMA_BASE_URL || DEFAULT_BASE_URL) } catch {
    throw new ApiError(503, 'ai_not_configured', 'The Ollama server URL is invalid.')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!local || url.protocol !== 'http:' ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new ApiError(503, 'ai_not_configured', 'OLLAMA_BASE_URL must be a local loopback HTTP address.')
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(model)) {
    throw new ApiError(503, 'ai_not_configured', 'The Ollama model ID is invalid.')
  }
  return { url: new URL('api/chat', url), model }
}

export function ollamaExecutionSource() {
  configuration()
  return 'LOCAL_OLLAMA_SERVER'
}

export async function warmOllamaReceiptModel(timeoutMs = 25_000) {
  const { url, model } = configuration(ollamaReceiptModel())
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(new URL('generate', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: '', stream: false, keep_alive: '30m', options: { num_ctx: 4096 } }),
      signal: controller.signal,
    })
    if (response.status === 404) throw new ApiError(502, 'model_unavailable', 'The receipt model is unavailable. Run ollama pull qwen3.5:4b-q4_K_M or check OLLAMA_RECEIPT_MODEL.')
    if (!response.ok) throw new ApiError(502, 'provider_error', 'Ollama could not load the receipt model.')
    return model
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (controller.signal.aborted) throw new ApiError(504, 'provider_timeout', 'The receipt model took too long to load. Try again.')
    throw new ApiError(502, 'provider_network_error', 'Could not connect to Ollama. Check the server connection.')
  } finally {
    clearTimeout(timer)
  }
}

export async function callOllama(messages, maxTokens, { format, timeoutMs = 60_000, model, think, keepAlive, numCtx } = {}) {
  const configured = configuration(model)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(configured.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: configured.model, messages, stream: false,
        options: { temperature: 0.2, num_predict: Math.min(Math.max(1, maxTokens), 1200), ...(numCtx ? { num_ctx: numCtx } : {}) },
        ...(format ? { format } : {}),
        ...(think === undefined ? {} : { think }),
        ...(keepAlive ? { keep_alive: keepAlive } : {}),
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      if (response.status === 404) throw new ApiError(502, 'model_unavailable', 'The configured Ollama model is unavailable. Check OLLAMA_MODEL.')
      if (response.status === 429) throw new ApiError(429, 'provider_rate_limited', 'Ollama is rate limiting requests. Please try again later.')
      throw new ApiError(502, 'provider_error', 'Ollama could not complete the request. Please try again later.')
    }
    const payload = await response.json()
    const content = payload?.message?.content
    if (typeof content !== 'string' || !content.trim() || content.length > 16_000) {
      throw new ApiError(502, 'invalid_ai_response', 'Ollama returned an invalid response.')
    }
    return content.trim()
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (controller.signal.aborted) throw new ApiError(504, 'provider_timeout', 'Ollama took too long. Please try again.')
    throw new ApiError(502, 'provider_network_error', 'Could not connect to Ollama. Check the server connection.')
  } finally {
    clearTimeout(timer)
  }
}
