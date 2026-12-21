import { subtotal } from './amount.js'

export function calculate(items: number) {
  return subtotal(items) * 1.21
}
