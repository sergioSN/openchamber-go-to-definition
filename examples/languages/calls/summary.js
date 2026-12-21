import { subtotal as cost } from '../pricing/amount.js'

export const summary = (items) => cost(items)
