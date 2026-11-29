const normalizeMerchant = (value) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

function malaysiaMonth(date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit' }).formatToParts(date)
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`
}

export function matchingExpense(expenses, fields) {
  const merchant = normalizeMerchant(fields.merchant)
  if (!merchant) return null
  return expenses.find((expense) => normalizeMerchant(expense.merchant || '') === merchant &&
    expense.transactionDate === fields.transactionDate && expense.amountCents === fields.amountCents) || null
}

function monthTotal(expenses, month, category) {
  return expenses.filter((expense) => expense.transactionDate.startsWith(month) &&
    (!category || expense.category === category))
    .reduce((total, expense) => total + BigInt(expense.amountCents), 0n)
}

export function verifiedReceiptImpact(before, current, expenseId, today = new Date()) {
  const saved = current.find((expense) => expense.id === expenseId)
  if (!saved) return null
  const month = malaysiaMonth(today)
  return {
    month,
    category: saved.category,
    monthBeforeCents: monthTotal(before, month),
    monthAfterCents: monthTotal(current, month),
    categoryBeforeCents: monthTotal(before, month, saved.category),
    categoryAfterCents: monthTotal(current, month, saved.category),
    savedExpenseInCurrentMonth: saved.transactionDate.startsWith(month),
  }
}
