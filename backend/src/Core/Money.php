<?php
declare(strict_types=1);
namespace App\Core;

/** All arithmetic happens in integer cents; DECIMAL strings go in and out of the database. */
final class Money
{
    public static function cents(mixed $amount): int { return (int) round(((float) $amount) * 100); }
    public static function str(int $cents): string { return number_format($cents / 100, 2, '.', ''); }
    public static function percent(int $cents, mixed $percent): int { return (int) round($cents * (float) $percent / 100); }

    /** Rupees with Indian digit grouping: 12,34,567.50 */
    public static function rupees(int $cents): string
    {
        [$whole, $paise] = explode('.', number_format(abs($cents) / 100, 2, '.', ''));
        $head = substr($whole, 0, -3);
        if ($head !== '') $whole = preg_replace('/\B(?=(\d{2})+$)/', ',', $head) . ',' . substr($whole, -3);
        return ($cents < 0 ? '-' : '') . "₹$whole.$paise";
    }
}
