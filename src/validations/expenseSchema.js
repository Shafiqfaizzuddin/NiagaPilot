import { z } from 'zod'
import { EXPENSE_CATEGORY_VALUES, PAYMENT_METHODS } from '../config/expenseCategories'
import { isValidDateString } from '../utils/localDates'
import { parseRinggitToCents } from '../utils/money'
import { MAX_RECEIPT_ITEMS, parseQuantityToThousandths } from '../utils/receiptItems'

function taxToCents(value) {
  if (value === '') return null
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a valid RM tax amount.')
  const [ringgit, sen = ''] = value.trim().split('.')
  return Number(BigInt(ringgit) * 100n + BigInt(sen.padEnd(2, '0')))
}

const receiptItemSchema = z.object({
  name: z.string().trim().min(1, 'Enter the item name.').max(120, 'Keep the item name under 120 characters.'),
  quantity: z.string().refine((value) => { try { parseQuantityToThousandths(value); return true } catch { return false } }, 'Enter a positive quantity with up to three decimal places.'),
  unitPrice: z.string().refine((value) => { try { parseRinggitToCents(value); return true } catch { return false } }, 'Enter a positive RM unit price.'),
})

export const expenseFormSchema = z.object({
  description: z.string().trim().min(1, 'Enter a description.').max(120, 'Keep the description under 120 characters.'),
  amount: z.string().trim().refine((value) => {
    try { parseRinggitToCents(value); return true } catch { return false }
  }, 'Enter a positive RM amount with up to two decimal places.'),
  category: z.enum(EXPENSE_CATEGORY_VALUES, { error: 'Choose a category.' }),
  transactionDate: z.string().refine(isValidDateString, 'Choose a valid date.'),
  paymentMethod: z.union([z.enum(PAYMENT_METHODS), z.literal('')]),
  merchant: z.string().trim().max(120, 'Keep the merchant under 120 characters.'),
  notes: z.string().trim().max(500, 'Keep notes under 500 characters.'),
})

export const receiptExpenseFormSchema = expenseFormSchema.extend({
  lineItems: z.array(receiptItemSchema).max(MAX_RECEIPT_ITEMS, `Use at most ${MAX_RECEIPT_ITEMS} items.`).default([]),
  taxAmount: z.string().refine((value) => { try { taxToCents(value); return true } catch { return false } }, 'Enter a valid RM tax amount.').default(''),
}).superRefine((value, context) => {
  try {
    const taxCents = taxToCents(value.taxAmount)
    if (taxCents !== null && taxCents > parseRinggitToCents(value.amount)) {
      context.addIssue({ code: 'custom', path: ['taxAmount'], message: 'Tax cannot exceed the paid total.' })
    }
  } catch { /* Field refinements report invalid amounts. */ }
})

export function toExpenseFields(input) {
  const values = expenseFormSchema.parse(input)
  return {
    description: values.description,
    amountCents: parseRinggitToCents(values.amount),
    category: values.category,
    transactionDate: values.transactionDate,
    paymentMethod: values.paymentMethod,
    merchant: values.merchant,
    notes: values.notes,
  }
}

export function toReceiptExpenseFields(input) {
  const values = receiptExpenseFormSchema.parse(input)
  return {
    ...toExpenseFields(values),
    lineItems: values.lineItems.map((item) => ({
      name: item.name,
      quantityThousandths: parseQuantityToThousandths(item.quantity),
      unitPriceCents: parseRinggitToCents(item.unitPrice),
    })),
    taxAmountCents: taxToCents(values.taxAmount),
  }
}
