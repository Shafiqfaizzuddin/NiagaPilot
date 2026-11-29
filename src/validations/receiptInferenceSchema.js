import { z } from 'zod'
import { EXPENSE_CATEGORY_VALUES, PAYMENT_METHODS } from '../config/expenseCategories.js'
import { isValidDateString } from '../utils/localDates.js'
import { MAX_RECEIPT_ITEMS, parseQuantityToThousandths } from '../utils/receiptItems.js'

const categoryValues = [...EXPENSE_CATEGORY_VALUES, '']
export const RECEIPT_SCHEMA_VERSION = 2
const optionalMoney = z.string().regex(/^(?:|(?:0|[1-9]\d{0,8})\.\d{2})$/, 'Invalid receipt amount.')
const inferredItem = z.object({
  name: z.string().trim().max(120),
  quantity: z.string().refine((value) => { try { return value === '' || parseQuantityToThousandths(value) > 0 } catch { return false } }),
  unitPrice: optionalMoney,
}).strict()

export const receiptInferenceSchema = z.object({
  description: z.string().trim().max(120),
  merchant: z.string().trim().max(120),
  transactionDate: z.string().refine((value) => value === '' || isValidDateString(value), 'Invalid receipt date.'),
  totalAmount: optionalMoney,
  items: z.array(inferredItem).max(MAX_RECEIPT_ITEMS),
  taxAmount: optionalMoney,
  currency: z.string().regex(/^(?:|[A-Z]{3})$/, 'Invalid currency code.'),
  possibleExpenseCategory: z.enum(categoryValues),
  paymentMethod: z.enum([...PAYMENT_METHODS, '']),
}).strict().superRefine((value, context) => {
  if (value.totalAmount && Number(value.totalAmount) <= 0) {
    context.addIssue({ code: 'custom', path: ['totalAmount'], message: 'Amount must be positive.' })
  }
  if (value.taxAmount && value.totalAmount && Number(value.taxAmount) > Number(value.totalAmount)) {
    context.addIssue({ code: 'custom', path: ['taxAmount'], message: 'Tax cannot exceed the paid total.' })
  }
})

export function parseReceiptInference(text) {
  let value
  try { value = JSON.parse(text) } catch { throw new Error('The model returned malformed JSON. Try again.') }
  const result = receiptInferenceSchema.safeParse(value)
  if (!result.success) throw new Error('The model returned invalid receipt fields. Try again.')
  return result.data
}

export function toReceiptExpenseDraft(fields) {
  return {
    description: fields.description,
    merchant: fields.merchant,
    transactionDate: fields.transactionDate,
    category: fields.possibleExpenseCategory,
    amount: fields.currency === 'MYR' ? fields.totalAmount : '',
    paymentMethod: fields.paymentMethod,
    notes: '',
    lineItems: (fields.items || []).map((item) => ({ ...item, unitPrice: fields.currency === 'MYR' ? item.unitPrice : '' })),
    taxAmount: fields.currency === 'MYR' ? fields.taxAmount || '' : '',
  }
}
