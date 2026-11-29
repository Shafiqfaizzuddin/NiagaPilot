import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { allowedWebOrigins, createLocalAiServer } from '../../server/localAiServer.js'

function invoke(server, { method = 'GET', url = '/health', origin = 'https://niagapilot.example', host = '127.0.0.1:8787', body } = {}) {
  return new Promise((resolve) => {
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
    request.method = method
    request.url = url
    request.socket = { localPort: 8787 }
    request.headers = { host, ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }
    const headers = {}
    const response = {
      statusCode: 200,
      setHeader(name, value) { headers[name.toLowerCase()] = value },
      end(value) { resolve({ status: this.statusCode, headers, body: value ? JSON.parse(value) : null }) },
    }
    server.emit('request', request, response)
  })
}

describe('loopback AI companion', () => {
  it('requires exact secure hosted origins', () => {
    expect([...allowedWebOrigins('https://niagapilot.example,http://localhost:5173')]).toEqual(['https://niagapilot.example', 'http://localhost:5173'])
    expect(() => allowedWebOrigins('*')).toThrow('invalid origin')
    expect(() => allowedWebOrigins('http://public.example')).toThrow('exact HTTPS')
    expect(() => allowedWebOrigins('https://niagapilot.example/path')).toThrow('exact HTTPS')
  })

  it('answers CORS preflight and health only for an allowed origin', async () => {
    const server = createLocalAiServer(new Set(['https://niagapilot.example']))
    const preflight = await invoke(server, { method: 'OPTIONS', url: '/api/ai/test' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe('https://niagapilot.example')
    expect(preflight.headers['access-control-allow-headers']).toContain('Authorization')
    const health = await invoke(server)
    expect(health.body).toEqual({ status: 'local-service-running', receiptSchemaVersion: 2 })
    const forbidden = await invoke(server, { origin: 'https://attacker.example' })
    expect(forbidden.status).toBe(403)
    expect(forbidden.headers['access-control-allow-origin']).toBeUndefined()
    expect((await invoke(server, { host: 'evil.example:8787' })).status).toBe(403)
  })

  it('keeps AI routes authenticated and caps request bodies', async () => {
    const server = createLocalAiServer(new Set(['https://niagapilot.example']))
    const unauthenticated = await invoke(server, { method: 'POST', url: '/api/ai/test', body: { businessId: 'shop' } })
    expect(unauthenticated.status).toBe(401)
    const modelWarm = await invoke(server, { method: 'POST', url: '/api/ai/receipt-ready', body: { businessId: 'shop' } })
    expect(modelWarm.status).toBe(401)
    const oversized = await invoke(server, { method: 'POST', url: '/api/ai/receipt', body: { image: 'x'.repeat(4_300_001) } })
    expect(oversized.status).toBe(413)
  })
})
