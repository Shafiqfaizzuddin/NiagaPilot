import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Plus, ReceiptText } from 'lucide-react'
import { useBusiness } from '../../hooks/useBusiness'
import { useExpenses } from '../../hooks/useExpenses'
import { createExpense, deleteExpense, updateExpense } from '../../services/expenseService'
import { initialExpenseFilters, expenseStats, selectExpenses } from '../../utils/expenseData'
import { ExpenseDialog } from '../../components/expenses/ExpenseDialog'
import { DeleteExpenseDialog } from '../../components/expenses/DeleteExpenseDialog'
import { ExpenseFilters } from '../../components/expenses/ExpenseFilters'
import { ExpenseList } from '../../components/expenses/ExpenseList'
import { ExpenseSummary } from '../../components/expenses/ExpenseSummary'
import { CategoryBreakdown } from '../../components/expenses/CategoryBreakdown'
import { ReceiptCapture } from '../../components/expenses/ReceiptCapture'
import { ReceiptImpactPanel } from '../../components/expenses/ReceiptImpactPanel'
import { verifiedReceiptImpact } from '../../utils/receiptImpact'
import { getFinancialAnalysis } from '../../services/aiService'

export function ExpensesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { activeBusiness } = useBusiness()
  const { expenses, loading, error } = useExpenses(activeBusiness.id)
  const [filters, setFilters] = useState(initialExpenseFilters)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [formOpen, setFormOpen] = useState(() => searchParams.get('add') === '1')
  const [feedback, setFeedback] = useState('')
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [receiptReview, setReceiptReview] = useState(null)
  const [receiptImpactState, setReceiptImpactState] = useState(null)
  const [observationState, setObservationState] = useState({ key: '', observation: null, error: '' })
  const visible = useMemo(() => selectExpenses(expenses, filters), [expenses, filters])
  const stats = useMemo(() => expenseStats(expenses), [expenses])
  const filtered = filters.search || filters.category || filters.paymentMethod || filters.datePreset !== 'all'
  const impact = useMemo(() => receiptImpactState?.businessId === activeBusiness.id
    ? verifiedReceiptImpact(receiptImpactState.before, expenses, receiptImpactState.id) : null,
  [activeBusiness.id, expenses, receiptImpactState])
  const impactKey = impact ? [impact.month, impact.category, impact.monthBeforeCents, impact.monthAfterCents, impact.categoryBeforeCents, impact.categoryAfterCents].join('|') : ''

  useEffect(() => {
    if (!impactKey) return undefined
    let active = true
    getFinancialAnalysis(activeBusiness.id, 'this_month')
      .then((result) => {
        if (!active) return
        const observation = result.observations.find((item) => ['expense_increase', 'category_increase', 'spending_concentration', 'insufficient_data'].includes(item.type)) || null
        setObservationState({ key: impactKey, observation, error: '' })
      })
      .catch((cause) => { if (active) setObservationState({ key: impactKey, observation: null, error: cause.message }) })
    return () => { active = false }
  }, [activeBusiness.id, impactKey])

  async function save(values) {
    if (editing) await updateExpense(activeBusiness.id, editing.id, values)
    else if (receiptReview) {
      const before = expenses.map((expense) => ({ ...expense }))
      const id = await createExpense(activeBusiness.id, values, 'receipt')
      setReceiptImpactState({ businessId: activeBusiness.id, id, before })
    }
    else await createExpense(activeBusiness.id, values)
    closeForm()
    setEditing(null)
    setReceiptReview(null)
    setFeedback(editing ? 'Expense updated.' : receiptReview ? 'Receipt expense saved.' : 'Expense added.')
  }

  async function confirmDelete() {
    await deleteExpense(activeBusiness.id, deleting.id)
    setDeleting(null)
    setFeedback('Expense deleted.')
  }

  function openAdd() { setEditing(null); setReceiptReview(null); setFeedback(''); setFormOpen(true) }
  function openEdit(expense) { setEditing(expense); setReceiptReview(null); setFeedback(''); setFormOpen(true) }
  function reviewReceipt(file, result) { setReceiptReview({ file, ...result }); setEditing(null); setReceiptOpen(false); setFormOpen(true) }
  function closeForm() {
    setFormOpen(false)
    setReceiptReview(null)
    if (searchParams.has('add')) {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.delete('add')
      setSearchParams(nextParams, { replace: true })
    }
  }

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-2xl font-bold tracking-tight text-slate-900">Expenses</h2><p className="mt-2 text-sm text-slate-500">Track and manage your business spending. <span className="font-medium text-slate-700">{activeBusiness.name}</span></p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setReceiptOpen(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"><ReceiptText size={18} /> Scan receipt</button><button type="button" onClick={openAdd} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"><Plus size={18} /> Add Expense</button></div></div>
    {feedback && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{feedback}</p>}
    {receiptImpactState?.businessId === activeBusiness.id && !impact && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Waiting for the saved expense to appear in this business’s records…</p>}
    {impact && <ReceiptImpactPanel key={impactKey} businessId={activeBusiness.id} expenseId={receiptImpactState.id} impact={impact} observation={observationState.key === impactKey ? observationState.observation : null} observationLoading={observationState.key !== impactKey} observationError={observationState.key === impactKey ? observationState.error : ''} onDismiss={() => setReceiptImpactState(null)} />}
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error.code === 'permission-denied' ? 'You do not have permission to view these expenses. Check your Firestore rules.' : error.message || 'Could not load expenses.'}</div>}
    {loading ? <div aria-label="Loading expenses" className="space-y-4 animate-pulse"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-32 rounded-2xl bg-slate-200" />)}</div><div className="h-60 rounded-2xl bg-slate-200" /></div> : !error && <>
      <ExpenseSummary stats={stats} />
      <ExpenseFilters filters={filters} onChange={setFilters} onClear={() => setFilters(initialExpenseFilters)} />
      {visible.length ? <ExpenseList expenses={visible} onEdit={openEdit} onDelete={setDeleting} /> : <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm"><ReceiptText size={32} className="mx-auto text-emerald-600" /><h3 className="mt-4 font-semibold text-slate-900">{expenses.length && filtered ? 'No expenses match your filters.' : 'No expenses recorded yet.'}</h3><p className="mt-2 text-sm text-slate-500">{expenses.length && filtered ? 'Try a different search or date range.' : 'Add your first business expense to start tracking spending.'}</p>{expenses.length && filtered ? <button type="button" onClick={() => setFilters(initialExpenseFilters)} className="mt-5 min-h-11 rounded-xl border border-slate-200 px-5 text-sm font-semibold text-emerald-700">Clear Filters</button> : <button type="button" onClick={openAdd} className="mt-5 min-h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white">Add Expense</button>}</div>}
      <CategoryBreakdown expenses={visible} />
    </>}
    {receiptOpen && <ReceiptCapture businessId={activeBusiness.id} onReview={reviewReceipt} onClose={() => setReceiptOpen(false)} />}
    {formOpen && <ExpenseDialog key={editing?.id || (receiptReview ? 'receipt' : 'new')} expense={editing} receiptReview={receiptReview} expenses={expenses} onSave={save} onClose={closeForm} />}
    {deleting && <DeleteExpenseDialog expense={deleting} onDelete={confirmDelete} onClose={() => setDeleting(null)} />}
  </div>
}
