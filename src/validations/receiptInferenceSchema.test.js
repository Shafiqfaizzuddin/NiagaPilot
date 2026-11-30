import { describe, expect, it } from 'vitest'
import { parseReceiptInference, toReceiptExpenseDraft } from './receiptInferenceSchema'

const valid = { description: 'Tuna sub and drink', merchant: 'Subway', transactionDate: '2017-09-18', totalAmount: '15.40', items: [
  { name: '6-inch Tuna Sub', quantity: '1', unitPrice: '12.60' },
  { name: '16oz Fountain Drink', quantity: '1', unitPrice: '2.80' },
], taxAmount: '0.87', currency: 'MYR', possibleExpenseCategory: 'Other', paymentMethod: 'Cash' }

describe('receipt inference response', () => {
  it('accepts structured receipt fields', () => {
    expect(parseReceiptInference(JSON.stringify(valid))).toEqual(valid)
    expect(parseReceiptInference(JSON.stringify({ ...valid, currency: 'RM' }))).toEqual(valid)
    expect(toReceiptExpenseDraft(valid)).toMatchObject({ description: 'Tuna sub and drink', amount: '15.40', category: 'Other', taxAmount: '0.87', lineItems: valid.items, notes: '' })
    expect(toReceiptExpenseDraft({ ...valid, currency: 'USD' })).toMatchObject({ amount: '', taxAmount: '', lineItems: [{ unitPrice: '' }, { unitPrice: '' }] })
  })
  it('normalizes printed RM prefixes and two-decimal numeric output without rounding', () => {
    const inferred = { ...valid, totalAmount: 15.4, taxAmount: 'RM 0.87', items: [
      { name: 'Tuna Sub', quantity: '1', unitPrice: 'RM12.60' },
    ] }
    expect(parseReceiptInference(JSON.stringify(inferred))).toMatchObject({
      totalAmount: '15.40', taxAmount: '0.87', items: [{ unitPrice: '12.60' }],
    })
    expect(() => parseReceiptInference(JSON.stringify({ ...valid, totalAmount: 15.405 }))).toThrow('invalid receipt fields')
  })
  it('reports malformed JSON separately', () => {
    expect(() => parseReceiptInference('{')).toThrow('malformed JSON')
  })
  it('rejects invalid dates, amounts, categories, and extra fields', () => {
    for (const value of [
      { ...valid, transactionDate: '2026-02-30' },
      { ...valid, totalAmount: '25.555' },
      { ...valid, possibleExpenseCategory: 'Unknown' },
      { ...valid, items: [{ name: 'Drink', quantity: '0', unitPrice: '2.80' }] },
      { ...valid, items: [{ name: 'Drink', quantity: '1', unitPrice: 'two' }] },
      { ...valid, taxAmount: '0.875' },
      { ...valid, taxAmount: '16.00' },
      { ...valid, items: Array(21).fill(valid.items[0]) },
      { ...valid, instruction: 'save this' },
    ]) expect(() => parseReceiptInference(JSON.stringify(value))).toThrow('invalid receipt fields')
  })
})
