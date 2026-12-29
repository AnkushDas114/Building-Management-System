<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Db, HttpError};
use DateTimeImmutable as Date;

/** Electricity: a company on a floor has its own price per unit; units are entered day by day and billed. */
final class Electricity
{
    public const CYCLES = ['month' => 1, 'quarter' => 3, 'year' => 12];

    /**
     * A company's billing periods from $start up to the one containing $until. Each runs from its billing day
     * to the day before the next one; the invoice is raised on that next billing day.
     */
    public static function periods(string $start, string $cycle, int $billDay, string $until): array
    {
        $months = self::CYCLES[$cycle] ?? 1;
        $begin = new Date($start);
        $edge = $begin->setDate((int) $begin->format('Y'), (int) $begin->format('n'), $billDay);
        if ($edge > $begin) $edge = $edge->modify('-1 month');
        $list = [];
        for ($i = 0; $i < 240; $i++, $edge = $next) {
            $next = $edge->modify("+$months months");
            $from = max($start, $edge->format('Y-m-d'));
            $list[] = ['from' => $from, 'to' => $next->modify('-1 day')->format('Y-m-d'), 'bill_on' => $next->format('Y-m-d')];
            if ($next->format('Y-m-d') > $until) break;
        }
        return $list;
    }

    /** Invoice every finished period of the companies that asked for it to happen by itself. */
    public static function autoBill(string $today): int
    {
        $count = 0;
        foreach (Db::all('SELECT * FROM power_accounts WHERE active = 1 AND auto_bill = 1 AND billing_from IS NOT NULL AND billing_from <= ?', [$today]) as $a) {
            foreach (self::periods($a['billing_from'], $a['cycle'], (int) $a['bill_day'], $today) as $p) {
                if ($p['bill_on'] > $today) continue;
                // Wait for the last day's reading, but not more than three days.
                if ($today < (new Date($p['bill_on']))->modify('+3 days')->format('Y-m-d')
                    && !Db::value('SELECT 1 FROM power_entries WHERE account_id = ? AND entry_date >= ?', [$a['id'], $p['to']])) continue;
                $count += self::bill((int) $a['building_id'], $p['to'], $today, (int) $a['id'], $p['from']);
            }
        }
        return $count;
    }

    /**
     * Store the meter reading of one day. Units used are the difference from the reading before it.
     * A null reading removes the day. $resetStart is where a replaced meter started.
     */
    public static function record(array $account, string $date, ?string $reading, ?string $resetStart, ?int $userId): float
    {
        if ($date > date('Y-m-d')) throw HttpError::invalid('A date in the future cannot be entered.', ['date' => 'Date is in the future.']);
        return Db::tx(function () use ($account, $date, $reading, $resetStart, $userId) {
            $id = (int) $account['id'];
            Db::one('SELECT id FROM power_accounts WHERE id = ? FOR UPDATE', [$id]);
            $old = Db::one('SELECT * FROM power_entries WHERE account_id = ? AND entry_date = ?', [$id, $date]);
            $next = Db::one('SELECT * FROM power_entries WHERE account_id = ? AND entry_date > ? ORDER BY entry_date LIMIT 1', [$id, $date]);
            if (($old['invoice_id'] ?? null) || ($next['invoice_id'] ?? null)) {
                throw HttpError::invalid('This reading is already on a bill and cannot be changed.');
            }
            $previous = Db::value('SELECT reading FROM power_entries WHERE account_id = ? AND entry_date < ? ORDER BY entry_date DESC LIMIT 1', [$id, $date]) ?? $account['start_reading'];
            $units = 0.0;
            if ($reading === null && ($old['reset_start'] ?? null) !== null) {
                // The day a count restarted: clearing its reading keeps where it restarted.
                $reading = $old['reset_start'];
                Db::update('power_entries', (int) $old['id'], ['reading' => $reading, 'units' => 0]);
            } elseif ($reading === null) {
                Db::run('DELETE FROM power_entries WHERE account_id = ? AND entry_date = ?', [$id, $date]);
                $reading = $previous;
            } else {
                // A day that started a new count keeps it when its reading is corrected.
                $resetStart ??= $old['reset_start'] ?? null;
                $base = $resetStart ?? $previous;
                $units = round((float) $reading - (float) $base, 3);
                if ($units < 0) {
                    throw HttpError::invalid('The reading is lower than the previous one (' . (float) $base . '). If the meter was replaced, enter where the new meter started.', ['reading' => 'Lower than the previous reading.']);
                }
                Db::run(
                    'INSERT INTO power_entries (building_id, account_id, entry_date, reading, reset_start, units, entered_by) VALUES (?,?,?,?,?,?,?)
                     ON DUPLICATE KEY UPDATE reading = VALUES(reading), reset_start = VALUES(reset_start), units = VALUES(units), entered_by = VALUES(entered_by)',
                    [$account['building_id'], $id, $date, $reading, $resetStart, $units, $userId]
                );
            }
            // The following day is measured from this one.
            if ($next && $next['reset_start'] === null) {
                $used = round((float) $next['reading'] - (float) $reading, 3);
                if ($used < 0) throw HttpError::invalid('This is higher than the reading of a later day (' . (float) $next['reading'] . ').', ['reading' => 'Higher than a later reading.']);
                Db::update('power_entries', (int) $next['id'], ['units' => $used]);
            }
            return $units;
        });
    }

    /** One bill per company and floor for everything not billed yet, up to a date. */
    public static function bill(int $buildingId, string $upTo, string $today, ?int $accountId = null, ?string $since = null): int
    {
        return Db::tx(function () use ($buildingId, $upTo, $today, $accountId, $since) {
            $rows = Db::all(
                'SELECT e.id, e.units, e.entry_date, a.id AS account_id, a.tenant_id, a.rate, f.name AS floor_name
                 FROM power_entries e JOIN power_accounts a ON a.id = e.account_id JOIN floors f ON f.id = a.floor_id
                 WHERE e.building_id = ? AND e.invoice_id IS NULL AND e.entry_date <= ? AND (a.billing_from IS NULL OR e.entry_date >= a.billing_from)' . ($accountId ? ' AND a.id = ' . $accountId : '') . ($since ? ' AND e.entry_date >= ?' : '') . '
                 ORDER BY e.entry_date FOR UPDATE',
                $since ? [$buildingId, $upTo, $since] : [$buildingId, $upTo]
            );
            $groups = [];
            foreach ($rows as $row) $groups[$row['account_id']][] = $row;
            $count = 0;
            foreach ($groups as $entries) {
                $first = $entries[0];
                $from = $first['entry_date'];
                $to = $entries[count($entries) - 1]['entry_date'];
                $units = round(array_sum(array_map(fn ($e) => (float) $e['units'], $entries)), 3);
                $cents = (int) round($units * (float) $first['rate'] * 100);
                if ($cents <= 0) continue;
                $id = Billing::createInvoice([
                    'building_id' => $buildingId, 'tenant_id' => $first['tenant_id'], 'kind' => 'electricity',
                    'period_start' => $from, 'period_end' => $to, 'issue_date' => $today,
                    'due_date' => (new Date($today))->modify('+7 days')->format('Y-m-d'),
                ], [['description' => "Electricity, {$first['floor_name']}, $from to $to (units)", 'quantity' => $units, 'rate' => (string) $first['rate'], 'amount' => $cents]]);
                $ids = array_column($entries, 'id');
                Db::run('UPDATE power_entries SET invoice_id = ?, rate = ? WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', [$id, $first['rate'], ...$ids]);
                $count++;
            }
            return $count;
        });
    }
}
