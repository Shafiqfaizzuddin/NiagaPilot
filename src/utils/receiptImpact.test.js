import { describe, expect, it } from 'vitest'
import { matchingExpense, verifiedReceiptImpact } from './receiptImpact'

const oil = { id: 'old', merchant: ' Market A ', transactionDate: '2026-11-16', amountCents: 2500, category: 'Ingredients' }
const added = { id: 'new', merchant: 'Shop', transactionDate: '2026-11-16', amountCents: 1500, category: 'Ingredients' }
const date = new Date(2026, 10, 16)

describe('receipt impact from active-business records', () => {
  it('matches merchant, date, and integer cents', () => {
    expect(matchingExpense([oil], { merchant: 'market   a', transactionDate: oil.transactionDate, amountCents: 2500 })?.id).toBe('old')
    expect(matchingExpense([oil], { merchant: 'Market A', transactionDate: oil.transactionDate, amountCents: 2501 })).toBeNull()
  })
  it('calculates current-month and category changes from records', () => {
    expect(verifiedReceiptImpact([oil], [oil, added], 'new', date)).toMatchObject({
      monthBeforeCents: 2500n, monthAfterCents: 4000n,
      categoryBeforeCents: 2500n, categoryAfterCents: 4000n,
    })
    expect(verifiedReceiptImpact([oil], [oil, { ...added, amountCents: 3000 }], 'new', date).monthAfterCents).toBe(5500n)
  })
  it('handles empty data and a receipt outside the current month', () => {
    expect(verifiedReceiptImpact([], [], 'new', date)).toBeNull()
    expect(verifiedReceiptImpact([], [{ ...added, transactionDate: '2026-10-30' }], 'new', date).monthAfterCents).toBe(0n)
  })
})
