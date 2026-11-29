import { z } from 'zod'
import { apiHandler } from '../../server/request.js'
import { ApiError } from '../../server/errors.js'
import { reserveAiRequest } from '../../server/rateLimit.js'
import { warmOllamaReceiptModel } from '../../server/ollama.js'

const inputSchema = z.object({ businessId: z.string(), requestId: z.string() }).strict()

export default apiHandler(async ({ uid, db, business, body }) => {
  if (!inputSchema.safeParse(body).success) throw new ApiError(400, 'invalid_request', 'Choose a valid business.')
  await reserveAiRequest(db, uid, 'receipt_warm', body.requestId)
  return { businessId: business.id, model: await warmOllamaReceiptModel() }
})
