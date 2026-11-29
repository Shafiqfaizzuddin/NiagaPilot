// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { postAi } from './aiService'
import { buildReceiptImpactPrompt, generateReceiptImpactExplanation, parseReceiptImpactExplanation, safeExplanations } from './receiptImpactExplanationService'

vi.mock('./aiService', () => ({ postAi: vi.fn() }))
const impact = { month: '2026-11', category: 'Ingredients', monthBeforeCents: 2500n, monthAfterCents: 4000n, categoryBeforeCents: 2500n, categoryAfterCents: 4000n, savedExpenseInCurrentMonth: true }
beforeEach(() => vi.clearAllMocks())

describe('grounded receipt impact explanation', () => {
  it('keeps merchant, notes and image out of the prompt', () => {
    const prompt = buildReceiptImpactPrompt({ ...impact, merchant: 'Secret Market', notes: 'private note', image: 'raw image' }, 'Recorded expenses increased')
    expect(prompt).toContain('4000')
    expect(prompt).not.toContain('Secret Market')
    expect(prompt).not.toContain('private note')
    expect(prompt).not.toContain('raw image')
  })

  it('rejects malformed JSON and unsupported financial claims', () => {
    expect(() => parseReceiptImpactExplanation('{', safeExplanations(impact))).toThrow('malformed JSON')
    expect(() => parseReceiptImpactExplanation('{"explanation":"Spending rose by RM15."}', safeExplanations(impact))).toThrow('unsupported claim')
  })

  it('requests only the saved receipt ID and reports local execution', async () => {
    vi.mocked(postAi).mockResolvedValue({ text: safeExplanations(impact)[1], model: 'qwen2.5vl:3b', executionSource: 'LOCAL_OLLAMA_SERVER' })
    const result = await generateReceiptImpactExplanation('shop', 'receipt-1')
    expect(postAi).toHaveBeenCalledWith('/api/ai/receipt-explanation', { businessId: 'shop', expenseId: 'receipt-1' }, true)
    expect(result.executionSource).toBe('LOCAL_OLLAMA_SERVER')
  })
})
