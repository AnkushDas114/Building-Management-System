<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Request, Validator};
use App\Services\{Access, Audit, Electricity as Power};

final class Electricity
{
    private static function account(Request $r, int $id): array
    {
        $account = Db::find('power_accounts', $id, 'Company');
        Access::building($r->user, (int) $account['building_id']);
        return $account;
    }

    /** The entry page for one building and day: its floors and the companies on them. */
    public static function overview(Request $r): array
    {
        $buildingId = $r->int('building_id');
        Access::building($r->user, $buildingId);
        $date = Validator::isDate($r->str('date')) ? $r->str('date') : date('Y-m-d');
        $companies = Db::all(
            'SELECT a.id, a.floor_id, a.tenant_id, t.name, a.rate, a.joined_on, a.billing_from, a.cycle, a.bill_day, a.auto_bill, d.reading, d.units, d.invoice_id,
               COALESCE(d.reset_start, (SELECT p.reading FROM power_entries p WHERE p.account_id = a.id AND p.entry_date < ? ORDER BY p.entry_date DESC LIMIT 1), a.start_reading) AS previous,
               COALESCE(SUM(IF(e.invoice_id IS NULL AND (a.billing_from IS NULL OR e.entry_date >= a.billing_from), e.units, 0)), 0) AS unbilled_units,
               MIN(IF(e.invoice_id IS NULL, e.entry_date, NULL)) AS unbilled_from
             FROM power_accounts a JOIN tenants t ON t.id = a.tenant_id
             LEFT JOIN power_entries d ON d.account_id = a.id AND d.entry_date = ?
             LEFT JOIN power_entries e ON e.account_id = a.id AND e.entry_date <= ?
             WHERE a.building_id = ? AND a.active = 1
             GROUP BY a.id, a.floor_id, a.tenant_id, t.name, a.rate, a.joined_on, a.billing_from, a.cycle, a.bill_day, a.auto_bill, a.start_reading, d.reading, d.reset_start, d.units, d.invoice_id ORDER BY t.name',
            [$date, $date, $date, $buildingId]
        );
        foreach ($companies as &$c) {
            $c['unbilled_amount'] = round((float) $c['unbilled_units'] * (float) $c['rate'], 2);
            // The period running on the chosen date (the first one, if billing has not started yet).
            $start = $c['billing_from'] ?? $c['joined_on'] ?? $date;
            $periods = Power::periods($start, $c['cycle'], (int) $c['bill_day'], max($start, $date));
            $c['period'] = end($periods);
        }
        unset($c);
        return [
            'floors' => Db::all('SELECT id, name, level FROM floors WHERE building_id = ? ORDER BY level', [$buildingId]),
            'companies' => $companies,
            // Companies renting a unit on a floor that have no price there yet. They show up on their own.
            'renters' => Db::all(
                'SELECT u.floor_id, t.id AS tenant_id, t.name, GROUP_CONCAT(u.number ORDER BY u.number SEPARATOR ", ") AS units, MIN(l.start_date) AS since
                 FROM leases l JOIN units u ON u.id = l.unit_id JOIN tenants t ON t.id = l.tenant_id
                 WHERE l.building_id = ? AND ' . Property::current('l') . '
                   AND NOT EXISTS (SELECT 1 FROM power_accounts a WHERE a.floor_id = u.floor_id AND a.tenant_id = t.id AND a.active = 1)
                 GROUP BY u.floor_id, t.id, t.name ORDER BY t.name',
                [$buildingId]
            ),
        ];
    }

    public static function addCompany(Request $r): array
    {
        $in = $r->validate(['floor_id' => 'required|int', 'name' => 'required|string:150', 'rate' => 'required|number:0', 'reading' => 'required|number:0'] + self::SETTINGS);
        $settings = self::settings($in);
                if ((float) $in['rate'] <= 0) throw HttpError::invalid('The price per unit must be more than zero.', ['rate' => 'Must be more than zero.']);
        $floor = Db::find('floors', (int) $in['floor_id'], 'Floor');
        Access::building($r->user, (int) $floor['building_id']);
        $id = Db::tx(function () use ($in, $floor, $settings) {
            $name = trim((string) $in['name']);
            $tenant = Db::value('SELECT id FROM tenants WHERE building_id = ? AND name = ?', [$floor['building_id'], $name])
                ?: Db::insert('tenants', ['building_id' => $floor['building_id'], 'name' => $name, 'email' => '']);
            $old = Db::one('SELECT * FROM power_accounts WHERE floor_id = ? AND tenant_id = ?', [$floor['id'], $tenant]);
            if ($old && $old['active']) throw HttpError::invalid('This company is already on this floor.', ['name' => 'Already on this floor.']);
            if ($old) {
                Db::update('power_accounts', (int) $old['id'], ['active' => 1, 'rate' => $in['rate']] + $settings);
                // Count from the reading entered now, not from where the company stopped before.
                Db::run(
                    'INSERT INTO power_entries (building_id, account_id, entry_date, reading, reset_start, units, entered_by)
                     SELECT building_id, id, CURDATE(), ?, ?, 0, NULL FROM power_accounts WHERE id = ?
                     ON DUPLICATE KEY UPDATE reading = IF(invoice_id IS NULL, VALUES(reading), reading), reset_start = IF(invoice_id IS NULL, VALUES(reset_start), reset_start), units = IF(invoice_id IS NULL, 0, units)',
                    [$in['reading'], $in['reading'], $old['id']]
                );
                return (int) $old['id'];
            }
            return Db::insert('power_accounts', ['building_id' => $floor['building_id'], 'floor_id' => $floor['id'], 'tenant_id' => $tenant, 'rate' => $in['rate'], 'start_reading' => $in['reading']] + $settings);
        });
        Audit::log($r->user, 'create', 'power_company', $id, $in);
        return ['id' => $id];
    }

    private const SETTINGS = ['joined_on' => 'date', 'billing_from' => 'date', 'cycle' => 'string:10', 'bill_day' => 'int', 'auto_bill' => 'int'];

    /** The billing fields that were sent, checked against what is already stored. */
    private static function settings(array $in, ?array $old = null): array
    {
        $set = [];
        foreach (array_keys(self::SETTINGS) as $key) {
            if (isset($in[$key]) && $in[$key] !== '') $set[$key] = $in[$key];
        }
        if (!$old) {
            $set += ['joined_on' => date('Y-m-d')];
            // Without an explicit date, billing starts the day the company joined.
            if (isset($in['joined_on'])) $set += ['billing_from' => $set['joined_on']];
        }
        if (isset($set['cycle']) && !isset(Power::CYCLES[$set['cycle']])) throw HttpError::invalid('Choose monthly, quarterly or yearly.', ['cycle' => 'Not a choice.']);
        if (isset($set['bill_day']) && ((int) $set['bill_day'] < 1 || (int) $set['bill_day'] > 28)) throw HttpError::invalid('The billing day must be 1 to 28.', ['bill_day' => 'Choose 1 to 28.']);
        if (isset($set['auto_bill'])) $set['auto_bill'] = (int) (bool) $set['auto_bill'];
        $joined = $set['joined_on'] ?? $old['joined_on'] ?? null;
        $from = $set['billing_from'] ?? $old['billing_from'] ?? null;
        if ($joined && $from && $from < $joined) throw HttpError::invalid('Billing cannot start before the company joined.', ['billing_from' => 'Before the joining date.']);
        return $set;
    }

    /** Price and billing settings. A change applies to everything not invoiced yet. */
    public static function setRate(Request $r): array
    {
        $account = self::account($r, $r->id);
        $in = $r->validate(['rate' => 'required|number:0'] + self::SETTINGS);
        if ((float) $in['rate'] <= 0) throw HttpError::invalid('The price per unit must be more than zero.', ['rate' => 'Must be more than zero.']);
        Db::update('power_accounts', $r->id, ['rate' => $in['rate']] + self::settings($in, $account));
        Audit::log($r->user, 'update', 'power_company', $r->id, $in);
        return ['id' => $r->id];
    }

    public static function removeCompany(Request $r): array
    {
        $account = self::account($r, $r->id);
        if (Db::value('SELECT 1 FROM power_entries WHERE account_id = ? AND invoice_id IS NULL AND units > 0 AND entry_date >= ? LIMIT 1', [$r->id, $account['billing_from'] ?? '1000-01-01'])) {
            throw HttpError::invalid('This company has units that are not billed yet. Create the bill first.');
        }
        // Keep the history of a company that has been billed.
        if (Db::value('SELECT 1 FROM power_entries WHERE account_id = ? AND invoice_id IS NOT NULL LIMIT 1', [$r->id])) {
            Db::update('power_accounts', $r->id, ['active' => 0]);
        } else {
            Db::run('DELETE FROM power_accounts WHERE id = ?', [$r->id]);
        }
        Audit::log($r->user, 'delete', 'power_company', $r->id);
        return ['ok' => true];
    }

    public static function saveEntry(Request $r): array
    {
        $in = $r->validate(['company_id' => 'required|int', 'date' => 'required|date', 'reading' => 'number:0', 'reset_start' => 'number:0']);
        $account = self::account($r, (int) $in['company_id']);
        $units = Power::record($account, $in['date'], isset($in['reading']) ? (string) $in['reading'] : null, isset($in['reset_start']) ? (string) $in['reset_start'] : null, (int) $r->user['id']);
        Audit::log($r->user, 'entry', 'power_company', (int) $account['id'], $in);
        return ['units' => $units];
    }

    /** Every company's billing periods since billing started, with what is invoiced. */
    public static function periods(Request $r): array
    {
        $buildingId = $r->int('building_id');
        Access::building($r->user, $buildingId);
        $accounts = Db::all(
            'SELECT a.*, t.name AS company, f.name AS floor_name
             FROM power_accounts a JOIN tenants t ON t.id = a.tenant_id JOIN floors f ON f.id = a.floor_id
             WHERE a.building_id = ? ORDER BY f.level, t.name',
            [$buildingId]
        );
        $entries = [];
        foreach (Db::all('SELECT e.account_id, e.entry_date, e.reading, e.units, e.rate, i.number FROM power_entries e LEFT JOIN invoices i ON i.id = e.invoice_id
                          WHERE e.building_id = ? ORDER BY e.entry_date', [$buildingId]) as $e) $entries[$e['account_id']][] = $e;

        $rows = [];
        foreach ($accounts as $a) {
            $mine = $entries[$a['id']] ?? [];
            if (!$a['active'] && !$mine) continue;
            $billingFrom = $a['billing_from'] ?? min(array_filter([$a['joined_on'], $mine[0]['entry_date'] ?? null]) ?: [date('Y-m-d')]);
            // Anything already invoiced stays visible, even if the billing date was moved later.
            $invoiced = array_values(array_filter($mine, fn ($e) => $e['number'] !== null));
            $start = min($billingFrom, $invoiced[0]['entry_date'] ?? $billingFrom);
            $until = max($start, $a['active'] ? date('Y-m-d') : end($mine)['entry_date']);
            foreach (Power::periods($start, $a['cycle'], (int) $a['bill_day'], $until) as $p) {
                $inside = array_values(array_filter($mine, fn ($e) => $e['entry_date'] >= $p['from'] && $e['entry_date'] <= $p['to']
                    && ($e['number'] !== null || $e['entry_date'] >= $billingFrom)));
                $before = array_filter($mine, fn ($e) => $e['entry_date'] < ($inside[0]['entry_date'] ?? $p['from']));
                $opening = (float) ($before ? end($before)['reading'] : $a['start_reading']);
                $open = array_filter($inside, fn ($e) => $e['number'] === null);
                $sum = fn (array $list) => round(array_sum(array_map(fn ($e) => (float) $e['units'], $list)), 3);
                // Rounded once per price, exactly as an invoice rounds it.
                $byRate = [];
                foreach ($inside as $e) $byRate[(string) ($e['rate'] ?? $a['rate'])] = ($byRate[(string) ($e['rate'] ?? $a['rate'])] ?? 0) + (float) $e['units'];
                $rows[] = $p + [
                    'company_id' => (int) $a['id'], 'company' => $a['company'], 'floor_name' => $a['floor_name'],
                    'joined_on' => $a['joined_on'], 'billing_from' => $billingFrom, 'cycle' => $a['cycle'], 'auto_bill' => (int) $a['auto_bill'],
                    'first' => $p['from'] === $start,
                    'opening' => $opening, 'closing' => $inside ? (float) end($inside)['reading'] : $opening,
                    'units' => $sum($inside), 'unbilled_units' => $sum($open),
                    'amount' => round(array_sum(array_map(fn ($rate, $units) => round(round($units, 3) * (float) $rate, 2), array_keys($byRate), $byRate)), 2),
                    'unbilled_amount' => round($sum($open) * (float) $a['rate'], 2),
                    'invoices' => implode(', ', array_unique(array_filter(array_column($inside, 'number')))),
                ];
            }
        }
        usort($rows, fn ($x, $y) => strcmp($y['from'], $x['from']));
        return $rows;
    }

    /** Day by day history. A company sees only its own. */
    public static function history(Request $r): array
    {
        Access::billing($r->user);
        [$where, $params] = Access::scope($r->user, 'a', $r->int('building_id'));
        return Db::all(
            "SELECT e.id, e.entry_date, e.reading, e.units, COALESCE(e.rate, a.rate) AS rate, IF((e.invoice_id IS NULL AND a.billing_from IS NOT NULL AND e.entry_date < a.billing_from), 0, ROUND(e.units * COALESCE(e.rate, a.rate), 2)) AS amount, (e.invoice_id IS NULL AND a.billing_from IS NOT NULL AND e.entry_date < a.billing_from) AS free,
               e.invoice_id, t.name AS company, f.name AS floor_name, a.floor_id, a.id AS company_id
             FROM power_entries e JOIN power_accounts a ON a.id = e.account_id JOIN tenants t ON t.id = a.tenant_id JOIN floors f ON f.id = a.floor_id
             WHERE $where ORDER BY e.entry_date DESC, f.level, t.name LIMIT 1000",
            $params
        );
    }

    public static function bill(Request $r): array
    {
        $in = $r->validate(['building_id' => 'required|int', 'date' => 'required|date', 'company_id' => 'int', 'from' => 'date']);
        Access::building($r->user, (int) $in['building_id']);
        $count = Power::bill((int) $in['building_id'], $in['date'], date('Y-m-d'), empty($in['company_id']) ? null : (int) $in['company_id'], $in['from'] ?? null);
        Audit::log($r->user, 'bill', 'electricity', null, $in + ['invoices' => $count]);
        return ['created' => $count];
    }
}
