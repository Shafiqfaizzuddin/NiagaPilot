export const MAX_RECEIPT_ITEMS = 20

export function parseQuantityToThousandths(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,3})(?:\.\d{1,3})?$/.test(value.trim())) {
    throw new Error('Enter a quantity with up to three decimal places.')
  }
  const [whole, fraction = ''] = value.trim().split('.')
  const quantity = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'))
  if (quantity <= 0) throw new Error('Quantity must be greater than zero.')
  return quantity
}

export function thousandthsToQuantityInput(value) {
  const whole = Math.floor(value / 1000)
  const fraction = String(value % 1000).padStart(3, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : String(whole)
}
