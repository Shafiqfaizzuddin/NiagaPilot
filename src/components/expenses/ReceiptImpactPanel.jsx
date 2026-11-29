import { useState } from 'react'
import { formatMYR } from '../../utils/money'
import { generateReceiptImpactExplanation } from '../../services/receiptImpactExplanationService'

export function ReceiptImpactPanel({ businessId, expenseId, impact, observation, observationLoading, observationError, onDismiss }) {
  const [explanation, setExplanation] = useState(null)
  const [explanationError, setExplanationError] = useState('')
  const [explanationStatus, setExplanationStatus] = useState(null)
  const [working, setWorking] = useState(false)

  async function explain() {
    if (working) return
    setWorking(true)
    setExplanation(null)
    setExplanationError('')
    try { setExplanation(await generateReceiptImpactExplanation(businessId, expenseId, setExplanationStatus)) }
    catch (cause) { setExplanationError(cause.message) }
    finally { setWorking(false) }
  }

  const statusText = explanationStatus?.phase === 'inferencing' ? 'Generating explanation with Ollama…' : ''

  return <section aria-label="Receipt spending impact" className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-slate-900">Verified spending after receipt</h3><p className="mt-1 text-xs text-slate-500">Calculated from the active business’s recorded expenses for {impact.month}.</p></div><button type="button" onClick={onDismiss} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-medium">Dismiss</button></div>
    <dl className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-slate-50 p-4"><dt className="text-sm text-slate-600">Current-month expenses</dt><dd className="mt-1 font-semibold text-slate-900">{formatMYR(impact.monthBeforeCents)} → {formatMYR(impact.monthAfterCents)}</dd></div>
      <div className="rounded-xl bg-slate-50 p-4"><dt className="text-sm text-slate-600">{impact.category} this month</dt><dd className="mt-1 font-semibold text-slate-900">{formatMYR(impact.categoryBeforeCents)} → {formatMYR(impact.categoryAfterCents)}</dd></div>
    </dl>
    {!impact.savedExpenseInCurrentMonth && <p className="mt-3 text-sm text-slate-600">This receipt is outside the current month, so these monthly totals did not increase.</p>}
    <div className="mt-4 text-sm text-slate-700">{observationLoading ? 'Checking deterministic observations…' : observation ? `Current deterministic observation: ${observation.title}` : observationError ? `Observation unavailable: ${observationError}` : 'No configured spending observation applies to the current records.'}</div>
    <div className="mt-4 border-t border-slate-100 pt-4"><button type="button" onClick={explain} disabled={working} className="min-h-11 rounded-xl border border-emerald-200 px-4 text-sm font-semibold text-emerald-800 disabled:opacity-50">{working ? 'Generating…' : 'Explain verified change'}</button>
      {working && statusText && <p role="status" className="mt-3 text-sm text-slate-600">{statusText}</p>}
      {explanationError && <p role="alert" className="mt-3 text-sm text-red-700">{explanationError}</p>}
      {explanation && <div className="mt-3 rounded-xl bg-emerald-50 p-4 text-sm"><p className="font-semibold text-emerald-900">AI explanation · Local Ollama server</p><p className="mt-1 text-emerald-950">{explanation.text}</p><p className="mt-2 text-xs text-emerald-800">Generated text; the totals above are the verified figures.</p></div>}
    </div>
  </section>
}
