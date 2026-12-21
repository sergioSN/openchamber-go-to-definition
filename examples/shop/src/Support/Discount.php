<?php

declare(strict_types=1);

namespace Shop\Support;

final class Discount
{
    public static function apply(int $cents): int
    {
        return $cents >= 5000 ? $cents - 500 : $cents;
    }
}
