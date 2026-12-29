<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\{Config, Db, HttpError};

/**
 * Deleting records with everything that hangs on them. One rule protects the accounts:
 * anything with a live bill or a payment is refused. Cancelled (void) bills go with their record.
 * Every public method is all or nothing.
 */
final class Removal
{
    /** @var string[] uploaded files to remove once the database change is committed */
    private static array $files = [];

    public static function run(callable $fn): void
    {
        self::$files = [];
        Db::tx($fn);
        foreach (self::$files as $name) @unlink(Config::uploadDir() . "/$name");
    }

    private static function refuse(string $what, array $numbers, string $how): never
    {
        $list = implode(', ', array_slice($numbers, 0, 3)) . (count($numbers) > 3 ? ' and ' . (count($numbers) - 3) . ' more' : '');
        throw HttpError::invalid("$what cannot be deleted: it has $list. $how");
    }

    /** Refuse if any matching bill is live, otherwise drop the void ones. */
    private static function voidBills(string $what, string $column, int $id): void
    {
        $bills = Db::all("SELECT id, number, status FROM invoices WHERE $column = ? FOR UPDATE", [$id]);
        $live = array_column(array_filter($bills, fn ($b) => $b['status'] !== 'void'), 'number');
        if ($live) self::refuse($what, $live, 'Void those bills first. Bills with payments or credits are kept for the accounts.');
        foreach ($bills as $b) {
            Db::run('UPDATE readings SET invoice_id = NULL WHERE invoice_id = ?', [$b['id']]);
            Db::run('DELETE FROM invoices WHERE id = ?', [$b['id']]);
        }
    }

    private static function documents(string $column, int $id): void
    {
        foreach (Db::all("SELECT stored_name FROM documents WHERE $column = ?", [$id]) as $d) self::$files[] = $d['stored_name'];
        Db::run("DELETE FROM documents WHERE $column = ?", [$id]);
    }

    public static function lease(int $id): void
    {
        self::voidBills('This lease', 'lease_id', $id);
        self::documents('lease_id', $id);
        Db::run('DELETE FROM leases WHERE id = ?', [$id]);
    }

    public static function unit(int $id): void
    {
        foreach (Db::all('SELECT id FROM leases WHERE unit_id = ?', [$id]) as $l) self::lease((int) $l['id']);
        Db::run('DELETE r FROM readings r JOIN meters m ON m.id = r.meter_id WHERE m.unit_id = ?', [$id]);
        Db::run('DELETE FROM meters WHERE unit_id = ?', [$id]);
        Db::run('UPDATE requests SET unit_id = NULL WHERE unit_id = ?', [$id]);
        Db::run('DELETE FROM units WHERE id = ?', [$id]);
    }

    private static function powerAccounts(string $what, string $column, int $id): void
    {
        $billed = Db::all("SELECT DISTINCT i.number FROM power_entries e JOIN power_accounts a ON a.id = e.account_id JOIN invoices i ON i.id = e.invoice_id WHERE a.$column = ? AND i.status <> 'void'", [$id]);
        if ($billed) self::refuse($what, array_column($billed, 'number'), 'Void those electricity bills first.');
        Db::run("DELETE FROM power_accounts WHERE $column = ?", [$id]);
    }

    public static function floor(int $id): void
    {
        foreach (Db::all('SELECT id FROM units WHERE floor_id = ?', [$id]) as $u) self::unit((int) $u['id']);
        self::powerAccounts('This floor', 'floor_id', $id);
        Db::run('DELETE FROM floors WHERE id = ?', [$id]);
    }

    public static function request(int $id): void
    {
        self::documents('request_id', $id);
        Db::run('DELETE FROM requests WHERE id = ?', [$id]);
    }

    public static function tenant(int $id): void
    {
        $paid = array_column(Db::all('SELECT receipt_no FROM payments WHERE tenant_id = ?', [$id]), 'receipt_no');
        if ($paid) self::refuse('This tenant', $paid, 'Money received stays on record. Set the tenant to inactive instead.');
        foreach (Db::all('SELECT id FROM leases WHERE tenant_id = ?', [$id]) as $l) self::lease((int) $l['id']);
        self::powerAccounts('This tenant', 'tenant_id', $id);
        self::voidBills('This tenant', 'tenant_id', $id);
        Db::run('UPDATE requests SET tenant_id = NULL WHERE tenant_id = ?', [$id]);
        foreach (Db::all('SELECT id FROM users WHERE tenant_id = ?', [$id]) as $u) self::user((int) $u['id']);
        Db::run('DELETE FROM tariffs WHERE tenant_id = ?', [$id]);
        self::documents('tenant_id', $id);
        Db::run('DELETE FROM tenants WHERE id = ?', [$id]);
    }

    public static function user(int $id): void
    {
        $name = (string) Db::value('SELECT name FROM users WHERE id = ?', [$id]);
        if (Db::value('SELECT 1 FROM buildings WHERE owner_id = ?', [$id])) {
            throw HttpError::invalid("$name owns a building. Give the building another owner first.");
        }
        foreach (['requests' => 'created_by', 'request_comments' => 'user_id', 'announcements' => 'created_by', 'documents' => 'uploaded_by'] as $table => $column) {
            if (Db::value("SELECT 1 FROM $table WHERE $column = ? LIMIT 1", [$id])) {
                throw HttpError::invalid("$name has requests, messages or files on record. Disable the account instead.");
            }
        }
        Db::run('UPDATE requests SET assigned_to = NULL WHERE assigned_to = ?', [$id]);
        Db::run('DELETE FROM users WHERE id = ?', [$id]);
    }

    public static function building(int $id): void
    {
        $paid = array_column(Db::all('SELECT receipt_no FROM payments WHERE building_id = ?', [$id]), 'receipt_no');
        if ($paid) self::refuse('This building', $paid, 'Money received stays on record.');
        foreach (Db::all('SELECT id FROM requests WHERE building_id = ?', [$id]) as $q) self::request((int) $q['id']);
        foreach (Db::all('SELECT id FROM floors WHERE building_id = ?', [$id]) as $f) self::floor((int) $f['id']);
        foreach (Db::all('SELECT id FROM tenants WHERE building_id = ?', [$id]) as $t) self::tenant((int) $t['id']);
        Db::run('DELETE r FROM readings r JOIN meters m ON m.id = r.meter_id WHERE m.building_id = ?', [$id]);
        Db::run('DELETE FROM meters WHERE building_id = ?', [$id]);
        Db::run('DELETE FROM expenses WHERE building_id = ?', [$id]);
        self::documents('building_id', $id);
        Db::run('DELETE FROM buildings WHERE id = ?', [$id]);
    }
}
