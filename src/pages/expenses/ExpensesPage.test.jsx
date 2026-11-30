// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { StrictMode } from 'react'
import { ExpensesPage } from './ExpensesPage'
import { useBusiness } from '../../hooks/useBusiness'
import { useExpenses } from '../../hooks/useExpenses'
import { createExpense, deleteExpense, updateExpense } from '../../services/expenseService'
import { extractReceipt, prepareReceiptModel } from '../../services/receiptExtractionService'
import { extractHybridReceipt } from '../../services/hybridReceiptService'
import { getFinancialAnalysis } from '../../services/aiService'
import { localDateString } from '../../utils/localDates'

vi.mock('../../hooks/useBusiness', () => ({ useBusiness: vi.fn() }))
vi.mock('../../hooks/useExpenses', () => ({ useExpenses: vi.fn() }))
vi.mock('../../services/expenseService', () => ({ createExpense: vi.fn(), deleteExpense: vi.fn(), updateExpense: vi.fn() }))
vi.mock('../../services/receiptExtractionService', () => ({
  extractReceipt: vi.fn(),
  prepareReceiptModel: vi.fn(),
  validateReceiptImage: vi.fn(),
}))
vi.mock('../../services/hybridReceiptService', () => ({ extractHybridReceipt: vi.fn() }))
vi.mock('../../services/aiService', () => ({ getFinancialAnalysis: vi.fn() }))
vi.mock('recharts', () => ({ ResponsiveContainer: ({ children }) => <div>{children}</div>, PieChart: ({ children }) => <div>{children}</div>, Pie: ({ children }) => <div>{children}</div>, Cell: () => null, Tooltip: () => null }))

const oil = { id: 'expense-1', businessId: 'business-1', description: 'Cooking Oil', category: 'Ingredients', amountCents: 2550, transactionDate: '2026-10-28', paymentMethod: 'Cash', merchant: 'Market A', notes: 'weekly stock' }
const rent = { id: 'expense-2', businessId: 'business-1', description: 'Shop Rent', category: 'Rent', amountCents: 100000, transactionDate: '2026-09-15', paymentMethod: 'Bank Transfer', merchant: 'Landlord', notes: '' }
let expenseState

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useBusiness).mockReturnValue({ activeBusiness: { id: 'business-1', name: 'Amina Market' } })
  expenseState = { expenses: [], loading: false, error: null }
  vi.mocked(useExpenses).mockImplementation(() => expenseState)
  vi.mocked(createExpense).mockResolvedValue('expense-new')
  vi.mocked(updateExpense).mockResolvedValue(undefined)
  vi.mocked(deleteExpense).mockResolvedValue(undefined)
  vi.mocked(getFinancialAnalysis).mockResolvedValue({ observations: [] })
  vi.mocked(prepareReceiptModel).mockResolvedValue('qwen3.5:4b-q4_K_M')
})
afterEach(cleanup)

async function openLocalScanner(user) {
  await user.click(screen.getByRole('button', { name: 'Scan receipt' }))
  await user.click(screen.getByLabelText('Local Ollama (same computer)'))
}

describe('expense tracker interactions', () => {
  it('offers Firebase hybrid scanning with explicit cloud consent and opens review without saving', async () => {
    vi.mocked(extractHybridReceipt).mockResolvedValue({
      fields: {
        description: 'Drink', merchant: 'Subway', transactionDate: '', totalAmount: '2.80',
        items: [{ name: '16 oz Fountain Drink', quantity: '1', unitPrice: '2.80' }],
        taxAmount: '', currency: 'MYR', possibleExpenseCategory: 'Other', paymentMethod: '',
      },
      executionSource: 'IN_CLOUD', model: 'gemini-3.5-flash-lite',
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Scan receipt' }))
    const capture = screen.getByRole('dialog', { name: 'Scan Receipt' })
    const consent = within(capture).getByRole('checkbox', { name: /Allow Firebase cloud fallback/ })
    expect(consent.checked).toBe(false)
    expect(within(capture).getByLabelText('Firebase hybrid (Chrome on-device when available)').checked).toBe(true)
    await user.upload(within(capture).getByLabelText('Choose image'), new File(['image'], 'subway.jpg', { type: 'image/jpeg' }))
    await user.click(consent)
    await user.click(within(capture).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    expect(extractHybridReceipt).toHaveBeenCalledWith(expect.any(File), true, expect.any(Function), expect.any(AbortSignal))
    expect(extractReceipt).not.toHaveBeenCalled()
    expect(within(review).getByText('Processed by: Firebase AI Logic · IN_CLOUD · gemini-3.5-flash-lite')).toBeTruthy()
    expect(within(review).getAllByLabelText(/Item name/)[0].value).toBe('16 oz Fountain Drink')
    expect(createExpense).not.toHaveBeenCalled()
  })

  it('shows model loading failure and allows retry before scanning', async () => {
    vi.mocked(prepareReceiptModel).mockRejectedValueOnce(new Error('Receipt model unavailable.')).mockResolvedValue('qwen3.5:4b-q4_K_M')
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await openLocalScanner(user)
    const dialog = screen.getByRole('dialog')
    await user.upload(within(dialog).getByLabelText('Choose image'), new File(['image'], 'receipt.jpg', { type: 'image/jpeg' }))
    expect(await within(dialog).findByText('Receipt model unavailable.')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Scan receipt' }).disabled).toBe(true)
    expect(extractReceipt).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Retry model loading' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Scan receipt' }).disabled).toBe(false))
  })

  it('reviews Subway item names, quantities, unit prices, and tax before saving', async () => {
    vi.mocked(extractReceipt).mockResolvedValue({
      fields: {
        description: 'Tuna sub and fountain drink', merchant: 'Subway', transactionDate: '2017-09-18', totalAmount: '15.40',
        items: [{ name: '6-inch Tuna Sub', quantity: '1', unitPrice: '12.60' }, { name: '16oz Fountain Drink', quantity: '1', unitPrice: '2.80' }],
        taxAmount: '0.87', currency: 'MYR', possibleExpenseCategory: 'Other', paymentMethod: 'Cash',
      },
      executionSource: 'LOCAL_OLLAMA_SERVER', model: 'qwen2.5vl:3b',
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await openLocalScanner(user)
    await user.upload(screen.getByLabelText('Choose image'), new File(['image'], 'subway.jpg', { type: 'image/jpeg' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    expect(within(review).getAllByLabelText(/Item name/).map((field) => field.value)).toEqual(['6-inch Tuna Sub', '16oz Fountain Drink'])
    expect(within(review).getAllByLabelText('Quantity').map((field) => field.value)).toEqual(['1', '1'])
    expect(within(review).getAllByLabelText('Unit price (RM)').map((field) => field.value)).toEqual(['12.60', '2.80'])
    expect(within(review).getByLabelText(/Tax shown on receipt/).value).toBe('0.87')
    expect(within(review).getByLabelText(/Amount/).value).toBe('15.40')
    expect(createExpense).not.toHaveBeenCalled()
    await user.clear(within(review).getAllByLabelText(/Item name/)[1])
    await user.type(within(review).getAllByLabelText(/Item name/)[1], '16 oz Fountain Drink')
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    await waitFor(() => expect(createExpense).toHaveBeenCalledWith('business-1', expect.objectContaining({
      amount: '15.40', taxAmount: '0.87', lineItems: [
        { name: '6-inch Tuna Sub', quantity: '1', unitPrice: '12.60' },
        { name: '16 oz Fountain Drink', quantity: '1', unitPrice: '2.80' },
      ],
    }), 'receipt'))
  })

  it('opens receipt review after extraction under React StrictMode', async () => {
    vi.mocked(extractReceipt).mockResolvedValue({
      fields: { description: 'Groceries', merchant: 'Market', transactionDate: '', totalAmount: '25.05', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: '' },
      executionSource: 'LOCAL_OLLAMA_SERVER', model: 'qwen2.5vl:3b',
    })
    const user = userEvent.setup()
    render(<StrictMode><MemoryRouter><ExpensesPage /></MemoryRouter></StrictMode>)
    await openLocalScanner(user)
    await user.upload(screen.getByLabelText('Choose image'), new File(['image'], 'receipt.png', { type: 'image/png' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    expect(within(review).getByLabelText(/Amount/).value).toBe('25.05')
    expect(prepareReceiptModel).toHaveBeenCalledTimes(1)
    expect(within(review).getByLabelText(/Transaction date/).value).toBe('')
    expect(createExpense).not.toHaveBeenCalled()
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    expect(await within(review).findByText('Choose a valid date.')).toBeTruthy()
    expect(createExpense).not.toHaveBeenCalled()
    await user.type(within(review).getByLabelText(/Transaction date/), '2026-11-29')
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    await waitFor(() => expect(createExpense).toHaveBeenCalledWith('business-1', expect.objectContaining({ amount: '25.05', transactionDate: '2026-11-29' }), 'receipt'))
    expect(await screen.findByText('Receipt expense saved.')).toBeTruthy()
  })

  it('reviews and edits a scanned receipt before saving', async () => {
    const today = localDateString()
    vi.mocked(extractReceipt).mockResolvedValue({
      fields: { description: '', merchant: 'Market', transactionDate: today, totalAmount: '25.50', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: '' },
      executionSource: 'LOCAL_OLLAMA_SERVER', model: 'qwen2.5vl:3b',
    })
    const user = userEvent.setup()
    const view = render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await openLocalScanner(user)
    const dialog = screen.getByRole('dialog')
    await user.upload(within(dialog).getByLabelText('Choose image'), new File(['image'], 'receipt.png', { type: 'image/png' }))
    await user.click(within(dialog).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    expect(within(review).getByText('Processed by: Local Ollama server · qwen2.5vl:3b')).toBeTruthy()
    expect(within(review).getByLabelText(/Amount/).value).toBe('25.50')
    expect(within(review).getAllByText('Missing or uncertain').length).toBeGreaterThan(0)
    expect(createExpense).not.toHaveBeenCalled()
    await user.type(within(review).getByLabelText(/Description/), 'Cooking oil')
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    await waitFor(() => expect(createExpense).toHaveBeenCalledWith('business-1', expect.objectContaining({ description: 'Cooking oil', amount: '25.50' }), 'receipt'))
    expenseState = { expenses: [{ id: 'expense-new', businessId: 'business-1', description: 'Cooking oil', merchant: 'Market', transactionDate: today, amountCents: 2550, category: 'Ingredients', paymentMethod: '', notes: '', source: 'receipt' }], loading: false, error: null }
    view.rerender(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    const impact = await screen.findByRole('region', { name: 'Receipt spending impact' })
    expect(within(impact).getAllByText('RM0.00 → RM25.50')).toHaveLength(2)
    await waitFor(() => expect(getFinancialAnalysis).toHaveBeenCalledWith('business-1', 'this_month'))
  })

  it('pauses a matching receipt for duplicate review before saving', async () => {
    expenseState.expenses = [{ ...oil, merchant: 'Market A', transactionDate: '2026-10-28', amountCents: 2550 }]
    vi.mocked(extractReceipt).mockResolvedValue({
      fields: { description: 'Cooking Oil', merchant: 'market a', transactionDate: '2026-10-28', totalAmount: '25.50', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: 'Cash' },
      executionSource: 'LOCAL_OLLAMA_SERVER', model: 'qwen2.5vl:3b',
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await openLocalScanner(user)
    await user.upload(screen.getByLabelText('Choose image'), new File(['image'], 'receipt.png', { type: 'image/png' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    expect(within(review).getByText('Possible duplicate expense')).toBeTruthy()
    expect(createExpense).not.toHaveBeenCalled()
    await user.click(within(review).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(createExpense).toHaveBeenCalledWith('business-1', expect.anything(), 'receipt'))
  })

  it('explains a rejected receipt write without closing review', async () => {
    vi.mocked(extractReceipt).mockResolvedValue({
      fields: { description: 'Groceries', merchant: 'Market', transactionDate: '2026-11-29', totalAmount: '25.05', currency: 'MYR', possibleExpenseCategory: 'Ingredients', paymentMethod: '' },
      executionSource: 'LOCAL_OLLAMA_SERVER', model: 'qwen2.5vl:3b',
    })
    vi.mocked(createExpense).mockRejectedValue({ code: 'permission-denied' })
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await openLocalScanner(user)
    await user.upload(screen.getByLabelText('Choose image'), new File(['image'], 'receipt.png', { type: 'image/png' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Scan receipt' }))
    const review = await screen.findByRole('dialog', { name: 'Review scanned receipt' })
    await user.click(within(review).getByRole('button', { name: 'Save expense' }))
    expect(await within(review).findByText(/published rules allow receipt expenses/)).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Review scanned receipt' })).toBeTruthy()
  })

  it('adds a valid expense and rejects an invalid amount', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    expect(screen.getByText('No expenses recorded yet.')).toBeTruthy()
    await user.click(screen.getAllByRole('button', { name: 'Add Expense' })[0])
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Description/), 'Cooking Oil')
    await user.type(within(dialog).getByLabelText(/Amount/), '2.345')
    await user.selectOptions(within(dialog).getByLabelText(/Category/), 'Ingredients')
    await user.click(within(dialog).getByRole('button', { name: 'Save expense' }))
    expect(await within(dialog).findByText('Enter a positive RM amount with up to two decimal places.')).toBeTruthy()
    expect(createExpense).not.toHaveBeenCalled()
    await user.clear(within(dialog).getByLabelText(/Amount/))
    await user.type(within(dialog).getByLabelText(/Amount/), '25.50')
    await user.click(within(dialog).getByRole('button', { name: 'Save expense' }))
    await waitFor(() => expect(createExpense).toHaveBeenCalledWith('business-1', expect.objectContaining({ description: 'Cooking Oil', amount: '25.50', category: 'Ingredients' })))
    expect(await screen.findByText('Expense added.')).toBeTruthy()
  })

  it('edits an existing expense rather than creating another', async () => {
    expenseState.expenses = [oil]
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Edit Cooking Oil' }))
    const dialog = screen.getByRole('dialog')
    await user.clear(within(dialog).getByLabelText(/Amount/))
    await user.type(within(dialog).getByLabelText(/Amount/), '30.00')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateExpense).toHaveBeenCalledWith('business-1', 'expense-1', expect.objectContaining({ amount: '30.00' })))
    expect(createExpense).not.toHaveBeenCalled()
    expect(await screen.findByText('Expense updated.')).toBeTruthy()
  })

  it('requires confirmation, supports cancel, and deletes the selected expense', async () => {
    expenseState.expenses = [oil]
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Delete Cooking Oil' }))
    expect(screen.getByText(/This cannot be undone/)).toBeTruthy()
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(deleteExpense).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Delete Cooking Oil' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete expense' }))
    await waitFor(() => expect(deleteExpense).toHaveBeenCalledWith('business-1', 'expense-1'))
    expect(await screen.findByText('Expense deleted.')).toBeTruthy()
  })

  it('searches, filters category and local dates, and clears filters', async () => {
    expenseState.expenses = [oil, rent]
    const user = userEvent.setup()
    render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    await user.type(screen.getByRole('textbox', { name: 'Search expenses' }), 'market')
    expect(screen.getByText('1 shown')).toBeTruthy()
    await user.clear(screen.getByRole('textbox', { name: 'Search expenses' }))
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'Rent')
    expect(screen.getByText('1 shown')).toBeTruthy()
    await user.selectOptions(screen.getByLabelText('Filter by date'), 'today')
    expect(screen.getByText('No expenses match your filters.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear Filters' }))
    expect(screen.getByText('2 shown')).toBeTruthy()
  })

  it('shows loading and permission errors', () => {
    expenseState.loading = true
    const view = render(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    expect(screen.getByLabelText('Loading expenses')).toBeTruthy()
    expenseState = { expenses: [], loading: false, error: { code: 'permission-denied' } }
    view.rerender(<MemoryRouter><ExpensesPage /></MemoryRouter>)
    expect(screen.getByText(/do not have permission to view/)).toBeTruthy()
  })
})
