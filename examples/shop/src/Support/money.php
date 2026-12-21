<?php

declare(strict_types=1);

namespace Shop\Support;

function money(int $cents): string
{
    return number_format($cents / 100, 2, ',', '.') . ' €';
}
