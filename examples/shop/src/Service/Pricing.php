<?php

declare(strict_types=1);

namespace Shop\Service;

use Shop\Support\Discount;

final class Pricing
{
    private const UNIT_PRICE = 1500;

    public function total(int $items): int
    {
        $subtotal = $items * self::UNIT_PRICE;

        return Discount::apply($subtotal);
    }
}
