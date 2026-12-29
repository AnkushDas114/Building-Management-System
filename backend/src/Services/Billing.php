<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Db, HttpError, Money};
use DateTimeImmutable as Date;

final class Billing
{
    private const MONTHS = ['monthly' => 1, 'quarterly' => 3, 'yearly' => 12];

    /**
     * Billing periods of a lease, aligned to calendar months from the start month.
     * Returns every period whose issue date is on or before $horizon.
     */
    public static function periods(array $lease, string $horizon): array
    {
        $months = self::MONTHS[$lease['billing_cycle']];
        $start = new Date($lease['start_date']);
        $end = new Date($lease['end_date']);
        if (!empty($lease['terminated_on'])) $end = min($end, new Date($lease['terminated_on']));
        $billFrom = new Date($lease['bill_from']);
        $anchor = $start->modify('first day of this month');
        $periods = [];
        for ($k = 0; $k < 1200; $k++) {
            $blockStart = $anchor->modify('+' . ($k * $months) . ' months');
            $from = max($blockStart, $start);
            if ($from > $end) break;
            $to = min($blockStart->modify("+$months months -1 day"), $end);
            $issue = $lease['billing_timing'] === 'advance' ? $from : $to->modify('+1 day');
            if ($issue->format('Y-m-d') > $horizon) break;
            if ($to < $billFrom) continue;
            $periods[] = ['start' => $from->format('Y-m-d'), 'end' => $to->format('Y-m-d'), 'issue' => $issue->format('Y-m-d')];
        }
        return $periods;
    }

    /** Charge in cents for a monthly amount over a date range: pro-rata by day, with yearly escalation. */
    public static function charge(string $monthly, string $escalation, string $leaseStart, string $from, string $to): int
    {
        $start = new Date($leaseStart);
        $cursor = new Date($from);
        $end = new Date($to);
        $total = 0.0;
        while ($cursor <= $end) {
            $monthEnd = $cursor->modify('last day of this month');
            $sliceEnd = min($monthEnd, $end);
            $days = (int) $cursor->diff($sliceEnd)->days + 1;
            $elapsed = ((int) $cursor->format('Y') - (int) $start->format('Y')) * 12 + (int) $cursor->format('n') - (int) $start->format('n');
            $factor = (1 + (float) $escalation / 100) ** intdiv(max(0, $elapsed), 12);
            $total += Money::cents($monthly) * $factor * $days / (int) $monthEnd->format('j');
            $cursor = $sliceEnd->modify('+1 day');
        }
        return (int) round($total);
    }

    private static function nextNumber(int $buildingId, string $column, string $prefix): string
    {
        $row = Db::one("SELECT code, $column AS n FROM buildings WHERE id = ? FOR UPDATE", [$buildingId]);
        Db::run("UPDATE buildings SET $column = $column + 1 WHERE id = ?", [$buildingId]);
        return sprintf('%s-%s-%05d', $prefix, $row['code'], $row['n']);
    }

    /**
     * @param array $data  building_id, tenant_id, kind, issue_date, due_date + optional lease_id, period_*, notes, dedupe_key, source_invoice_id
     * @param array $items [description, quantity, rate, amount(cents)]
     */
    public static function createInvoice(array $data, array $items, bool $taxable = true, bool $notify = true): int
    {
        return Db::tx(function () use ($data, $items, $taxable, $notify) {
            $building = Db::find('buildings', (int) $data['building_id'], 'Building');
            $subtotal = array_sum(array_column($items, 'amount'));
            if ($subtotal <= 0) throw HttpError::invalid('The invoice total must be greater than zero.');
            $tax = $taxable ? Money::percent($subtotal, $building['tax_rate']) : 0;
            $id = Db::insert('invoices', $data + [
                'number' => self::nextNumber((int) $building['id'], 'next_invoice_no', 'INV'),
                'subtotal' => Money::str($subtotal), 'tax' => Money::str($tax), 'total' => Money::str($subtotal + $tax),
            ]);
            foreach ($items as $item) {
                Db::insert('invoice_items', ['invoice_id' => $id] + ['amount' => Money::str($item['amount'])] + $item);
            }
            self::applyCredit((int) $data['tenant_id']);
            if ($notify) {
                $invoice = Db::find('invoices', $id);
                if ($invoice['status'] !== 'paid') {
                    $vars = self::vars($invoice);
                    Notify::tenant((int) $invoice['tenant_id'], Notify::render(Notify::setting('invoice_subject'), $vars), Notify::render(Notify::setting('invoice_body'), $vars), "/invoices/$id", true);
                }
            }
            return $id;
        });
    }

    public static function vars(array $invoice): array
    {
        $b = Db::find('buildings', (int) $invoice['building_id']);
        $due = Money::cents($invoice['total']) - Money::cents($invoice['paid']) - Money::cents($invoice['credited']);
        return [
            'name' => Db::value('SELECT name FROM tenants WHERE id = ?', [$invoice['tenant_id']]),
            'invoice' => $invoice['number'],
            'amount' => Money::rupees($due),
            'due_date' => $invoice['due_date'],
            'building' => $b['name'],
        ];
    }

    public static function refresh(int $invoiceId): void
    {
        $i = Db::find('invoices', $invoiceId);
        if ($i['status'] === 'void') return;
        $paid = Money::cents(Db::value('SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id = ?', [$invoiceId]));
        $credited = Money::cents(Db::value('SELECT COALESCE(SUM(amount),0) FROM credit_notes WHERE invoice_id = ?', [$invoiceId]));
        $status = $paid + $credited >= Money::cents($i['total']) ? 'paid' : ($paid + $credited > 0 ? 'partial' : 'issued');
        Db::update('invoices', $invoiceId, ['paid' => Money::str($paid), 'credited' => Money::str($credited), 'status' => $status]);
    }

    /** Allocate unallocated payment money: the chosen invoice first (if any), then oldest due date first. */
    public static function applyCredit(int $tenantId, int $first = 0): void
    {
        $payments = Db::all(
            'SELECT p.id, p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id),0) AS free
             FROM payments p WHERE p.tenant_id = ? HAVING free > 0 ORDER BY p.paid_on, p.id',
            [$tenantId]
        );
        if (!$payments) return;
        $invoices = Db::all("SELECT * FROM invoices WHERE tenant_id = ? AND status IN ('issued','partial') ORDER BY (id = ?) DESC, due_date, id", [$tenantId, $first]);
        foreach ($invoices as $inv) {
            $open = Money::cents($inv['total']) - Money::cents($inv['paid']) - Money::cents($inv['credited']);
            foreach ($payments as &$p) {
                $use = min($open, Money::cents($p['free']));
                if ($use <= 0) continue;
                Db::insert('payment_allocations', ['payment_id' => $p['id'], 'invoice_id' => $inv['id'], 'amount' => Money::str($use)]);
                $p['free'] = Money::str(Money::cents($p['free']) - $use);
                $open -= $use;
            }
            unset($p);
            self::refresh((int) $inv['id']);
        }
    }

    public static function recordPayment(array $data, int $invoiceId = 0): int
    {
        return Db::tx(function () use ($data, $invoiceId) {
            $id = Db::insert('payments', $data + ['receipt_no' => self::nextNumber((int) $data['building_id'], 'next_receipt_no', 'RCP')]);
            self::applyCredit((int) $data['tenant_id'], $invoiceId);
            Notify::tenant((int) $data['tenant_id'], 'Payment received', 'We received your payment of ' . Money::rupees(Money::cents($data['amount'])) . ' on ' . $data['paid_on'] . '.', '/payments', true);
            return $id;
        });
    }

    public static function creditNote(int $invoiceId, int $cents, string $reason, ?int $userId): void
    {
        Db::tx(function () use ($invoiceId, $cents, $reason, $userId) {
            $i = Db::one('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [$invoiceId]);
            $open = Money::cents($i['total']) - Money::cents($i['paid']) - Money::cents($i['credited']);
            if ($i['status'] === 'void' || $cents <= 0 || $cents > $open) {
                throw HttpError::invalid('A credit note must be between 0.01 and the open amount.', ['amount' => 'Exceeds the open amount.']);
            }
            Db::insert('credit_notes', ['invoice_id' => $invoiceId, 'amount' => Money::str($cents), 'reason' => $reason, 'created_by' => $userId]);
            self::refresh($invoiceId);
        });
    }

    /**
     * A lease now ends on $lastDay: credit the rent already billed for later days.
     * Money already paid towards those days becomes credit for the tenant's other bills.
     */
    public static function releaseUnused(array $lease, string $lastDay, ?int $userId): void
    {
        $invoices = Db::all("SELECT * FROM invoices WHERE lease_id = ? AND kind = 'rent' AND status <> 'void' AND period_end > ? FOR UPDATE", [$lease['id'], $lastDay]);
        foreach ($invoices as $i) {
            $subtotal = Money::cents($i['subtotal']);
            // The share of the days used, of what was actually billed: the rent may have changed since.
            $used = 0;
            if ($lastDay >= $i['period_start']) {
                $weigh = fn (string $to) => self::charge('1000000', $lease['escalation_percent'], $lease['start_date'], $i['period_start'], $to);
                $used = (int) round($subtotal * $weigh($lastDay) / $weigh($i['period_end']));
            }
            $total = Money::cents($i['total']);
            $credit = (int) round($total * max(0, $subtotal - $used) / $subtotal) - Money::cents($i['credited']);
            if ($credit <= 0) continue;
            $excess = $credit - ($total - Money::cents($i['paid']) - Money::cents($i['credited']));
            foreach (Db::all('SELECT id, amount FROM payment_allocations WHERE invoice_id = ? ORDER BY id DESC', [$i['id']]) as $a) {
                if ($excess <= 0) break;
                $take = min($excess, Money::cents($a['amount']));
                if ($take === Money::cents($a['amount'])) Db::run('DELETE FROM payment_allocations WHERE id = ?', [$a['id']]);
                else Db::update('payment_allocations', (int) $a['id'], ['amount' => Money::str(Money::cents($a['amount']) - $take)]);
                $excess -= $take;
            }
            // Days given back can be billed again if the lease is later made longer.
            $keptTo = max($lastDay, (new Date($i['period_start']))->modify('-1 day')->format('Y-m-d'));
            Db::update('invoices', (int) $i['id'], ['covered_to' => $keptTo]);
            self::refresh((int) $i['id']);
            self::creditNote((int) $i['id'], $credit, "Lease ended on $lastDay", $userId);
        }
        if ($invoices) self::applyCredit((int) $lease['tenant_id']);
    }

    /** Creates missing rent invoices. Safe to run repeatedly: dedupe_key is unique. */
    public static function generateRent(string $today, int $leaseId = 0, ?array $buildingIds = null): int
    {
        $horizon = (new Date($today))->modify('+' . (int) Notify::setting('generate_ahead_days') . ' days')->format('Y-m-d');
        $leases = Db::all(
            'SELECT l.*, u.number AS unit_number FROM leases l JOIN units u ON u.id = l.unit_id' . ($leaseId ? ' WHERE l.id = ?' : ''),
            $leaseId ? [$leaseId] : []
        );
        if ($buildingIds !== null) $leases = array_filter($leases, fn ($l) => in_array((int) $l['building_id'], $buildingIds, true));
        $count = 0;
        foreach ($leases as $l) {
            foreach (self::periods($l, $horizon) as $p) {
                // How far this period is already billed. A lease made longer leaves the later days to bill.
                $done = Db::one("SELECT MAX(COALESCE(covered_to, period_end)) AS covered, MAX(id) AS latest FROM invoices WHERE lease_id = ? AND kind = 'rent' AND period_start BETWEEN ? AND ?", [$l['id'], $p['start'], $p['end']]);
                $covered = $done['covered'];
                if ($covered !== null) {
                    if ($covered >= $p['end']) continue;
                    $p['start'] = (new Date($covered))->modify('+1 day')->format('Y-m-d');
                }
                // Billing more of a period already invoiced needs its own key, the same one for every run.
                $key = "rent:{$l['id']}:{$p['start']}" . ($covered !== null ? ":{$done['latest']}" : '');
                if (Db::value('SELECT id FROM invoices WHERE dedupe_key = ?', [$key])) continue;
                $items = [];
                foreach (['Rent' => $l['rent_amount'], 'Service charge' => $l['service_charge']] as $label => $monthly) {
                    $cents = self::charge($monthly, $l['escalation_percent'], $l['start_date'], $p['start'], $p['end']);
                    if ($cents > 0) {
                        $items[] = ['description' => "$label, unit {$l['unit_number']}, {$p['start']} to {$p['end']}", 'quantity' => 1, 'rate' => Money::str($cents), 'amount' => $cents];
                    }
                }
                if (!$items) continue;
                // A period that began before "bill from" is dated from there, so it is not born overdue.
                $dated = max($p['issue'], $l['bill_from']);
                $issue = min($dated, $today);
                self::createInvoice([
                    'building_id' => $l['building_id'], 'tenant_id' => $l['tenant_id'], 'lease_id' => $l['id'], 'kind' => 'rent',
                    'period_start' => $p['start'], 'period_end' => $p['end'], 'issue_date' => $issue,
                    'due_date' => (new Date($dated))->modify("+{$l['due_days']} days")->format('Y-m-d'),
                    'dedupe_key' => $key,
                ], $items);
                $count++;
            }
        }
        return $count;
    }

    public static function lateFees(string $today): int
    {
        $rows = Db::all(
            "SELECT i.*, l.late_fee_type, l.late_fee_value FROM invoices i JOIN leases l ON l.id = i.lease_id
             WHERE i.status IN ('issued','partial') AND i.kind = 'rent' AND l.late_fee_type <> 'none'
             AND DATE_ADD(i.due_date, INTERVAL l.grace_days DAY) < ?
             AND NOT EXISTS (SELECT 1 FROM invoices f WHERE f.dedupe_key = CONCAT('late:', i.id))",
            [$today]
        );
        $count = 0;
        foreach ($rows as $r) {
            $open = Money::cents($r['total']) - Money::cents($r['paid']) - Money::cents($r['credited']);
            $fee = $r['late_fee_type'] === 'fixed' ? Money::cents($r['late_fee_value']) : Money::percent($open, $r['late_fee_value']);
            if ($fee <= 0) continue;
            self::createInvoice([
                'building_id' => $r['building_id'], 'tenant_id' => $r['tenant_id'], 'lease_id' => $r['lease_id'], 'kind' => 'late_fee',
                'issue_date' => $today, 'due_date' => (new Date($today))->modify('+7 days')->format('Y-m-d'),
                'dedupe_key' => 'late:' . $r['id'], 'source_invoice_id' => $r['id'],
            ], [['description' => "Late fee for {$r['number']}", 'quantity' => 1, 'rate' => Money::str($fee), 'amount' => $fee]], false);
            $count++;
        }
        return $count;
    }
}
