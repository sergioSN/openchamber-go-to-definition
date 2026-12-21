<?php

declare(strict_types=1);

namespace Shop\Controller;

use Shop\Service\Pricing;
use function Shop\Support\money as formatPrice;

final class Checkout
{
    public function __construct(
        private readonly Pricing $pricing,
    ) {}

    public function receipt(int $items): string
    {
        $total = $this->pricing->total($items);

        return formatPrice($total);
    }
}
