import { describe, expect, it } from 'vitest'
import { receiptAiPrompt, receiptAiSchema } from './receiptAiSchema'
import { parseReceiptInference } from './receiptInferenceSchema'

describe('Firebase receipt response schema', () => {
  it('allows blank model fields while post-validation rejects unsupported categories', () => {
    expect(receiptAiSchema.properties.possibleExpenseCategory).toEqual({ type: 'string' })
    expect(receiptAiSchema.properties.paymentMethod).toEqual({ type: 'string' })
    expect(receiptAiPrompt).toContain('Allowed expense categories:')
    expect(() => parseReceiptInference(JSON.stringify({
      description: '', merchant: '', transactionDate: '', totalAmount: '', items: [],
      taxAmount: '', currency: '', possibleExpenseCategory: 'Unlisted', paymentMethod: '',
    }))).toThrow('invalid receipt fields')
  })
})
