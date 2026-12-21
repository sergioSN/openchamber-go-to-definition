package calls

import "example.org/shop/pricing"

func Receipt(items int) int {
	return pricing.Total(items)
}
