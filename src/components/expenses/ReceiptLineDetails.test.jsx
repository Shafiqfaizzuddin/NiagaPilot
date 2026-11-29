// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReceiptLineDetails } from './ReceiptLineDetails'

describe('saved receipt item details', () => {
  it('shows unit prices and tax without changing the paid total', async () => {
    const user = userEvent.setup()
    render(<ReceiptLineDetails expense={{ description: 'Lunch', lineItems: [
      { name: '16oz Fountain Drink', quantityThousandths: 1000, unitPriceCents: 280 },
    ], taxAmountCents: 87 }} />)
    await user.click(screen.getByText('View items and tax'))
    expect(screen.getByText('16oz Fountain Drink · 1 × RM2.80 each')).toBeTruthy()
    expect(screen.getByText('Tax shown: RM0.87 (included in paid total)')).toBeTruthy()
  })

  it('hides details for older expenses without item or tax fields', () => {
    const { container } = render(<ReceiptLineDetails expense={{ description: 'Old expense' }} />)
    expect(container.textContent).toBe('')
  })
})
