// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getGenerativeModel, InferenceMode, InferenceSource } from 'firebase/ai'
import { auth } from '../config/firebase'
import { extractHybridReceipt } from './hybridReceiptService'

vi.mock('firebase/ai', () => ({
  getAI: vi.fn(() => ({})), getGenerativeModel: vi.fn(), GoogleAIBackend: class {},
  InferenceMode: { PREFER_ON_DEVICE: 'prefer_on_device', ONLY_ON_DEVICE: 'only_on_device' },
  InferenceSource: { ON_DEVICE: 'on_device', IN_CLOUD: 'in_cloud' },
}))
vi.mock('../config/firebase', () => ({ auth: { currentUser: { uid: 'owner' } }, firebaseApp: {}, isAppCheckConfigured: true }))

const fields = {
  description: 'Tuna sub and drink', merchant: 'Subway', transactionDate: '', totalAmount: '15.40',
  items: [{ name: '16 oz Fountain Drink', quantity: '1', unitPrice: '2.80' }], taxAmount: '0.87',
  currency: 'MYR', possibleExpenseCategory: 'Other', paymentMethod: 'Cash',
}
const image = () => new File([new Uint8Array([255, 216, 255, 0])], 'receipt.jpg', { type: 'image/jpeg' })
let model

beforeEach(() => {
  vi.clearAllMocks()
  window.LanguageModel = { availability: vi.fn() }
  auth.currentUser = { uid: 'owner' }
  model = {
    initializeDeviceModel: vi.fn().mockResolvedValue(undefined),
    generateContent: vi.fn().mockResolvedValue({ response: { text: () => JSON.stringify(fields), inferenceSource: InferenceSource.ON_DEVICE } }),
  }
  vi.mocked(getGenerativeModel).mockReturnValue(model)
})

afterEach(() => { delete window.LanguageModel })

describe('Firebase AI Logic receipt scan', () => {
  it('keeps a receipt on-device without cloud consent', async () => {
    const events = []
    const result = await extractHybridReceipt(image(), false, (status) => events.push(status))
    expect(getGenerativeModel).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { promptOptions: { responseConstraint: expect.any(Object) } },
    }))
    expect(vi.mocked(getGenerativeModel).mock.calls[0][1]).not.toHaveProperty('inCloudParams')
    expect(model.initializeDeviceModel).toHaveBeenCalledOnce()
    expect(model.generateContent).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ inlineData: expect.objectContaining({ mimeType: 'image/jpeg' }) }),
    ]), expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(result).toMatchObject({ fields, executionSource: 'ON_DEVICE', model: 'Gemini Nano 4' })
    expect(events.at(-1)).toEqual({ phase: 'complete', executionSource: 'ON_DEVICE' })
  })

  it('uses cloud fallback only after consent and reports the actual source', async () => {
    model.initializeDeviceModel.mockRejectedValue(new Error('Device model unavailable'))
    model.generateContent.mockResolvedValue({ response: { text: () => JSON.stringify(fields), inferenceSource: InferenceSource.IN_CLOUD } })
    const result = await extractHybridReceipt(image(), true)
    expect(vi.mocked(getGenerativeModel).mock.calls[0][1]).toMatchObject({
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: { model: 'gemini-3.5-flash-lite', generationConfig: { responseMimeType: 'application/json', responseSchema: expect.any(Object) } },
    })
    expect(result).toMatchObject({ executionSource: 'IN_CLOUD', model: 'gemini-3.5-flash-lite' })
    expect(model.generateContent).toHaveBeenCalledOnce()
  })

  it('rejects cloud output without consent, malformed JSON, and missing source', async () => {
    model.generateContent.mockResolvedValueOnce({ response: { text: () => JSON.stringify(fields), inferenceSource: InferenceSource.IN_CLOUD } })
    await expect(extractHybridReceipt(image(), false)).rejects.toThrow('Cloud inference was not allowed')
    model.generateContent.mockResolvedValueOnce({ response: { text: () => '{', inferenceSource: InferenceSource.ON_DEVICE } })
    await expect(extractHybridReceipt(image(), false)).rejects.toThrow('malformed JSON')
    model.generateContent.mockResolvedValueOnce({ response: { text: () => JSON.stringify(fields), inferenceSource: undefined } })
    await expect(extractHybridReceipt(image(), false)).rejects.toThrow('did not report')
  })

  it('reports unsupported devices, provider failures, invalid images, and cancellation', async () => {
    delete window.LanguageModel
    await expect(extractHybridReceipt(image(), false)).rejects.toThrow('unavailable in this browser')
    expect(getGenerativeModel).not.toHaveBeenCalled()
    window.LanguageModel = { availability: vi.fn() }
    model.initializeDeviceModel.mockRejectedValueOnce(new Error('No Prompt API'))
    await expect(extractHybridReceipt(image(), false)).rejects.toThrow('supported desktop Chrome')
    model.generateContent.mockRejectedValueOnce(new Error('provider unavailable'))
    await expect(extractHybridReceipt(image(), true)).rejects.toThrow('provider unavailable')
    model.generateContent.mockRejectedValueOnce({ code: 'appCheck/fetch-status-error', message: 'attestation rejected' })
    await expect(extractHybridReceipt(image(), true)).rejects.toThrow('App Check could not verify')
    model.generateContent.mockRejectedValueOnce({ code: 'AI/api-not-enabled', message: 'API disabled' })
    await expect(extractHybridReceipt(image(), true)).rejects.toThrow('Firebase AI Logic is not enabled')
    await expect(extractHybridReceipt(new File(['not image'], 'receipt.pdf', { type: 'application/pdf' }), true)).rejects.toThrow('JPEG or PNG')
    await expect(extractHybridReceipt(new File(['not image'], 'receipt.jpg', { type: 'image/jpeg' }), true)).rejects.toThrow('valid JPEG or PNG')
    const controller = new AbortController()
    controller.abort()
    await expect(extractHybridReceipt(image(), true, () => {}, controller.signal)).rejects.toThrow('cancelled')
    auth.currentUser = null
    await expect(extractHybridReceipt(image(), true)).rejects.toThrow('Sign in')
  })

  it('allows cloud fallback on an unsupported browser only with consent', async () => {
    delete window.LanguageModel
    model.generateContent.mockResolvedValue({ response: { text: () => JSON.stringify(fields), inferenceSource: InferenceSource.IN_CLOUD } })
    await expect(extractHybridReceipt(image(), true)).resolves.toMatchObject({ executionSource: 'IN_CLOUD' })
    expect(vi.mocked(getGenerativeModel).mock.calls[0][1].mode).toBe(InferenceMode.PREFER_ON_DEVICE)
  })

  it('stops waiting when an in-flight inference is cancelled', async () => {
    model.generateContent.mockReturnValue(new Promise(() => {}))
    const controller = new AbortController()
    const scan = extractHybridReceipt(image(), false, () => {}, controller.signal)
    await vi.waitFor(() => expect(model.generateContent).toHaveBeenCalledOnce())
    controller.abort()
    await expect(scan).rejects.toThrow('cancelled')
  })
})
