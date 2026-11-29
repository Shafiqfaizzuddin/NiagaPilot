import { z } from 'zod'
import { connectLocalAi, postAi } from './aiService'
import { RECEIPT_SCHEMA_VERSION, receiptInferenceSchema } from '../validations/receiptInferenceSchema'

const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const SCAN_TIMEOUT_MS = 39_000
const resultSchema = z.object({
  businessId: z.string(), fields: receiptInferenceSchema,
  model: z.string(), executionSource: z.literal('LOCAL_OLLAMA_SERVER'),
}).strict()

export function validateReceiptImage(file) {
  if (!file || !['image/jpeg', 'image/png'].includes(file.type)) throw new Error('Choose a JPEG or PNG receipt image.')
  if (!file.size || file.size > MAX_IMAGE_BYTES) throw new Error('Choose an image smaller than 3 MB.')
}

export async function prepareReceiptModel(businessId, signal) {
  if (!businessId) throw new Error('Choose a business before scanning a receipt.')
  const companion = await connectLocalAi(signal)
  if (companion?.receiptSchemaVersion !== RECEIPT_SCHEMA_VERSION) {
    throw new Error('The local AI companion is out of date. Restart npm run ai:local or npm run dev:full, then scan again.')
  }
  const result = await postAi('/api/ai/receipt-ready', { businessId }, true, signal)
  if (result?.businessId !== businessId || typeof result.model !== 'string') throw new Error('The local AI service could not load the receipt model.')
  return result.model
}

function imageBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read this image. Try another JPEG or PNG.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

export async function extractReceipt(file, businessId, onStatus = () => {}, signal) {
  validateReceiptImage(file)
  if (!businessId) throw new Error('Choose a business before scanning a receipt.')
  const controller = new AbortController()
  let timedOut = false
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, SCAN_TIMEOUT_MS)
  try {
    if (controller.signal.aborted) throw new Error('Receipt scan cancelled.')
    onStatus({ phase: 'connecting' })
    const companion = await connectLocalAi(controller.signal)
    if (companion?.receiptSchemaVersion !== RECEIPT_SCHEMA_VERSION) {
      throw new Error('The local AI companion is out of date. Restart npm run ai:local or npm run dev:full, then scan again.')
    }
    onStatus({ phase: 'preparing' })
    const data = await imageBase64(file)
    if (controller.signal.aborted) throw new Error('Receipt scan cancelled.')
    onStatus({ phase: 'inferencing' })
    const raw = await postAi('/api/ai/receipt', { businessId, receiptSchemaVersion: RECEIPT_SCHEMA_VERSION, image: { mimeType: file.type, data } }, true, controller.signal)
    if (controller.signal.aborted) throw new Error('Receipt scan cancelled.')
    const result = resultSchema.safeParse(raw)
    if (!result.success || result.data.businessId !== businessId) throw new Error('The receipt service returned invalid fields. Try again.')
    onStatus({ phase: 'complete', executionSource: result.data.executionSource })
    return { fields: result.data.fields, executionSource: result.data.executionSource, model: result.data.model }
  } catch (error) {
    if (timedOut) throw new Error('Receipt scan exceeded 39 seconds. Try again with a clear, well-lit image.', { cause: error })
    if (signal?.aborted) throw new Error('Receipt scan cancelled.', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
