import { z } from 'zod'
import { apiHandler } from '../../server/request.js'
import { ApiError } from '../../server/errors.js'
import { reserveAiRequest } from '../../server/rateLimit.js'
import { verifiedImpactForExpense, explainVerifiedImpact } from '../../server/receiptImpact.js'

const inputSchema = z.object({ businessId: z.string(), expenseId: z.string(), requestId: z.string() }).strict()

export default apiHandler(async ({ uid, db, business, body }) => {
  const parsed = inputSchema.safeParse(body)
  if (!parsed.success) throw new ApiError(400, 'invalid_request', 'Choose a saved receipt expense.')
  const impact = await verifiedImpactForExpense(db, uid, business.id, parsed.data.expenseId)
  await reserveAiRequest(db, uid, 'explanation', parsed.data.requestId)
  return explainVerifiedImpact(impact)
})
