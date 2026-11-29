import { formatMYR } from '../../utils/money'
import { thousandthsToQuantityInput } from '../../utils/receiptItems'

export function ReceiptLineDetails({ expense }) {
  if (!expense.lineItems?.length && expense.taxAmountCents == null) return null

  return <details className="mt-2 text-xs text-slate-600">
    <summary className="cursor-pointer font-medium text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500">View items and tax</summary>
    <div className="mt-2 space-y-2" aria-label={`Items and tax for ${expense.description}`}>
      {expense.lineItems?.length > 0 && <ul className="space-y-1">{expense.lineItems.map((item, index) => <li key={`${index}-${item.name}`} className="break-words">{item.name} · {thousandthsToQuantityInput(item.quantityThousandths)} × {formatMYR(item.unitPriceCents)} each</li>)}</ul>}
      {expense.taxAmountCents != null && <p>Tax shown: {formatMYR(expense.taxAmountCents)} (included in paid total)</p>}
    </div>
  </details>
}
