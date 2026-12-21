using Shop.pricing;

namespace Shop.calls;

public class Receipt
{
    public int Amount(int items) => Pricing.Total(items);
}
