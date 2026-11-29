import { ApiError } from './errors.js'
import { safeExplanations, buildReceiptImpactPrompt, parseReceiptImpactExplanation } from '../src/utils/receiptExplanation.js'
import { callOllama, ollamaExecutionSource, ollamaModel } from './ollama.js'

const categories = new Set(['Ingredients', 'Packaging', 'Utilities', 'Rent', 'Transportation', 'Equipment', 'Marketing', 'Other'])

function currentMonth() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`
}

export async function verifiedImpactForExpense(db, uid, businessId, expenseId) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(expenseId)) throw new ApiError(400, 'invalid_expense', 'Choose a valid receipt expense.')
  const expense = await db.doc(`users/${uid}/expenses/${expenseId}`).get()
  const saved = expense.data()
  if (!expense.exists || saved.businessId !== businessId || saved.source !== 'receipt' ||
      !categories.has(saved.category) || !Number.isSafeInteger(saved.amountCents) || saved.amountCents <= 0 ||
      typeof saved.transactionDate !== 'string') {
    throw new ApiError(404, 'invalid_expense', 'The receipt expense is unavailable for this business.')
  }
  const snapshot = await db.collection(`users/${uid}/expenses`).where('businessId', '==', businessId).limit(2001).get()
  if (snapshot.size > 2000) throw new ApiError(413, 'too_many_records', 'This business has too many expenses for an AI explanation.')
  const month = currentMonth()
  let monthAfterCents = 0n, categoryAfterCents = 0n
  for (const document of snapshot.docs) {
    const record = document.data()
    if (!record.transactionDate?.startsWith(month)) continue
    if (!Number.isSafeInteger(record.amountCents) || record.amountCents <= 0 || !categories.has(record.category)) {
      throw new ApiError(422, 'invalid_financial_data', 'A recorded expense contains invalid financial data.')
    }
    monthAfterCents += BigInt(record.amountCents)
    if (record.category === saved.category) categoryAfterCents += BigInt(record.amountCents)
  }
  const inMonth = saved.transactionDate.startsWith(month)
  const savedCents = inMonth ? BigInt(saved.amountCents) : 0n
  if (inMonth && !snapshot.docs.some((document) => document.id === expenseId)) {
    throw new ApiError(409, 'stale_data', 'The saved expense is not in the current records. Try again.')
  }
  return {
    month, category: saved.category,
    monthBeforeCents: monthAfterCents - savedCents, monthAfterCents,
    categoryBeforeCents: categoryAfterCents - savedCents, categoryAfterCents,
    savedExpenseInCurrentMonth: inMonth,
  }
}

export async function explainVerifiedImpact(impact) {
  const choices = safeExplanations(impact)
  const raw = await callOllama([
    { role: 'system', content: 'Return only JSON with one explanation selected exactly from the allowed choices. Do not add financial claims.' },
    { role: 'user', content: `${buildReceiptImpactPrompt(impact)} Allowed choices: ${JSON.stringify(choices)}` },
  ], 150, { format: { type: 'object', properties: { explanation: { type: 'string', enum: choices } }, required: ['explanation'], additionalProperties: false } })
  let text
  try { text = parseReceiptImpactExplanation(raw, choices) } catch {
    throw new ApiError(502, 'invalid_ai_response', 'Ollama returned an unsupported explanation. Verified totals remain available.')
  }
  return { text, model: ollamaModel(), executionSource: ollamaExecutionSource() }
}
