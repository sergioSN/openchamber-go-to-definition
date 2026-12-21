package calls;

import pricing.Pricing;

public class Receipt {
    public int amount(int items) {
        return Pricing.total(items);
    }
}
