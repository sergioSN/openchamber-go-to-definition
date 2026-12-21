import { calculate as total } from '../pricing/price'

export function receipt(items: number) {
  return total(items)
}
