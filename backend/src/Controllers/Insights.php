<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, Request};
use App\Services\Access;

final class Insights
{
    /** Building ids to report on, and their shared currency (null when they differ). */
    private static function selection(Request $r): array
    {
        $ids = Access::buildingIds($r->user);
        if ($r->int('building_id')) $ids = array_values(array_intersect($ids, [$r->int('building_id')]));
        $in = implode(',', $ids ?: [0]);
        $currencies = array_column(Db::all("SELECT DISTINCT currency FROM buildings WHERE id IN ($in)"), 'currency');
        return [$in, count($currencies) === 1 ? $currencies[0] : null];
    }

    private static function months(int $n): array
    {
        $out = [];
        $first = new \DateTimeImmutable('first day of this month');
        for ($i = $n - 1; $i >= 0; $i--) $out[] = $first->modify("-$i months")->format('Y-m');
        return $out;
    }

    private static function revenue(string $in, int $n): array
    {
        $since = self::months($n)[0] . '-01';
        $billed = array_column(Db::all("SELECT DATE_FORMAT(issue_date,'%Y-%m') m, SUM(total - credited) v FROM invoices WHERE building_id IN ($in) AND status <> 'void' AND issue_date >= ? GROUP BY m", [$since]), 'v', 'm');
        $paid = array_column(Db::all("SELECT DATE_FORMAT(paid_on,'%Y-%m') m, SUM(amount) v FROM payments WHERE building_id IN ($in) AND paid_on >= ? GROUP BY m", [$since]), 'v', 'm');
        $spent = array_column(Db::all("SELECT DATE_FORMAT(spent_on,'%Y-%m') m, SUM(amount) v FROM expenses WHERE building_id IN ($in) AND spent_on >= ? GROUP BY m", [$since]), 'v', 'm');
        return array_map(fn ($m) => ['month' => $m, 'billed' => (float) ($billed[$m] ?? 0), 'collected' => (float) ($paid[$m] ?? 0), 'expenses' => (float) ($spent[$m] ?? 0)], self::months($n));
    }

    public static function dashboard(Request $r): array
    {
        $u = $r->user;
        [$in, $currency] = self::selection($r);

        if ($u['role'] === 'technician') {
            return ['role' => 'technician', 'jobs' => Db::all("SELECT q.id, q.title, q.priority, q.status, q.due_at, b.name AS building_name FROM requests q JOIN buildings b ON b.id = q.building_id WHERE q.assigned_to = ? AND q.status NOT IN ('resolved','closed') ORDER BY q.due_at", [$u['id']])];
        }

        if (Access::isTenant($u)) {
            $tid = (int) $u['tenant_id'];
            $money = $u['role'] === 'tenant_admin' || $u['can_view_bills'];
            $data = [
                'role' => 'tenant', 'currency' => $currency,
                'requests' => Db::all("SELECT id, title, status, priority FROM requests WHERE tenant_id = ? AND status <> 'closed' ORDER BY id DESC LIMIT 5", [$tid]),
                'announcements' => array_slice(Office::announcements($r), 0, 3),
            ];
            if ($money) {
                $data['balance'] = Db::value("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial')", [$tid]);
                $data['overdue'] = Db::value("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial') AND due_date < CURDATE()", [$tid]);
                $data['due_by_type'] = Db::all("SELECT IF(kind IN ('rent','electricity'), kind, 'other') AS kind, SUM(total - paid - credited) AS amount, COUNT(*) AS bills FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial') GROUP BY 1", [$tid]);
                $data['paid_year'] = Db::value('SELECT COALESCE(SUM(amount),0) FROM payments WHERE tenant_id = ? AND paid_on >= DATE_FORMAT(CURDATE(), \'%Y-01-01\')', [$tid]);
                $data['recent_payments'] = Db::all('SELECT id, receipt_no, amount, paid_on FROM payments WHERE tenant_id = ? ORDER BY paid_on DESC, id DESC LIMIT 4', [$tid]);
                $data['rentals'] = Db::all('SELECT l.id, u.number AS unit_number, f.name AS floor_name, l.rent_amount + l.service_charge AS monthly, l.end_date FROM leases l JOIN units u ON u.id = l.unit_id JOIN floors f ON f.id = u.floor_id WHERE l.tenant_id = ? AND ' . Property::current('l'), [$tid]);
                $data['open_invoices'] = Db::all("SELECT id, number, kind, due_date, period_start, period_end, due_date < CURDATE() AS overdue, total - paid - credited AS balance FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial') ORDER BY due_date LIMIT 6", [$tid]);
                $data['consumption'] = Db::all(
                    'SELECT e.entry_date AS date, SUM(e.units) AS units FROM power_entries e JOIN power_accounts a ON a.id = e.account_id
                     WHERE a.tenant_id = ? AND e.entry_date >= CURDATE() - INTERVAL 30 DAY GROUP BY e.entry_date ORDER BY e.entry_date',
                    [$tid]
                );
            }
            return $data;
        }

        $current = Property::current('l');
        return [
            'role' => 'staff', 'currency' => $currency,
            'units' => (int) Db::value("SELECT COUNT(*) FROM units WHERE building_id IN ($in)"),
            'occupied' => (int) Db::value("SELECT COUNT(DISTINCT l.unit_id) FROM leases l WHERE l.building_id IN ($in) AND $current"),
            'billed_month' => Db::value("SELECT COALESCE(SUM(total - credited),0) FROM invoices WHERE building_id IN ($in) AND status <> 'void' AND issue_date >= DATE_FORMAT(CURDATE(),'%Y-%m-01')"),
            'collected_month' => Db::value("SELECT COALESCE(SUM(amount),0) FROM payments WHERE building_id IN ($in) AND paid_on >= DATE_FORMAT(CURDATE(),'%Y-%m-01')"),
            'outstanding' => Db::value("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE building_id IN ($in) AND status IN ('issued','partial')"),
            'overdue' => Db::value("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE building_id IN ($in) AND status IN ('issued','partial') AND due_date < CURDATE()"),
            'open_requests' => (int) Db::value("SELECT COUNT(*) FROM requests WHERE building_id IN ($in) AND status NOT IN ('resolved','closed')"),
            'revenue' => self::revenue($in, 12),
            'overdue_invoices' => Db::all("SELECT i.id, i.number, t.name AS tenant_name, i.due_date, i.total - i.paid - i.credited AS balance, b.currency FROM invoices i JOIN tenants t ON t.id = i.tenant_id JOIN buildings b ON b.id = i.building_id WHERE i.building_id IN ($in) AND i.status IN ('issued','partial') AND i.due_date < CURDATE() ORDER BY i.due_date LIMIT 6"),
            'urgent_requests' => Db::all("SELECT q.id, q.title, q.priority, q.status, u.number AS unit_number FROM requests q LEFT JOIN units u ON u.id = q.unit_id WHERE q.building_id IN ($in) AND q.status NOT IN ('resolved','closed') ORDER BY FIELD(q.priority,'urgent','high','medium','low'), q.due_at LIMIT 6"),
            'expiring' => Db::all("SELECT l.id, t.name AS tenant_name, u.number AS unit_number, l.end_date FROM leases l JOIN tenants t ON t.id = l.tenant_id JOIN units u ON u.id = l.unit_id WHERE l.building_id IN ($in) AND l.status = 'active' AND l.end_date <= CURDATE() + INTERVAL 90 DAY ORDER BY l.end_date LIMIT 6"),
        ];
    }

    /** Which floor an invoice belongs to: the rented unit's, or the electricity company's (also for its late fee). */
    private const FLOORED = "(SELECT i.*, COALESCE(
          (SELECT u.floor_id FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.id = i.lease_id),
          (SELECT a.floor_id FROM power_entries e JOIN power_accounts a ON a.id = e.account_id WHERE e.invoice_id = COALESCE(i.source_invoice_id, i.id) LIMIT 1)
        ) AS floor_id FROM invoices i WHERE i.status <> 'void')";

    private static function grouped(string $sql, array $params = []): array
    {
        return array_column(Db::all($sql, $params), null, 'k');
    }

    /** Figures for the chosen buildings, optionally narrowed to one floor, one tenant or both. */
    public static function analytics(Request $r): array
    {
        [$in, $currency] = self::selection($r);
        $floor = max(0, $r->int('floor_id'));
        $tenant = max(0, $r->int('tenant_id'));
        $n = in_array($r->int('months'), [3, 6, 12], true) ? $r->int('months') : 6;
        $months = self::months($n);
        $since = $months[0] . '-01';
        $before = (new \DateTimeImmutable($since))->modify("-$n months")->format('Y-m-d');
        $today = date('Y-m-d');

        // Conditions shared by the figures below. Ids are integers, so they are safe inside the SQL.
        $inv = "f.building_id IN ($in)" . ($floor ? " AND f.floor_id = $floor" : '') . ($tenant ? " AND f.tenant_id = $tenant" : '');
        $floored = self::FLOORED . " f";
        // Money received. A floor's share is the part of each payment used on that floor's invoices.
        $allocated = "(SELECT p.tenant_id, p.paid_on, a.amount, f.floor_id FROM payment_allocations a JOIN payments p ON p.id = a.payment_id JOIN $floored ON f.id = a.invoice_id WHERE $inv) m";
        $money = $floor ? $allocated : "(SELECT tenant_id, paid_on, amount FROM payments WHERE building_id IN ($in)" . ($tenant ? " AND tenant_id = $tenant" : '') . ") m";
        $power = "power_entries e JOIN power_accounts a ON a.id = e.account_id WHERE e.building_id IN ($in)" . ($floor ? " AND a.floor_id = $floor" : '') . ($tenant ? " AND a.tenant_id = $tenant" : '');
        // Units used before a company's charging date cost nothing.
        $charge = "IF(e.invoice_id IS NULL AND a.billing_from IS NOT NULL AND e.entry_date < a.billing_from, 0, e.units * COALESCE(e.rate, a.rate))";
        $unitWhere = "u.building_id IN ($in)" . ($floor ? " AND u.floor_id = $floor" : '');
        $current = Property::current('l');
        $lease = "leases l JOIN units u ON u.id = l.unit_id WHERE $unitWhere" . ($tenant ? " AND l.tenant_id = $tenant" : '');
        $req = "requests q LEFT JOIN units u ON u.id = q.unit_id WHERE q.building_id IN ($in)" . ($floor ? " AND u.floor_id = $floor" : '') . ($tenant ? " AND q.tenant_id = $tenant" : '');
        $open = "status IN ('issued','partial')";

        // Month by month
        $billed = self::grouped("SELECT DATE_FORMAT(issue_date,'%Y-%m') k, SUM(total - credited) billed,
              SUM(IF(kind = 'rent', total - credited, 0)) rent, SUM(IF(kind = 'electricity', total - credited, 0)) electricity,
              SUM(IF(kind NOT IN ('rent','electricity'), total - credited, 0)) other
            FROM $floored WHERE $inv AND issue_date >= ? GROUP BY k", [$since]);
        $paid = self::grouped("SELECT DATE_FORMAT(paid_on,'%Y-%m') k, SUM(amount) v FROM $money WHERE paid_on >= ? GROUP BY k", [$since]);
        $used = self::grouped("SELECT DATE_FORMAT(e.entry_date,'%Y-%m') k, SUM(e.units) units, SUM($charge) charged FROM $power AND e.entry_date >= ? GROUP BY k", [$since]);
        // Expenses belong to a whole building, so they cannot be split by floor or tenant.
        $whole = !$floor && !$tenant;
        $spent = $whole ? self::grouped("SELECT DATE_FORMAT(spent_on,'%Y-%m') k, SUM(amount) v FROM expenses WHERE building_id IN ($in) AND spent_on >= ? GROUP BY k", [$since]) : [];
        $trend = array_map(fn ($m) => [
            'month' => $m,
            'billed' => (float) ($billed[$m]['billed'] ?? 0), 'collected' => (float) ($paid[$m]['v'] ?? 0), 'expenses' => (float) ($spent[$m]['v'] ?? 0),
            'rent' => (float) ($billed[$m]['rent'] ?? 0), 'electricity' => (float) ($billed[$m]['electricity'] ?? 0), 'other' => (float) ($billed[$m]['other'] ?? 0),
            'units' => round((float) ($used[$m]['units'] ?? 0), 2), 'charged' => round((float) ($used[$m]['charged'] ?? 0), 2),
        ], $months);

        $balances = Db::one("SELECT COALESCE(SUM(total - paid - credited),0) outstanding, COALESCE(SUM(IF(due_date < CURDATE(), total - paid - credited, 0)),0) overdue FROM $floored WHERE $inv AND $open");
        $occupancy = Db::one("SELECT COUNT(*) total,
              COALESCE(SUM(EXISTS (SELECT 1 FROM leases l WHERE l.unit_id = u.id AND $current" . ($tenant ? " AND l.tenant_id = $tenant" : '') . ")),0) occupied
            FROM units u WHERE $unitWhere");

        // One row per tenant and per floor. Rows are merged in PHP from a few grouped queries.
        $per = function (string $column) use ($floored, $inv, $open, $money, $allocated, $power, $charge, $req, $lease, $current, $since): array {
            [$invKey, $payKey, $powerKey, $reqKey, $leaseKey] = $column === 'tenant'
                ? ['tenant_id', 'tenant_id', 'a.tenant_id', 'q.tenant_id', 'l.tenant_id']
                : ['floor_id', 'floor_id', 'a.floor_id', 'u.floor_id', 'u.floor_id'];
            return [
                self::grouped("SELECT COALESCE($invKey,0) k, SUM(IF(issue_date >= ?, total - credited, 0)) billed,
                      SUM(IF($open, total - paid - credited, 0)) outstanding, SUM(IF($open AND due_date < CURDATE(), total - paid - credited, 0)) overdue
                    FROM $floored WHERE $inv GROUP BY k", [$since]),
                self::grouped("SELECT COALESCE($payKey,0) k, SUM(amount) collected FROM " . ($column === 'floor' ? $allocated : $money) . " WHERE paid_on >= ? GROUP BY k", [$since]),
                self::grouped("SELECT $powerKey k, SUM(e.units) units, SUM($charge) charged FROM $power AND e.entry_date >= ? GROUP BY k", [$since]),
                self::grouped("SELECT COALESCE($reqKey,0) k, COUNT(*) requests FROM $req AND q.status NOT IN ('resolved','closed') GROUP BY k"),
                self::grouped("SELECT $leaseKey k, SUM(l.rent_amount + l.service_charge) rent, COUNT(DISTINCT l.unit_id) occupied,
                      GROUP_CONCAT(u.number ORDER BY u.number SEPARATOR ', ') unit_numbers FROM $lease AND $current GROUP BY k"),
            ];
        };
        $row = function (array $sets, int $id): array {
            $all = [];
            foreach ($sets as $set) $all += $set[$id] ?? [];
            $out = [];
            foreach (['billed', 'collected', 'outstanding', 'overdue', 'units', 'charged', 'requests', 'rent', 'occupied'] as $key) $out[$key] = round((float) ($all[$key] ?? 0), 2);
            return $out + ['unit_numbers' => $all['unit_numbers'] ?? ''];
        };
        $active = fn (array $x) => $x['billed'] || $x['collected'] || $x['outstanding'] || $x['units'] || $x['requests'] || $x['occupied'];

        $floors = Db::all("SELECT f.id, f.name, b.name AS building, (SELECT COUNT(*) FROM units u WHERE u.floor_id = f.id) AS total_units
            FROM floors f JOIN buildings b ON b.id = f.building_id WHERE f.building_id IN ($in) ORDER BY b.name, f.level");
        // Tenants who rent, or have an electricity price, on the chosen floor.
        $tenants = Db::all("SELECT t.id, t.name FROM tenants t WHERE t.building_id IN ($in)" . ($floor ? "
            AND (EXISTS (SELECT 1 FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.tenant_id = t.id AND u.floor_id = $floor)
              OR EXISTS (SELECT 1 FROM power_accounts a WHERE a.tenant_id = t.id AND a.floor_id = $floor))" : '') . ' ORDER BY t.name');

        $floorSets = $per('floor');
        $byFloor = [];
        foreach ($floors as $f) {
            if ($floor && (int) $f['id'] !== $floor) continue;
            $x = $row($floorSets, (int) $f['id']);
            if (($tenant && !$active($x))) continue;
            $byFloor[] = ['id' => (int) $f['id'], 'floor' => $f['name'], 'building' => $f['building'], 'total_units' => (int) $f['total_units']] + $x;
        }
        // Invoices that belong to no floor (opening balances and the like), so the columns add up.
        if (!$floor) {
            $x = $row([$floorSets[0]], 0);
            if ($x['billed'] || $x['outstanding']) $byFloor[] = ['id' => 0, 'floor' => 'Not linked to a floor', 'building' => '', 'total_units' => 0] + $x;
        }
        $tenantSets = $per('tenant');
        $byTenant = [];
        foreach ($tenants as $t) {
            if ($tenant && (int) $t['id'] !== $tenant) continue;
            $x = $row($tenantSets, (int) $t['id']);
            if ($active($x)) $byTenant[] = ['id' => (int) $t['id'], 'tenant' => $t['name']] + $x;
        }
        usort($byTenant, fn ($a, $b) => [$b['outstanding'], $b['billed']] <=> [$a['outstanding'], $a['billed']]);

        $was = Db::one("SELECT (SELECT COALESCE(SUM(total - credited),0) FROM $floored WHERE $inv AND issue_date >= ? AND issue_date < ?) billed,
              (SELECT COALESCE(SUM(amount),0) FROM $money WHERE paid_on >= ? AND paid_on < ?) collected,
              (SELECT COALESCE(SUM(e.units),0) FROM $power AND e.entry_date >= ? AND e.entry_date < ?) units", [$before, $since, $before, $since, $before, $since]);

        return [
            'currency' => $currency,
            'months' => $n,
            'floors' => array_map(fn ($f) => ['id' => (int) $f['id'], 'name' => $f['name'], 'building' => $f['building']], $floors),
            'tenants' => $tenants,
            'trend' => $trend,
            'previous' => ['billed' => (float) $was['billed'], 'collected' => (float) $was['collected'], 'units' => (float) $was['units']],
            'balances' => ['outstanding' => (float) $balances['outstanding'], 'overdue' => (float) $balances['overdue']],
            'occupancy' => ['total' => (int) $occupancy['total'], 'occupied' => (int) $occupancy['occupied'],
                'monthly_rent' => (float) Db::value("SELECT COALESCE(SUM(l.rent_amount + l.service_charge),0) FROM $lease AND $current")],
            'uninvoiced_power' => (float) Db::value("SELECT COALESCE(SUM($charge),0) FROM $power AND e.invoice_id IS NULL AND e.entry_date <= ?", [$today]),
            'aging' => Db::one(
                "SELECT COALESCE(SUM(IF(d <= 0, v, 0)),0) AS not_due, COALESCE(SUM(IF(d BETWEEN 1 AND 30, v, 0)),0) AS d1_30,
                   COALESCE(SUM(IF(d BETWEEN 31 AND 60, v, 0)),0) AS d31_60, COALESCE(SUM(IF(d > 60, v, 0)),0) AS d60
                 FROM (SELECT DATEDIFF(CURDATE(), due_date) d, total - paid - credited v FROM $floored WHERE $inv AND $open) x"
            ),
            'by_floor' => $byFloor,
            'by_tenant' => $byTenant,
            'overdue_invoices' => Db::all("SELECT f.id, f.number, t.name AS tenant, f.kind, f.due_date, f.total - f.paid - f.credited AS balance,
                  DATEDIFF(CURDATE(), f.due_date) AS days FROM $floored JOIN tenants t ON t.id = f.tenant_id WHERE $inv AND f.$open AND f.due_date < CURDATE() ORDER BY f.due_date LIMIT 50"),
            'expiring' => Db::all("SELECT l.id, t.name AS tenant, u.number AS unit_number, l.end_date, l.rent_amount + l.service_charge AS monthly
                  FROM leases l JOIN units u ON u.id = l.unit_id JOIN tenants t ON t.id = l.tenant_id WHERE $unitWhere" . ($tenant ? " AND l.tenant_id = $tenant" : '') . "
                  AND l.status = 'active' AND l.end_date <= CURDATE() + INTERVAL 90 DAY ORDER BY l.end_date LIMIT 50"),
            'requests_by_category' => Db::all("SELECT q.category AS label, COUNT(*) AS count FROM $req AND q.created_at >= ? GROUP BY q.category ORDER BY count DESC", [$since]),
            'maintenance' => Db::one(
                "SELECT COUNT(*) AS total, COALESCE(SUM(q.status NOT IN ('resolved','closed')),0) AS still_open, ROUND(AVG(TIMESTAMPDIFF(HOUR, q.created_at, q.resolved_at)),1) AS avg_hours,
                   COALESCE(SUM((q.resolved_at IS NULL AND q.due_at < NOW()) OR q.resolved_at > q.due_at),0) AS missed, COALESCE(SUM(q.cost),0) AS cost, ROUND(AVG(q.rating),1) AS rating
                 FROM $req AND q.created_at >= ?",
                [$since]
            ),
            'expenses_by_category' => $whole ? Db::all("SELECT category AS label, SUM(amount) AS amount FROM expenses WHERE building_id IN ($in) AND spent_on >= ? GROUP BY category ORDER BY amount DESC", [$since]) : null,
        ];
    }
}
