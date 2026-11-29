import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callOllama, ollamaExecutionSource, ollamaReceiptModel, warmOllamaReceiptModel } from '../../server/ollama.js'

beforeEach(() => {
  vi.stubEnv('OLLAMA_BASE_URL', 'http://127.0.0.1:11434/')
  vi.stubEnv('OLLAMA_MODEL', 'qwen2.5vl:3b')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('server-side Ollama client', () => {
  it('sends bounded non-streaming JSON to a local server', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: { content: ' Hello! ' } }) })
    vi.stubGlobal('fetch', fetchMock)
    expect(await callOllama([{ role: 'user', content: 'Hello' }], 2000, { format: 'json' })).toBe('Hello!')
    expect(ollamaExecutionSource()).toBe('LOCAL_OLLAMA_SERVER')
    expect(fetchMock.mock.calls[0][0].toString()).toBe('http://127.0.0.1:11434/api/chat')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: 'qwen2.5vl:3b', stream: false, format: 'json', options: { num_predict: 1200 } })
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  it('uses an independent receipt model with bounded vision options', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: { content: '{}' } }) })
    vi.stubGlobal('fetch', fetchMock)
    expect(ollamaReceiptModel()).toBe('qwen3.5:4b-q4_K_M')
    await callOllama([], 900, { model: ollamaReceiptModel(), think: false, keepAlive: '30m', numCtx: 4096 })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      model: 'qwen3.5:4b-q4_K_M', think: false, keep_alive: '30m', options: { num_ctx: 4096, num_predict: 900 },
    })
    vi.stubEnv('OLLAMA_RECEIPT_MODEL', 'bad model!')
    await expect(callOllama([], 100, { model: ollamaReceiptModel() })).rejects.toMatchObject({ code: 'ai_not_configured' })
  })

  it('preloads the receipt model on loopback without sending an image', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    await expect(warmOllamaReceiptModel()).resolves.toBe('qwen3.5:4b-q4_K_M')
    expect(fetchMock.mock.calls[0][0].toString()).toBe('http://127.0.0.1:11434/api/generate')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: 'qwen3.5:4b-q4_K_M', prompt: '', stream: false, keep_alive: '30m' })
  })

  it('rejects hosted Ollama even when a key is configured', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'https://ollama.com/')
    vi.stubEnv('OLLAMA_API_KEY', 'server-only-key')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(callOllama([{ role: 'user', content: 'Hello' }], 100)).rejects.toMatchObject({ code: 'ai_not_configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects insecure remote URLs, malformed responses, and model failures', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'http://example.com/')
    await expect(callOllama([], 100)).rejects.toMatchObject({ code: 'ai_not_configured' })
    vi.stubEnv('OLLAMA_BASE_URL', 'https://example.com/')
    await expect(callOllama([], 100)).rejects.toMatchObject({ code: 'ai_not_configured' })
    vi.stubEnv('OLLAMA_BASE_URL', 'http://127.0.0.1:11434/')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }))
    await expect(callOllama([], 100)).rejects.toMatchObject({ code: 'model_unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: {} }) }))
    await expect(callOllama([], 100)).rejects.toMatchObject({ code: 'invalid_ai_response' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(callOllama([], 100)).rejects.toMatchObject({ code: 'provider_network_error' })
  })
})
