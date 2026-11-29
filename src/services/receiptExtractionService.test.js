// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectLocalAi, postAi } from './aiService'
import { extractReceipt, prepareReceiptModel, validateReceiptImage } from './receiptExtractionService'

vi.mock('./aiService', () => ({ postAi: vi.fn(), connectLocalAi: vi.fn() }))
const fields = { description: 'Oil', merchant: 'Shop', transactionDate: '2026-11-16', totalAmount: '25.50', items: [{ name: 'Cooking oil', quantity: '1', unitPrice: '25.50' }], taxAmount: '', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: 'Cash' }
const png = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], 'receipt.png', { type: 'image/png' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(postAi).mockResolvedValue({ businessId: 'shop', fields, model: 'qwen2.5vl:3b', executionSource: 'LOCAL_OLLAMA_SERVER' })
  vi.mocked(connectLocalAi).mockResolvedValue({ status: 'local-service-running', receiptSchemaVersion: 2 })
})

describe('receipt extraction client', () => {
  it('rejects unsupported and oversized images before upload', () => {
    expect(() => validateReceiptImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toThrow('JPEG or PNG')
    expect(() => validateReceiptImage({ type: 'image/png', size: 3 * 1024 * 1024 + 1 })).toThrow('smaller than 3 MB')
  })

  it('uploads only after user action and reports the actual Ollama server', async () => {
    const events = []
    const result = await extractReceipt(png(), 'shop', (event) => events.push(event))
    expect(postAi).toHaveBeenCalledWith('/api/ai/receipt', expect.objectContaining({ businessId: 'shop', receiptSchemaVersion: 2, image: expect.objectContaining({ mimeType: 'image/png' }) }), true, expect.any(AbortSignal))
    expect(connectLocalAi).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(result).toMatchObject({ fields, executionSource: 'LOCAL_OLLAMA_SERVER' })
    expect(events.at(-1)).toEqual({ phase: 'complete', executionSource: 'LOCAL_OLLAMA_SERVER' })
  })

  it('loads only the receipt model for the selected business', async () => {
    vi.mocked(postAi).mockResolvedValueOnce({ businessId: 'shop', model: 'qwen3.5:4b-q4_K_M' })
    await expect(prepareReceiptModel('shop')).resolves.toBe('qwen3.5:4b-q4_K_M')
    expect(postAi).toHaveBeenCalledWith('/api/ai/receipt-ready', { businessId: 'shop' }, true, undefined)
    vi.mocked(postAi).mockResolvedValueOnce({ businessId: 'other', model: 'qwen3.5:4b-q4_K_M' })
    await expect(prepareReceiptModel('shop')).rejects.toThrow('could not load')
  })

  it('rejects malformed service data and cancellation', async () => {
    vi.mocked(postAi).mockResolvedValueOnce({ businessId: 'shop', fields: { ...fields, totalAmount: 'made up' }, model: 'qwen2.5vl:3b', executionSource: 'LOCAL_OLLAMA_SERVER' })
    await expect(extractReceipt(png(), 'shop')).rejects.toThrow('invalid fields')
    const controller = new AbortController()
    controller.abort()
    await expect(extractReceipt(png(), 'shop', () => {}, controller.signal)).rejects.toThrow('cancelled')
    expect(postAi).toHaveBeenCalledTimes(1)
  })

  it('stops before upload when the local companion has an older receipt schema', async () => {
    vi.mocked(connectLocalAi).mockResolvedValueOnce({ status: 'local-service-running' })
    await expect(extractReceipt(png(), 'shop')).rejects.toThrow('out of date')
    expect(postAi).not.toHaveBeenCalled()
  })

  it('stops a slow scan at the browser deadline', async () => {
    const realSetTimeout = globalThis.setTimeout
    let expireScan
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => {
      const timer = realSetTimeout(callback, delay, ...args)
      if (delay === 39_000) expireScan = () => { clearTimeout(timer); callback() }
      return timer
    })
    vi.mocked(postAi).mockImplementationOnce((path, payload, requestId, signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Request cancelled.')), { once: true })
    }))
    const statuses = []
    const result = extractReceipt(png(), 'shop', (status) => statuses.push(status))
    while (!statuses.some((status) => status.phase === 'inferencing')) await new Promise((resolve) => setTimeout(resolve, 1))
    const assertion = expect(result).rejects.toThrow('exceeded 39 seconds')
    expireScan()
    await assertion
    timeoutSpy.mockRestore()
  })
})
