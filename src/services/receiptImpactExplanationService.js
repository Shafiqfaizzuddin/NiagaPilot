import { z } from 'zod'
import { postAi } from './aiService'

export { safeExplanations, buildReceiptImpactPrompt, parseReceiptImpactExplanation } from '../utils/receiptExplanation'

const resultSchema = z.object({
  text: z.string().trim().min(1).max(240), model: z.string(),
  executionSource: z.literal('LOCAL_OLLAMA_SERVER'),
}).strict()

export async function generateReceiptImpactExplanation(businessId, expenseId, onStatus = () => {}) {
  onStatus({ phase: 'inferencing' })
  const result = resultSchema.safeParse(await postAi('/api/ai/receipt-explanation', { businessId, expenseId }, true))
  if (!result.success) throw new Error('The explanation service returned an invalid response.')
  return result.data
}
