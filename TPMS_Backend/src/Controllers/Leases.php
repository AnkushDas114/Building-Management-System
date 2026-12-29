<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Config, Db, HttpError, Request, Validator};
use App\Services\{Access, Audit, Billing, Removal};

final class Leases
{
    private const TERMS = [
        'end_date' => 'required|date', 'lock_in_months' => 'int:0', 'notice_days' => 'int:0',
        'rent_amount' => 'required|number:0', 'service_charge' => 'number:0', 'deposit_amount' => 'number:0',
        'due_days' => 'int:0', 'grace_days' => 'int:0', 'late_fee_type' => 'in:none,fixed,percent', 'late_fee_value' => 'number:0',
        'escalation_percent' => 'number:0', 'notes' => 'string:2000',
    ];
    private const CHECKLIST = [
        'move_in' => ['Agreement signed', 'Security deposit received', 'Keys and access cards handed over', 'Opening meter reading recorded', 'Unit condition photographed'],
        'move_out' => ['Notice received', 'Final meter reading recorded', 'All dues cleared', 'Keys and access cards returned', 'Unit inspected', 'Deposit settled'],
    ];
    private const MIME = ['application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

    private const SELECT = 'SELECT l.*, t.name AS tenant_name, u.number AS unit_number, f.name AS floor_name, b.name AS building_name, b.currency
        FROM leases l JOIN tenants t ON t.id = l.tenant_id JOIN units u ON u.id = l.unit_id JOIN floors f ON f.id = u.floor_id JOIN buildings b ON b.id = l.building_id';

    private static function find(Request $r): array
    {
        $lease = Db::one(self::SELECT . ' WHERE l.id = ?', [$r->id]) ?? throw HttpError::notFound('Lease');
        Access::row($r->user, $lease, 'Lease');
        return $lease;
    }

    public static function index(Request $r): array
    {
        Access::billing($r->user);
        [$where, $params] = Access::scope($r->user, 'l', $r->int('building_id'));
        if ($r->int('tenant_id')) { $where .= ' AND l.tenant_id = ?'; $params[] = $r->int('tenant_id'); }
        return Db::all(self::SELECT . " WHERE $where ORDER BY l.status, l.end_date", $params);
    }

    public static function show(Request $r): array
    {
        Access::billing($r->user);
        return self::find($r) + ['checklist' => Db::all('SELECT * FROM lease_checklist WHERE lease_id = ? ORDER BY phase, id', [$r->id])];
    }

    private static function clean(array $data): array
    {
        foreach (['lock_in_months' => 0, 'notice_days' => 90, 'service_charge' => 0, 'deposit_amount' => 0, 'due_days' => 7, 'grace_days' => 5, 'late_fee_type' => 'none', 'late_fee_value' => 0, 'escalation_percent' => 0] as $k => $v) {
            if (array_key_exists($k, $data) && $data[$k] === null) $data[$k] = $v;
        }
        return $data;
    }

    private static function assertFree(int $unitId, string $from, string $to, int $ignore = 0): void
    {
        Db::one('SELECT id FROM units WHERE id = ? FOR UPDATE', [$unitId]);
        $clash = Db::value('SELECT id FROM leases WHERE unit_id = ? AND id <> ? AND start_date <= ? AND COALESCE(terminated_on, end_date) >= ?', [$unitId, $ignore, $to, $from]);
        if ($clash) throw HttpError::invalid('This unit already has a lease in that period.', ['unit_id' => 'Unit is not free.']);
    }

    public static function create(Request $r): array
    {
        $id = self::open($r->body, $r->user);
        return ['id' => $id, 'invoices_created' => Billing::generateRent(date('Y-m-d'), $id)];
    }

    /** Let a unit to a tenant. The caller creates the rent bills once this is stored. */
    public static function open(array $input, array $user): int
    {
        $data = self::clean(Validator::check($input, self::TERMS + [
            'unit_id' => 'required|int', 'tenant_id' => 'required|int', 'start_date' => 'required|date', 'bill_from' => 'date',
            'billing_cycle' => 'required|in:monthly,quarterly,yearly', 'billing_timing' => 'required|in:advance,arrears',
        ], false));
        $unit = Db::find('units', (int) $data['unit_id'], 'Unit');
        Access::row($user, $unit, 'Unit');
        $tenant = Db::find('tenants', (int) $data['tenant_id'], 'Tenant');
        if ($tenant['building_id'] !== $unit['building_id']) throw HttpError::invalid('Tenant and unit belong to different buildings.', ['tenant_id' => 'Wrong building.']);
        if ($data['end_date'] < $data['start_date']) throw HttpError::invalid('The end date is before the start date.', ['end_date' => 'Must be after the start date.']);
        $data['bill_from'] = max($data['start_date'], $data['bill_from'] ?? date('Y-m-d'));

        return Db::tx(function () use ($data, $unit, $user, $input) {
            $from = $data['start_date'];
            $old = [];
            // "replace": whoever rents the unit now leaves. "move": the new tenant leaves the units they rent now.
            if (!empty($input['replace'])) {
                Db::one('SELECT id FROM units WHERE id = ? FOR UPDATE', [$data['unit_id']]);
                $old = Db::all('SELECT * FROM leases WHERE unit_id = ? AND tenant_id <> ? AND start_date <= ? AND COALESCE(terminated_on, end_date) >= ?',
                    [$data['unit_id'], $data['tenant_id'], max($from, date('Y-m-d')), $from]);
            }
            if (!empty($input['move'])) {
                array_push($old, ...Db::all('SELECT * FROM leases WHERE tenant_id = ? AND unit_id <> ? AND start_date <= ? AND COALESCE(terminated_on, end_date) >= ?',
                    [$data['tenant_id'], $data['unit_id'], max($from, date('Y-m-d')), $from]));
            }
            foreach ($old as $lease) {
                if ($from < $lease['start_date']) throw HttpError::invalid("Choose {$lease['start_date']} or later: the current lease starts then.", ['start_date' => 'Too early.']);
                self::endLease($lease, date('Y-m-d', strtotime("$from -1 day")), $user);
            }
            self::assertFree((int) $data['unit_id'], $data['start_date'], $data['end_date']);
            $id = Db::insert('leases', $data + ['building_id' => $unit['building_id'], 'status' => $data['end_date'] < date('Y-m-d') ? 'expired' : 'active']);
            foreach (self::CHECKLIST as $phase => $items) {
                foreach ($items as $item) Db::insert('lease_checklist', ['lease_id' => $id, 'phase' => $phase, 'item' => $item]);
            }
            Audit::log($user, 'create', 'lease', $id, $data);
            return $id;
        });
    }

    /** End a lease after $lastDay and give back rent billed for later days. */
    public static function endLease(array $lease, string $lastDay, array $user): void
    {
        Db::tx(function () use ($lease, $lastDay, $user) {
            Db::update('leases', (int) $lease['id'], ['terminated_on' => $lastDay, 'status' => 'terminated']);
            Billing::releaseUnused($lease, $lastDay, (int) $user['id']);
            Audit::log($user, 'terminate', 'lease', (int) $lease['id'], ['terminated_on' => $lastDay]);
        });
    }

    public static function update(Request $r): array
    {
        $lease = self::find($r);
        if ($lease['status'] === 'terminated') throw HttpError::invalid('A terminated lease cannot be edited.');
        $data = self::clean($r->validate(self::TERMS, true));
        if (isset($data['end_date'])) {
            if ($data['end_date'] < $lease['start_date']) throw HttpError::invalid('The end date is before the start date.', ['end_date' => 'Must be after the start date.']);
            $data['status'] = $data['end_date'] < date('Y-m-d') ? 'expired' : 'active';
        }
        Db::tx(function () use ($r, $lease, $data) {
            if (isset($data['end_date'])) self::assertFree((int) $lease['unit_id'], $lease['start_date'], $data['end_date'], $r->id);
            Db::update('leases', $r->id, $data);
            // An earlier end gives back rent billed for the days that dropped off.
            if (isset($data['end_date']) && $data['end_date'] < $lease['end_date']) Billing::releaseUnused($lease, $data['end_date'], (int) $r->user['id']);
        });
        Audit::log($r->user, 'update', 'lease', $r->id, $data);
        return ['id' => $r->id];
    }

    public static function terminate(Request $r): array
    {
        $lease = self::find($r);
        $data = $r->validate(['terminated_on' => 'required|date']);
        if ($lease['status'] !== 'active') throw HttpError::invalid('Only an active lease can be terminated.');
        if ($data['terminated_on'] < $lease['start_date'] || $data['terminated_on'] > $lease['end_date']) {
            throw HttpError::invalid('Choose a date within the lease term.', ['terminated_on' => 'Outside the lease term.']);
        }
        self::endLease($lease, $data['terminated_on'], $r->user);
        return ['id' => $r->id];
    }

    public static function addItem(Request $r): array
    {
        self::find($r);
        $data = $r->validate(['phase' => 'required|in:move_in,move_out', 'item' => 'required|string:200']);
        return ['id' => Db::insert('lease_checklist', $data + ['lease_id' => $r->id])];
    }

    public static function toggleItem(Request $r): array
    {
        $item = Db::one('SELECT c.*, l.building_id FROM lease_checklist c JOIN leases l ON l.id = c.lease_id WHERE c.id = ?', [$r->id]) ?? throw HttpError::notFound('Item');
        Access::row($r->user, $item, 'Item');
        Db::update('lease_checklist', $r->id, $r->validate(['done' => 'bool', 'note' => 'string:255'], true));
        return ['id' => $r->id];
    }

    // ---- documents -------------------------------------------------------

    private static function documentScope(array $u, int $buildingId = 0): array
    {
        [$where, $params] = Access::scope($u, 'd', $buildingId);
        if ($u['role'] === 'technician') {
            $where .= ' AND d.request_id IN (SELECT id FROM requests WHERE assigned_to = ?)';
            $params[] = $u['id'];
        }
        if ($u['role'] === 'tenant_user') $where .= ' AND d.request_id IS NOT NULL';   // agreements stay with the tenant admin
        return [$where, $params];
    }

    public static function documents(Request $r): array
    {
        [$where, $params] = self::documentScope($r->user, $r->int('building_id'));
        foreach (['tenant_id', 'lease_id', 'request_id'] as $key) {
            if ($r->int($key)) { $where .= " AND d.$key = ?"; $params[] = $r->int($key); }
        }
        return Db::all("SELECT d.id, d.name, d.mime, d.size, d.created_at, d.tenant_id, d.lease_id, d.request_id, u.name AS uploaded_by_name
                        FROM documents d JOIN users u ON u.id = d.uploaded_by WHERE $where ORDER BY d.id DESC", $params);
    }

    public static function upload(Request $r): array
    {
        $file = $r->files['file'] ?? null;
        if (!$file || $file['error'] !== UPLOAD_ERR_OK) throw HttpError::invalid('Choose a file of at most 10 MB.', ['file' => 'Upload failed.']);
        if ($file['size'] > 10 * 1024 * 1024) throw HttpError::invalid('The file is larger than 10 MB.', ['file' => 'Too large.']);
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: '';
        if (!isset(self::MIME[$mime])) throw HttpError::invalid('Only PDF, JPG, PNG and WebP files are allowed.', ['file' => 'File type not allowed.']);

        // Ownership is always derived from the parent record, never taken from the client.
        $owner = ['building_id' => null, 'tenant_id' => null, 'lease_id' => null, 'request_id' => null];
        $link = $r->validate(['request_id' => 'int', 'lease_id' => 'int', 'tenant_id' => 'int']);
        if (!empty($link['request_id'])) {
            $q = Maintenance::find($r->user, (int) $link['request_id']);
            $owner = ['building_id' => $q['building_id'], 'tenant_id' => $q['tenant_id'], 'request_id' => $q['id']] + $owner;
        } else {
            if (!in_array($r->user['role'], ['super_admin', 'manager', 'owner'], true)) throw HttpError::forbidden();
            if (!empty($link['lease_id'])) {
                $l = Db::find('leases', (int) $link['lease_id'], 'Lease');
                $owner = ['building_id' => $l['building_id'], 'tenant_id' => $l['tenant_id'], 'lease_id' => $l['id']] + $owner;
            } else {
                $t = Db::find('tenants', (int) ($link['tenant_id'] ?? 0), 'Tenant');
                $owner = ['building_id' => $t['building_id'], 'tenant_id' => $t['id']] + $owner;
            }
            Access::row($r->user, $owner, 'Record');
        }

        $stored = bin2hex(random_bytes(20)) . '.' . self::MIME[$mime];
        if (!move_uploaded_file($file['tmp_name'], Config::uploadDir() . "/$stored")) throw new \RuntimeException('Could not store upload.');
        $id = Db::insert('documents', $owner + [
            'name' => mb_substr(basename(str_replace('\\', '/', $file['name'])), 0, 190), 'stored_name' => $stored,
            'mime' => $mime, 'size' => $file['size'], 'uploaded_by' => $r->user['id'],
        ]);
        Audit::log($r->user, 'upload', 'document', $id);
        return ['id' => $id];
    }

    public static function download(Request $r): mixed
    {
        [$where, $params] = self::documentScope($r->user);
        $doc = Db::one("SELECT d.* FROM documents d WHERE $where AND d.id = ?", [...$params, $r->id]) ?? throw HttpError::notFound('Document');
        $path = Config::uploadDir() . '/' . $doc['stored_name'];
        if (!is_file($path)) throw HttpError::notFound('File');
        header('Content-Type: ' . $doc['mime']);
        header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($doc['name']));
        header('Content-Length: ' . filesize($path));
        readfile($path);
        return null;
    }

    public static function deleteDocument(Request $r): array
    {
        $doc = Db::find('documents', $r->id, 'Document');
        Access::row($r->user, $doc, 'Document');
        Db::run('DELETE FROM documents WHERE id = ?', [$r->id]);
        @unlink(Config::uploadDir() . '/' . $doc['stored_name']);
        Audit::log($r->user, 'delete', 'document', $r->id, ['name' => $doc['name']]);
        return ['ok' => true];
    }

    public static function delete(Request $r): array
    {
        self::find($r);
        Removal::run(fn () => Removal::lease($r->id));
        Audit::log($r->user, 'delete', 'lease', $r->id);
        return ['ok' => true];
    }
}
