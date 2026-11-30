import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { ExpenseForm } from './ExpenseForm'
import { toReceiptExpenseDraft } from '../../validations/receiptInferenceSchema'
import { toExpenseFields } from '../../validations/expenseSchema'
import { matchingExpense } from '../../utils/receiptImpact'

export function ExpenseDialog({ expense, receiptReview, expenses = [], onSave, onClose }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [duplicate, setDuplicate] = useState(null)
  const [pendingValues, setPendingValues] = useState(null)
  const previewUrl = useRef('')
  const preview = useCallback((node) => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = ''
    if (node && receiptReview?.file) {
      previewUrl.current = URL.createObjectURL(receiptReview.file)
      node.src = previewUrl.current
    }
  }, [receiptReview?.file])
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape' && !saving) onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, saving])

  async function save(values) {
    if (saving) return
    if (receiptReview) {
      const match = matchingExpense(expenses, toExpenseFields(values))
      if (match) { setDuplicate(match); setPendingValues(values); return }
    }
    await saveConfirmed(values)
  }

  async function saveConfirmed(values) {
    setError('')
    setSaving(true)
    try { await onSave(values) } catch (saveError) {
      setError(saveError?.code === 'permission-denied'
        ? receiptReview
          ? 'Firestore rejected this receipt expense. Check that you own this business and the published rules allow receipt expenses.'
          : 'You do not have permission to save this expense.'
        : saveError?.message || 'Could not save expense.')
    }
    finally { setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="expense-dialog-title" className={`max-h-[95vh] w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-7 ${receiptReview ? 'max-w-3xl' : 'max-w-xl'}`}>
        <div className="mb-5 flex items-center justify-between gap-3"><div><h2 id="expense-dialog-title" className="text-xl font-bold text-slate-900">{receiptReview ? 'Review scanned receipt' : expense ? 'Edit expense' : 'Add expense'}</h2><p className="mt-1 text-sm text-slate-500">{receiptReview ? 'Check and edit every proposed field. Nothing is saved until you confirm.' : expense ? 'Update this business expense.' : 'Record a new business expense.'}</p></div><button type="button" aria-label="Close" disabled={saving} onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X size={20} /></button></div>
        {receiptReview && <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-medium text-slate-700">Processed by: {receiptReview.executionSource === 'LOCAL_OLLAMA_SERVER' ? 'Local Ollama server' : `Firebase AI Logic · ${receiptReview.executionSource}`} · {receiptReview.model}</p><p className="mt-2 text-sm text-amber-800">Check the date and every proposed value against the receipt. The model can guess even when a detail is not visible.</p>{receiptReview.fields.currency && receiptReview.fields.currency !== 'MYR' && <p role="alert" className="mt-2 text-sm text-amber-800">Receipt currency is {receiptReview.fields.currency}. Enter the correct RM amount manually.</p>}{typeof URL.createObjectURL === 'function' && <img ref={preview} alt="Receipt being reviewed" className="mt-3 max-h-64 w-full rounded-lg object-contain" />}</div>}
        {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {duplicate ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Possible duplicate expense</p>
          <p className="mt-2">An expense for this business has the same merchant, date, and amount. Review it before adding another.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-3"><button type="button" onClick={() => setDuplicate(null)} className="min-h-11 rounded-xl border border-amber-300 px-4 font-semibold">Back to review</button><button type="button" disabled={saving} onClick={() => saveConfirmed(pendingValues)} className="min-h-11 rounded-xl bg-amber-700 px-4 font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save anyway'}</button></div>
        </div> : <ExpenseForm expense={expense} draft={pendingValues || (receiptReview && toReceiptExpenseDraft(receiptReview.fields))} onSave={save} onCancel={onClose} />}
      </div>
    </div>
  )
}
