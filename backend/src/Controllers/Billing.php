<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Money, Request};
use App\Services\{Access, Audit, Billing as Ledger};

final class Billing
{
    private const SELECT = "SELECT i.*, t.name AS tenant_name, b.name AS building_name, b.currency, b.tax_label,
          (i.total - i.paid - i.credited) * (i.status <> 'void') AS balance,
          (i.status IN ('issued','partial') AND i.due_date < CURDATE()) AS overdue,
          (SELECT u.number FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.id = i.lease_id) AS unit_number
        FROM invoices i JOIN tenants t ON t.id = i.tenant_id JOIN buildings b ON b.id = i.building_id";

    private static function find(Request $r): array
    {
        Access::billing($r->user);
        $inv = Db::one(self::SELECT . ' WHERE i.id = ?', [$r->id]) ?? throw HttpError::notFound('Invoice');
        Access::row($r->user, $inv, 'Invoice');
        return $inv;
    }

    private static function listQuery(Request $r): array
    {
        Access::billing($r->user);
        [$where, $params] = Access::scope($r->user, 'i', $r->int('building_id'));
        foreach (['tenant_id', 'lease_id'] as $k) {
            if ($r->int($k)) { $where .= " AND i.$k = ?"; $params[] = $r->int($k); }
        }
        if ($r->str('kind') !== '') { $where .= ' AND i.kind = ?'; $params[] = $r->str('kind'); }
        match ($r->str('status')) {
            'open' => $where .= " AND i.status IN ('issued','partial')",
            'overdue' => $where .= " AND i.status IN ('issued','partial') AND i.due_date < CURDATE()",
            'paid' => $where .= " AND i.status = 'paid'",
            'void' => $where .= " AND i.status = 'void'",
            default => null,
        };
        return Db::all(self::SELECT . " WHERE $where ORDER BY i.issue_date DESC, i.id DESC LIMIT 1000", $params);
    }

    public static function invoices(Request $r): array { return self::listQuery($r); }

    public static function export(Request $r): mixed
    {
        $rows = self::listQuery($r);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="invoices-' . date('Y-m-d') . '.csv"');
        $out = fopen('php://output', 'w');
        $cols = ['number', 'building_name', 'tenant_name', 'unit_number', 'kind', 'issue_date', 'due_date', 'currency', 'total', 'paid', 'credited', 'balance', 'status'];
        fputcsv($out, $cols, ',', '"', '');
        foreach ($rows as $row) {
            // Prefix formula characters so spreadsheets do not execute cell contents.
            fputcsv($out, array_map(fn ($c) => preg_match('/^[=+\-@\t\r]/', (string) $row[$c]) && !is_numeric($row[$c]) ? "'" . $row[$c] : $row[$c], $cols), ',', '"', '');
        }
        return null;
    }

    public static function invoice(Request $r): array
    {
        $inv = self::find($r);
        $inv['items'] = Db::all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id', [$r->id]);
        $inv['payments'] = Db::all('SELECT p.receipt_no, p.paid_on, p.method, a.amount FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = ? ORDER BY p.paid_on', [$r->id]);
        $inv['credit_notes'] = Db::all('SELECT amount, reason, created_at FROM credit_notes WHERE invoice_id = ?', [$r->id]);
        $inv['tenant'] = Db::one('SELECT name, contact_name, email, address FROM tenants WHERE id = ?', [$inv['tenant_id']]);
        $inv['building'] = Db::one('SELECT name, address, city, country FROM buildings WHERE id = ?', [$inv['building_id']]);
        return $inv;
    }

    /** Manual invoice: one-off charge or an opening balance brought over from before. */
    public static function createInvoice(Request $r): array
    {
        $in = $r->validate([
            'tenant_id' => 'required|int', 'kind' => 'required|in:opening,other,maintenance,rent', 'description' => 'required|string:255',
            'amount' => 'required|number:0.01', 'issue_date' => 'required|date', 'due_date' => 'required|date',
        ]);
        $tenant = Db::find('tenants', (int) $in['tenant_id'], 'Tenant');
        Access::row($r->user, ['building_id' => $tenant['building_id'], 'tenant_id' => $tenant['id']], 'Tenant');
        if ($in['due_date'] < $in['issue_date']) throw HttpError::invalid('The due date is before the issue date.', ['due_date' => 'Must not be before the issue date.']);
        $leaseId = Db::value('SELECT id FROM leases WHERE tenant_id = ? ORDER BY ' . Property::current('leases') . ' DESC, id DESC LIMIT 1', [$tenant['id']]);
        $cents = Money::cents($in['amount']);
        $id = Ledger::createInvoice(
            ['building_id' => $tenant['building_id'], 'tenant_id' => $tenant['id'], 'lease_id' => $leaseId, 'kind' => $in['kind'], 'issue_date' => $in['issue_date'], 'due_date' => $in['due_date']],
            [['description' => $in['description'], 'quantity' => 1, 'rate' => Money::str($cents), 'amount' => $cents]],
            $in['kind'] !== 'opening'
        );
        Audit::log($r->user, 'create', 'invoice', $id, $in);
        return ['id' => $id];
    }

    public static function generate(Request $r): array
    {
        $count = Ledger::generateRent(date('Y-m-d'), 0, Access::buildingIds($r->user));
        Audit::log($r->user, 'generate', 'invoice', null, ['count' => $count]);
        return ['created' => $count];
    }

    public static function void(Request $r): array
    {
        self::find($r);
        Db::tx(function () use ($r) {
            $i = Db::one('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [$r->id]);
            if ($i['status'] === 'void') throw HttpError::invalid('This invoice is already void.');
            if ((float) $i['paid'] > 0 || (float) $i['credited'] > 0) throw HttpError::invalid('An invoice with payments or credit notes cannot be voided. Issue a credit note for the open amount.');
            Db::update('invoices', $r->id, ['status' => 'void']);
            Db::run('UPDATE power_entries SET invoice_id = NULL, rate = NULL WHERE invoice_id = ?', [$r->id]);
            Db::run('UPDATE requests SET invoice_id = NULL WHERE invoice_id = ?', [$r->id]);
        });
        Audit::log($r->user, 'void', 'invoice', $r->id);
        return ['id' => $r->id];
    }

    public static function credit(Request $r): array
    {
        self::find($r);
        $in = $r->validate(['amount' => 'required|number:0.01', 'reason' => 'required|string:255']);
        Ledger::creditNote($r->id, Money::cents($in['amount']), $in['reason'], (int) $r->user['id']);
        Audit::log($r->user, 'credit', 'invoice', $r->id, $in);
        return ['id' => $r->id];
    }

    public static function remind(Request $r): array
    {
        $inv = self::find($r);
        if (!in_array($inv['status'], ['issued', 'partial'], true)) throw HttpError::invalid('Nothing is open on this invoice.');
        \App\Services\Jobs::sendReminder($inv, (bool) $inv['overdue']);
        Audit::log($r->user, 'remind', 'invoice', $r->id);
        return ['ok' => true];
    }

    public static function payments(Request $r): array
    {
        Access::billing($r->user);
        [$where, $params] = Access::scope($r->user, 'p', $r->int('building_id'));
        if ($r->int('tenant_id')) { $where .= ' AND p.tenant_id = ?'; $params[] = $r->int('tenant_id'); }
        // What each payment was for, from the bills it settled. Money not yet used on a bill is "unused".
        $covered = 'FROM payment_allocations a JOIN invoices i ON i.id = a.invoice_id';
        return Db::all("SELECT p.*, t.name AS tenant_name, b.currency, b.name AS building_name,
                          (SELECT GROUP_CONCAT(DISTINCT i.kind ORDER BY i.kind) $covered WHERE a.payment_id = p.id) AS kinds,
                          (SELECT GROUP_CONCAT(DISTINCT i.number ORDER BY i.number SEPARATOR ', ') $covered WHERE a.payment_id = p.id) AS bills,
                          (SELECT GROUP_CONCAT(DISTINCT u.number ORDER BY u.number SEPARATOR ', ') $covered JOIN leases l ON l.id = i.lease_id JOIN units u ON u.id = l.unit_id WHERE a.payment_id = p.id) AS units,
                          p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0) AS unused
                        FROM payments p JOIN tenants t ON t.id = p.tenant_id JOIN buildings b ON b.id = p.building_id
                        WHERE $where ORDER BY p.paid_on DESC, p.id DESC LIMIT 1000", $params);
    }

    public static function createPayment(Request $r): array
    {
        $in = $r->validate([
            'tenant_id' => 'required|int', 'amount' => 'required|number:0.01', 'paid_on' => 'required|date',
            'method' => 'required|in:bank,cash,cheque,card,online,other', 'reference' => 'string:100', 'notes' => 'string:255', 'invoice_id' => 'int',
        ]);
        $invoiceId = (int) ($in['invoice_id'] ?? 0);
        unset($in['invoice_id']);
        $tenant = Db::find('tenants', (int) $in['tenant_id'], 'Tenant');
        Access::row($r->user, ['building_id' => $tenant['building_id'], 'tenant_id' => $tenant['id']], 'Tenant');
        if ($invoiceId && !Db::value('SELECT 1 FROM invoices WHERE id = ? AND tenant_id = ?', [$invoiceId, $tenant['id']])) throw HttpError::notFound('Invoice');
        if ($in['paid_on'] > date('Y-m-d')) throw HttpError::invalid('The payment date is in the future.', ['paid_on' => 'Cannot be in the future.']);
        $in['amount'] = Money::str(Money::cents($in['amount']));
        $id = Ledger::recordPayment($in + ['building_id' => $tenant['building_id'], 'recorded_by' => $r->user['id']], $invoiceId);
        Audit::log($r->user, 'create', 'payment', $id, $in);
        return ['id' => $id];
    }

    public static function reversePayment(Request $r): array
    {
        $p = Db::find('payments', $r->id, 'Payment');
        Access::row($r->user, $p, 'Payment');
        Db::tx(function () use ($p) {
            $invoices = array_column(Db::all('SELECT invoice_id FROM payment_allocations WHERE payment_id = ?', [$p['id']]), 'invoice_id');
            Db::run('DELETE FROM payments WHERE id = ?', [$p['id']]);
            foreach ($invoices as $id) Ledger::refresh((int) $id);
            Ledger::applyCredit((int) $p['tenant_id']);
        });
        Audit::log($r->user, 'reverse', 'payment', $r->id, $p);
        return ['ok' => true];
    }

    public static function statement(Request $r): array
    {
        Access::billing($r->user);
        $t = Db::find('tenants', $r->id, 'Tenant');
        Access::row($r->user, ['building_id' => $t['building_id'], 'tenant_id' => $t['id']], 'Tenant');
        $rows = Db::all(
            "SELECT issue_date AS date, number AS ref, kind AS type, total AS debit, 0 AS credit, 1 AS ord FROM invoices WHERE tenant_id = ? AND status <> 'void'
             UNION ALL SELECT paid_on, receipt_no, 'payment', 0, amount, 2 FROM payments WHERE tenant_id = ?
             UNION ALL SELECT DATE(c.created_at), i.number, 'credit note', 0, c.amount, 3 FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE i.tenant_id = ?
             ORDER BY date, ord",
            [$r->id, $r->id, $r->id]
        );
        $balance = 0;
        foreach ($rows as &$row) {
            $balance += Money::cents($row['debit']) - Money::cents($row['credit']);
            $row['balance'] = Money::str($balance);
            unset($row['ord']);
        }
        return $rows;
    }
}
