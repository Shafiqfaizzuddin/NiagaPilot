import { describe, expect, it } from 'vitest'
import { toReceiptExpenseFields } from './expenseSchema'
import { thousandthsToQuantityInput } from '../utils/receiptItems'

const receipt = {
  description: 'Tuna sub and drink', amount: '15.40', category: 'Other', transactionDate: '2017-09-18',
  paymentMethod: 'Cash', merchant: 'Subway', notes: '', taxAmount: '0.87',
  lineItems: [
    { name: '6-inch Tuna Sub', quantity: '1', unitPrice: '12.60' },
    { name: '16oz Fountain Drink', quantity: '1', unitPrice: '2.80' },
  ],
}

describe('reviewed receipt expense details', () => {
  it('stores item unit prices and tax as integer cents without adding tax to paid total', () => {
    const saved = toReceiptExpenseFields(receipt)
    expect(saved.amountCents).toBe(1540)
    expect(saved.taxAmountCents).toBe(87)
    expect(saved.lineItems).toEqual([
      { name: '6-inch Tuna Sub', quantityThousandths: 1000, unitPriceCents: 1260 },
      { name: '16oz Fountain Drink', quantityThousandths: 1000, unitPriceCents: 280 },
    ])
  })

  it('preserves fractional quantities and distinguishes unshown tax from zero tax', () => {
    expect(toReceiptExpenseFields({ ...receipt, lineItems: [{ name: 'Fruit', quantity: '0.125', unitPrice: '4.00' }], taxAmount: '' }).lineItems[0].quantityThousandths).toBe(125)
    expect(thousandthsToQuantityInput(125)).toBe('0.125')
    expect(toReceiptExpenseFields({ ...receipt, taxAmount: '' }).taxAmountCents).toBeNull()
    expect(toReceiptExpenseFields({ ...receipt, taxAmount: '0.00' }).taxAmountCents).toBe(0)
  })

  it('rejects unreviewed item fields and impossible tax', () => {
    for (const invalid of [
      { ...receipt, lineItems: [{ name: '', quantity: '1', unitPrice: '2.80' }] },
      { ...receipt, lineItems: [{ name: 'Drink', quantity: '0', unitPrice: '2.80' }] },
      { ...receipt, lineItems: [{ name: 'Drink', quantity: '1.1234', unitPrice: '2.80' }] },
      { ...receipt, lineItems: [{ name: 'Drink', quantity: '1', unitPrice: '2.805' }] },
      { ...receipt, taxAmount: '16.00' },
      { ...receipt, lineItems: Array(21).fill(receipt.lineItems[0]) },
    ]) expect(() => toReceiptExpenseFields(invalid)).toThrow()
  })
})
