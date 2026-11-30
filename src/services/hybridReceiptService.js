import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from 'firebase/ai'
import { auth, firebaseApp, isAppCheckConfigured } from '../config/firebase'
import { receiptAiPrompt, receiptAiSchema } from '../validations/receiptAiSchema'
import { parseReceiptInference } from '../validations/receiptInferenceSchema'
import { validateReceiptImage } from './receiptExtractionService'

const CLOUD_MODEL = 'gemini-3.5-flash-lite'
const SCAN_TIMEOUT_MS = 39_000

function receiptModel(allowCloud) {
  if (typeof allowCloud !== 'boolean') throw new Error('Choose whether cloud fallback is allowed for this receipt.')
  if (!allowCloud && (typeof window === 'undefined' || typeof window.LanguageModel?.availability !== 'function')) {
    throw new Error('On-device inference is unavailable in this browser. Use supported desktop Chrome with the multimodal flag, allow cloud fallback, or choose Local Ollama.')
  }
  if (!firebaseApp || !isAppCheckConfigured) {
    throw new Error('Firebase AI Logic needs App Check. Add the public reCAPTCHA Enterprise site key, or enable a registered App Check debug token for local development.')
  }
  if (!auth?.currentUser) throw new Error('Sign in to scan a receipt.')
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() })
  return getGenerativeModel(ai, {
    mode: allowCloud ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { promptOptions: { responseConstraint: receiptAiSchema } },
    ...(allowCloud ? { inCloudParams: {
      model: CLOUD_MODEL,
      generationConfig: { responseMimeType: 'application/json', responseSchema: receiptAiSchema },
    } } : {}),
  })
}

function imageBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read this image. Try another JPEG or PNG.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

function imageHasValidSignature(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read this image. Try another JPEG or PNG.'))
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result)
      const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
      resolve(file.type === 'image/jpeg' ? jpeg : png)
    }
    reader.readAsArrayBuffer(file.slice(0, 8))
  })
}

function waitFor(promise, signal) {
  if (signal.aborted) return Promise.reject(new Error('Receipt scan cancelled.'))
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (settle, value) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      settle(value)
    }
    const abort = () => finish(reject, new Error('Receipt scan cancelled.'))
    signal.addEventListener('abort', abort, { once: true })
    promise.then((value) => finish(resolve, value), (error) => finish(reject, error))
  })
}

export async function extractHybridReceipt(file, allowCloud, onStatus = () => {}, signal) {
  validateReceiptImage(file)
  const model = receiptModel(allowCloud)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, SCAN_TIMEOUT_MS)
  try {
    if (controller.signal.aborted) throw new Error('Receipt scan cancelled.')
    onStatus({ phase: 'checking_device' })
    let ready
    try {
      ready = model.initializeDeviceModel((progress) => {
        if (!controller.signal.aborted) onStatus({ phase: 'downloading', progress: Math.round(progress * 100) })
      })
    } catch (error) {
      if (!allowCloud) throw new Error('On-device inference is unavailable. Use supported desktop Chrome with the multimodal flag, or allow cloud fallback.', { cause: error })
      ready = Promise.reject(error)
    }
    if (allowCloud) {
      const shortWait = new Promise((resolve) => setTimeout(resolve, 500))
      await waitFor(Promise.race([ready.catch(() => {}), shortWait]), controller.signal)
    } else {
      try { await waitFor(ready, controller.signal) } catch (error) {
        if (controller.signal.aborted) throw error
        throw new Error('On-device inference is unavailable. Use supported desktop Chrome with the multimodal flag, or allow cloud fallback.', { cause: error })
      }
    }
    onStatus({ phase: 'preparing' })
    if (!await waitFor(imageHasValidSignature(file), controller.signal)) {
      throw new Error('Choose a valid JPEG or PNG receipt image.')
    }
    const data = await waitFor(imageBase64(file), controller.signal)
    onStatus({ phase: 'inferencing', cloudAllowed: allowCloud })
    const result = await waitFor(model.generateContent([receiptAiPrompt, { inlineData: { data, mimeType: file.type } }], {
      signal: controller.signal, timeout: SCAN_TIMEOUT_MS,
    }), controller.signal)
    if (controller.signal.aborted) throw new Error('Receipt scan cancelled.')
    const source = result?.response?.inferenceSource
    if (![InferenceSource.ON_DEVICE, InferenceSource.IN_CLOUD].includes(source)) {
      throw new Error('Firebase AI Logic did not report where this receipt ran. Try again.')
    }
    if (!allowCloud && source !== InferenceSource.ON_DEVICE) {
      throw new Error('Cloud inference was not allowed for this receipt. Try again on-device.')
    }
    const fields = parseReceiptInference(result.response.text())
    const executionSource = source === InferenceSource.ON_DEVICE ? 'ON_DEVICE' : 'IN_CLOUD'
    onStatus({ phase: 'complete', executionSource })
    return { fields, executionSource, model: source === InferenceSource.ON_DEVICE ? 'Gemini Nano 4' : CLOUD_MODEL }
  } catch (error) {
    if (timedOut) throw new Error('Receipt scan exceeded 39 seconds. If the device model is downloading, try again when it is ready or allow cloud fallback.', { cause: error })
    if (signal?.aborted) throw new Error('Receipt scan cancelled.', { cause: error })
    if (/app.?check/i.test(`${error?.code || ''} ${error?.message || ''}`)) {
      throw new Error('App Check could not verify this browser. Check the registered site key or local debug token, then try again.', { cause: error })
    }
    if (String(error?.code || '').toLowerCase().includes('api-not-enabled')) {
      throw new Error('Firebase AI Logic is not enabled for this project. In Firebase Console, open AI Logic and click Get started, then retry.', { cause: error })
    }
    if (String(error?.code || '').toLowerCase().startsWith('ai/')) {
      throw new Error('Firebase AI Logic could not scan this receipt. Check the AI Logic setup and try again.', { cause: error })
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
