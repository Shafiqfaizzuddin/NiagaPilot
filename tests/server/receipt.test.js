import { beforeEach, describe, expect, it, vi } from 'vitest'
import receiptHandler, { decodeReceiptImage } from '../../local-api/ai/receipt.js'
import receiptReadyHandler from '../../local-api/ai/receipt-ready.js'
import explanationHandler from '../../local-api/ai/receipt-explanation.js'
import { verifiedImpactForExpense, explainVerifiedImpact } from '../../server/receiptImpact.js'
import { getAdminServices } from '../../server/admin.js'
import { reserveAiRequest } from '../../server/rateLimit.js'
import { callOllama, warmOllamaReceiptModel } from '../../server/ollama.js'

vi.mock('../../server/admin.js', () => ({ getAdminServices: vi.fn() }))
vi.mock('../../server/rateLimit.js', () => ({ reserveAiRequest: vi.fn() }))
vi.mock('../../server/ollama.js', () => ({ callOllama: vi.fn(), warmOllamaReceiptModel: vi.fn(), ollamaReceiptModel: () => 'qwen3.5:4b-q4_K_M', ollamaModel: () => 'qwen2.5vl:3b', ollamaExecutionSource: () => 'LOCAL_OLLAMA_SERVER' }))

const fields = { description: 'Oil', merchant: 'Shop', transactionDate: '2026-11-16', totalAmount: '25.50', items: [{ name: 'Cooking oil', quantity: '1', unitPrice: '25.50' }], taxAmount: '', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: 'Cash' }
const image = { mimeType: 'image/png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64') }
const saved = { businessId: 'shop', source: 'receipt', category: 'Ingredients', amountCents: 2550, transactionDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }), merchant: 'Private shop', notes: 'Do not send' }
const request = (body, authorization = 'Bearer valid-token') => ({ method: 'POST', headers: { authorization }, body })
const response = () => ({ setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() })

beforeEach(() => {
  vi.clearAllMocks()
  const db = {
    doc: vi.fn((path) => ({ get: vi.fn().mockResolvedValue(path.includes('/expenses/')
      ? { exists: true, data: () => saved }
      : { exists: true, id: 'shop', data: () => ({ name: 'Shop' }) }) })),
    collection: vi.fn(() => ({ where: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), get: vi.fn().mockResolvedValue({ size: 1, docs: [{ id: 'receipt-1', data: () => saved }] }) })),
  }
  vi.mocked(getAdminServices).mockReturnValue({ auth: { verifyIdToken: vi.fn().mockResolvedValue({ uid: 'owner' }) }, db })
  vi.mocked(callOllama).mockResolvedValue(JSON.stringify(fields))
  vi.mocked(warmOllamaReceiptModel).mockResolvedValue('qwen3.5:4b-q4_K_M')
})

describe('authenticated Ollama receipt inference', () => {
  it('warms the model only after authentication and business ownership checks', async () => {
    const res = response()
    await receiptReadyHandler(request({ businessId: 'shop', requestId: 'request-123' }), res)
    expect(res.json).toHaveBeenCalledWith({ businessId: 'shop', model: 'qwen3.5:4b-q4_K_M' })
    expect(reserveAiRequest).toHaveBeenCalledWith(expect.anything(), 'owner', 'receipt_warm', 'request-123')
    const rejected = response()
    await receiptReadyHandler(request({ businessId: 'shop', requestId: 'request-123' }, ''), rejected)
    expect(rejected.status).toHaveBeenCalledWith(401)
    expect(warmOllamaReceiptModel).toHaveBeenCalledTimes(1)
  })
  it('accepts a PNG and returns only validated fields and execution source', async () => {
    const res = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', receiptSchemaVersion: 2, image }), res)
    expect(res.status).toHaveBeenCalledWith(200)
    expect(res.json).toHaveBeenCalledWith({ businessId: 'shop', fields, model: 'qwen3.5:4b-q4_K_M', executionSource: 'LOCAL_OLLAMA_SERVER' })
    expect(callOllama.mock.calls[0][0][1].images).toEqual([image.data])
    expect(callOllama.mock.calls[0][2].format.properties.items.items.properties).toHaveProperty('unitPrice')
    expect(callOllama.mock.calls[0][2].format.properties).toHaveProperty('taxAmount')
    expect(callOllama.mock.calls[0][2]).toMatchObject({ model: 'qwen3.5:4b-q4_K_M', think: false, keepAlive: '30m', numCtx: 4096, timeoutMs: 38000 })
    expect(reserveAiRequest).toHaveBeenCalledWith(expect.anything(), 'owner', 'receipt', 'request-123')
  })

  it('keeps the older response shape for a browser without itemized support', async () => {
    const res = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', image }), res)
    expect(res.status).toHaveBeenCalledWith(200)
    const returnedFields = res.json.mock.calls[0][0].fields
    expect(returnedFields).not.toHaveProperty('items')
    expect(returnedFields).not.toHaveProperty('taxAmount')
    expect(returnedFields).toMatchObject({ totalAmount: '25.50', merchant: 'Shop' })
  })

  it('rejects invalid image signatures, forged fields and unauthenticated uploads', async () => {
    expect(() => decodeReceiptImage({ mimeType: 'image/png', data: Buffer.from('fake').toString('base64') })).toThrow('JPEG or PNG')
    expect(() => decodeReceiptImage({ mimeType: 'image/png', data: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(3 * 1024 * 1024)]).toString('base64') })).toThrow('smaller than 3 MB')
    const invalid = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', image: { ...image, data: Buffer.from('fake').toString('base64') } }), invalid)
    expect(invalid.status).toHaveBeenCalledWith(400)
    expect(callOllama).not.toHaveBeenCalled()
    const noAuth = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', image }, ''), noAuth)
    expect(noAuth.status).toHaveBeenCalledWith(401)
    vi.mocked(callOllama).mockResolvedValue('{')
    const malformed = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', image }), malformed)
    expect(malformed.status).toHaveBeenCalledWith(502)
    vi.mocked(callOllama).mockResolvedValue(JSON.stringify({ ...fields, items: [{ name: 'Drink', quantity: '1', unitPrice: 'not a price' }] }))
    const badItem = response()
    await receiptHandler(request({ businessId: 'shop', requestId: 'request-123', image }), badItem)
    expect(badItem.status).toHaveBeenCalledWith(502)
  })

  it('computes explanation facts from owner-scoped expenses without merchant or notes', async () => {
    const db = vi.mocked(getAdminServices)().db
    const impact = await verifiedImpactForExpense(db, 'owner', 'shop', 'receipt-1')
    expect(db.doc).toHaveBeenCalledWith('users/owner/expenses/receipt-1')
    expect(db.collection).toHaveBeenCalledWith('users/owner/expenses')
    expect(impact.monthAfterCents).toBe(2550n)
    vi.mocked(callOllama).mockResolvedValue(JSON.stringify({ explanation: 'This receipt increased recorded Ingredients spending and the current-month expense total.' }))
    const result = await explainVerifiedImpact(impact)
    expect(result.executionSource).toBe('LOCAL_OLLAMA_SERVER')
    const prompt = JSON.stringify(callOllama.mock.calls[0][0])
    expect(prompt).not.toContain('Private shop')
    expect(prompt).not.toContain('Do not send')
  })

  it('rejects other-business expenses and unsupported explanation claims', async () => {
    const db = vi.mocked(getAdminServices)().db
    await expect(verifiedImpactForExpense(db, 'owner', 'other-shop', 'receipt-1')).rejects.toMatchObject({ status: 404 })
    vi.mocked(callOllama).mockResolvedValue('{"explanation":"Profit rose by RM25."}')
    const impact = await verifiedImpactForExpense(db, 'owner', 'shop', 'receipt-1')
    await expect(explainVerifiedImpact(impact)).rejects.toMatchObject({ code: 'invalid_ai_response' })
    const res = response()
    await explanationHandler(request({ businessId: 'shop', expenseId: 'receipt-1', requestId: 'request-123' }, ''), res)
    expect(res.status).toHaveBeenCalledWith(401)
  })
})
