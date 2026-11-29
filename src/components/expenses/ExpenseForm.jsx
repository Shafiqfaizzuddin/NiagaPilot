import { zodResolver } from '@hookform/resolvers/zod'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from '../../config/expenseCategories'
import { localDateString } from '../../utils/localDates'
import { centsToRinggitInput } from '../../utils/money'
import { expenseFormSchema, receiptExpenseFormSchema } from '../../validations/expenseSchema'
import { MAX_RECEIPT_ITEMS, thousandthsToQuantityInput } from '../../utils/receiptItems'

const inputClass = 'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 aria-invalid:border-red-400'

export function ExpenseForm({ expense, draft, onSave, onCancel }) {
  const itemized = Boolean(draft) || expense?.source === 'receipt'
  const { register, handleSubmit, control, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(itemized ? receiptExpenseFormSchema : expenseFormSchema),
    defaultValues: {
      description: expense?.description || draft?.description || '',
      amount: expense ? centsToRinggitInput(expense.amountCents) : draft?.amount || '',
      category: expense?.category || draft?.category || '',
      transactionDate: expense?.transactionDate || draft?.transactionDate || (draft ? '' : localDateString()),
      paymentMethod: expense?.paymentMethod || draft?.paymentMethod || '',
      merchant: expense?.merchant || draft?.merchant || '',
      notes: expense?.notes || draft?.notes || '',
      lineItems: expense?.lineItems?.map((item) => ({ name: item.name, quantity: thousandthsToQuantityInput(item.quantityThousandths), unitPrice: centsToRinggitInput(item.unitPriceCents) })) || draft?.lineItems || [],
      taxAmount: expense?.taxAmountCents != null ? centsToRinggitInput(expense.taxAmountCents) : draft?.taxAmount || '',
    },
  })
  const { fields: lineItems, append, remove } = useFieldArray({ control, name: 'lineItems' })
  const values = useWatch({ control })
  const reviewHint = (field) => draft && !values?.[field] && <span className="ml-2 rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Missing or uncertain</span>
  const itemHint = (index, field) => draft && !values?.lineItems?.[index]?.[field] && <span className="ml-2 text-xs font-medium text-amber-800">Missing or uncertain</span>

  return (
    <form noValidate onSubmit={handleSubmit(onSave)} className="space-y-4">
      <div>
        <label htmlFor="expense-description" className="mb-1 block text-sm font-medium">Description *{reviewHint('description')}</label>
        <input id="expense-description" autoFocus maxLength={120} placeholder="e.g. Cooking oil" aria-invalid={Boolean(errors.description)} className={inputClass} {...register('description')} />
        {errors.description && <p role="alert" className="mt-1 text-xs text-red-600">{errors.description.message}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="expense-amount" className="mb-1 block text-sm font-medium">Amount (RM) *{reviewHint('amount')}</label>
          <input id="expense-amount" inputMode="decimal" placeholder="25.50" aria-invalid={Boolean(errors.amount)} className={inputClass} {...register('amount')} />
          {errors.amount && <p role="alert" className="mt-1 text-xs text-red-600">{errors.amount.message}</p>}
          {itemized && <p className="mt-1 text-xs text-slate-500">Final amount paid, including any tax. Tax is recorded separately for detail.</p>}
        </div>
        <div>
          <label htmlFor="expense-category" className="mb-1 block text-sm font-medium">Category *{reviewHint('category')}</label>
          <select id="expense-category" aria-invalid={Boolean(errors.category)} className={inputClass} {...register('category')}>
            <option value="">Choose a category</option>
            {EXPENSE_CATEGORIES.map(({ value }) => <option key={value} value={value}>{value}</option>)}
          </select>
          {errors.category && <p role="alert" className="mt-1 text-xs text-red-600">{errors.category.message}</p>}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="expense-date" className="mb-1 block text-sm font-medium">Transaction date *{reviewHint('transactionDate')}</label>
          <input id="expense-date" type="date" aria-invalid={Boolean(errors.transactionDate)} className={inputClass} {...register('transactionDate')} />
          {errors.transactionDate && <p role="alert" className="mt-1 text-xs text-red-600">{errors.transactionDate.message}</p>}
        </div>
        <div>
          <label htmlFor="expense-payment" className="mb-1 block text-sm font-medium">Payment method{reviewHint('paymentMethod')}</label>
          <select id="expense-payment" className={inputClass} {...register('paymentMethod')}>
            <option value="">Not specified</option>
            {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="expense-merchant" className="mb-1 block text-sm font-medium">Merchant / supplier{reviewHint('merchant')}</label>
        <input id="expense-merchant" maxLength={120} placeholder="Optional" aria-invalid={Boolean(errors.merchant)} className={inputClass} {...register('merchant')} />
        {errors.merchant && <p role="alert" className="mt-1 text-xs text-red-600">{errors.merchant.message}</p>}
      </div>
      {itemized && <section aria-labelledby="expense-items-title" className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 id="expense-items-title" className="font-semibold text-slate-900">Purchased items</h3><p className="mt-1 text-xs text-slate-600">Review each item, quantity, and price per item. Remove rows the model got wrong.</p></div><button type="button" disabled={lineItems.length >= MAX_RECEIPT_ITEMS} onClick={() => append({ name: '', quantity: '1', unitPrice: '' })} className="min-h-11 rounded-xl border border-emerald-300 bg-white px-4 text-sm font-semibold text-emerald-700 disabled:opacity-50">Add item</button></div>
        {lineItems.length === 0 && <p className="text-sm text-amber-800">No individual items were detected. Add them if they are readable on the receipt.</p>}
        {lineItems.map((item, index) => <div key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-3 flex items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">Item {index + 1}</h4><button type="button" onClick={() => remove(index)} className="min-h-11 rounded-lg px-3 text-sm font-medium text-red-700 hover:bg-red-50">Remove item {index + 1}</button></div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div><label htmlFor={`expense-item-${index}-name`} className="mb-1 block text-sm font-medium">Item name{itemHint(index, 'name')}</label><input id={`expense-item-${index}-name`} maxLength={120} aria-invalid={Boolean(errors.lineItems?.[index]?.name)} className={inputClass} {...register(`lineItems.${index}.name`)} />{errors.lineItems?.[index]?.name && <p role="alert" className="mt-1 text-xs text-red-600">{errors.lineItems[index].name.message}</p>}</div>
            <div><label htmlFor={`expense-item-${index}-quantity`} className="mb-1 block text-sm font-medium">Quantity{itemHint(index, 'quantity')}</label><input id={`expense-item-${index}-quantity`} inputMode="decimal" aria-invalid={Boolean(errors.lineItems?.[index]?.quantity)} className={inputClass} {...register(`lineItems.${index}.quantity`)} />{errors.lineItems?.[index]?.quantity && <p role="alert" className="mt-1 text-xs text-red-600">{errors.lineItems[index].quantity.message}</p>}</div>
            <div><label htmlFor={`expense-item-${index}-price`} className="mb-1 block text-sm font-medium">Unit price (RM){itemHint(index, 'unitPrice')}</label><input id={`expense-item-${index}-price`} inputMode="decimal" aria-invalid={Boolean(errors.lineItems?.[index]?.unitPrice)} className={inputClass} {...register(`lineItems.${index}.unitPrice`)} />{errors.lineItems?.[index]?.unitPrice && <p role="alert" className="mt-1 text-xs text-red-600">{errors.lineItems[index].unitPrice.message}</p>}</div>
          </div>
        </div>)}
        {errors.lineItems?.root && <p role="alert" className="text-xs text-red-600">{errors.lineItems.root.message}</p>}
        <div><label htmlFor="expense-tax" className="mb-1 block text-sm font-medium">Tax shown on receipt (RM){reviewHint('taxAmount')}</label><input id="expense-tax" inputMode="decimal" placeholder="Leave blank if not shown" aria-invalid={Boolean(errors.taxAmount)} className={inputClass} {...register('taxAmount')} />{errors.taxAmount && <p role="alert" className="mt-1 text-xs text-red-600">{errors.taxAmount.message}</p>}<p className="mt-1 text-xs text-slate-500">This is part of the paid total; it is not added again.</p></div>
      </section>}
      <div>
        <label htmlFor="expense-notes" className="mb-1 block text-sm font-medium">Notes{reviewHint('notes')}</label>
        <textarea id="expense-notes" rows={3} maxLength={500} aria-invalid={Boolean(errors.notes)} className={`${inputClass} py-3`} {...register('notes')} />
        {errors.notes && <p role="alert" className="mt-1 text-xs text-red-600">{errors.notes.message}</p>}
      </div>
      <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={isSubmitting} className="min-h-11 rounded-xl border border-slate-200 px-5 text-sm font-semibold text-slate-700">Cancel</button>
        <button type="submit" disabled={isSubmitting} className="min-h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{isSubmitting ? 'Saving…' : expense ? 'Save changes' : 'Save expense'}</button>
      </div>
    </form>
  )
}
