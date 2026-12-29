<?php
declare(strict_types=1);
namespace App\Controllers;

use App\Core\{Db, HttpError, Request};
use App\Services\{Access, Audit, Billing, Removal};

final class Property
{
    private const BUILDING = [
        'name' => 'required|string:150', 'code' => 'required|string:12', 'address' => 'string:255', 'city' => 'string:100', 'country' => 'string:100',
        'tax_label' => 'required|string:20', 'tax_rate' => 'required|number:0', 'owner_id' => 'int',
    ];
    private const UNIT = ['number' => 'required|string:30', 'type' => 'required|in:office,shop,flat,storage,parking,other', 'area' => 'number:0', 'floor_id' => 'required|int'];

    /** Condition: lease $alias covers today. */
    public static function current(string $alias): string
    {
        return "CURDATE() BETWEEN $alias.start_date AND COALESCE($alias.terminated_on, $alias.end_date)";
    }

    public static function buildings(Request $r): array
    {
        $ids = Access::buildingIds($r->user);
        if (!$ids) return [];
        $in = implode(',', $ids);
        $staffView = !Access::isTenant($r->user);
        $counts = $staffView
            ? ", (SELECT COUNT(*) FROM floors f WHERE f.building_id = b.id) AS floors,
                 (SELECT COUNT(*) FROM units u WHERE u.building_id = b.id) AS units,
                 (SELECT COUNT(DISTINCT l.unit_id) FROM leases l WHERE l.building_id = b.id AND " . self::current('l') . ') AS occupied'
            : '';
        return Db::all("SELECT b.id, b.name, b.code, b.address, b.city, b.country, b.currency, b.tax_label, b.tax_rate, b.owner_id, o.name AS owner_name $counts
                        FROM buildings b LEFT JOIN users o ON o.id = b.owner_id WHERE b.id IN ($in) ORDER BY b.name");
    }

    /** Floor-by-floor view. */
    public static function building(Request $r): array
    {
        Access::building($r->user, $r->id);
        $building = Db::one('SELECT b.*, o.name AS owner_name FROM buildings b LEFT JOIN users o ON o.id = b.owner_id WHERE b.id = ?', [$r->id]);
        if (Access::isTenant($r->user) || $r->user['role'] === 'technician') {
            return array_intersect_key($building, array_flip(['id', 'name', 'code', 'address', 'city', 'country', 'currency']));
        }
        $units = Db::all(
            'SELECT u.*, l.id AS lease_id, l.tenant_id, t.name AS tenant_name,
               (SELECT COUNT(*) FROM invoices i WHERE i.lease_id = l.id AND i.status IN (\'issued\',\'partial\') AND i.due_date < CURDATE()) AS overdue,
               (SELECT COUNT(*) FROM requests q WHERE q.unit_id = u.id AND q.status NOT IN (\'resolved\',\'closed\')) AS open_requests
             FROM units u
             LEFT JOIN leases l ON l.unit_id = u.id AND ' . self::current('l') . '
             LEFT JOIN tenants t ON t.id = l.tenant_id
             WHERE u.building_id = ? ORDER BY u.number',
            [$r->id]
        );
        $floors = Db::all('SELECT * FROM floors WHERE building_id = ? ORDER BY level DESC', [$r->id]);
        foreach ($floors as &$f) $f['units'] = array_values(array_filter($units, fn ($u) => $u['floor_id'] === $f['id']));
        unset($f);
        $building['floors'] = $floors;
        $building['staff'] = Db::all('SELECT u.id, u.name, u.role FROM building_staff s JOIN users u ON u.id = s.user_id WHERE s.building_id = ? ORDER BY u.name', [$r->id]);
        return $building;
    }

    private static function buildingData(Request $r, bool $partial): array
    {
        $data = $r->validate(self::BUILDING, $partial);
        if (isset($data['code'])) {
            if (!preg_match('/^[A-Za-z0-9]+$/', $data['code'])) throw HttpError::invalid('Code may contain letters and digits only.', ['code' => 'Letters and digits only.']);
            $data['code'] = strtoupper($data['code']);
        }
        if (!empty($data['owner_id']) && !Db::value("SELECT 1 FROM users WHERE id = ? AND role = 'owner'", [$data['owner_id']])) {
            throw HttpError::invalid('Choose a building owner.', ['owner_id' => 'Not an owner account.']);
        }
        return $data;
    }

    public static function createBuilding(Request $r): array
    {
        $id = Db::insert('buildings', self::buildingData($r, false));
        Audit::log($r->user, 'create', 'building', $id, $r->body);
        return ['id' => $id];
    }

    public static function updateBuilding(Request $r): array
    {
        Access::building($r->user, $r->id);
        $data = self::buildingData($r, true);
        if ($r->user['role'] !== 'super_admin') unset($data['owner_id']);   // only the super admin changes who owns it
        Db::update('buildings', $r->id, $data);
        Audit::log($r->user, 'update', 'building', $r->id, $data);
        return ['id' => $r->id];
    }

    public static function deleteBuilding(Request $r): array
    {
        Access::building($r->user, $r->id);
        Removal::run(fn () => Removal::building($r->id));
        Audit::log($r->user, 'delete', 'building', $r->id);
        return ['ok' => true];
    }

    public static function setStaff(Request $r): array
    {
        Access::building($r->user, $r->id);
        $ids = array_map('intval', is_array($r->body['user_ids'] ?? null) ? $r->body['user_ids'] : []);
        Db::tx(function () use ($r, $ids) {
            Db::run('DELETE FROM building_staff WHERE building_id = ?', [$r->id]);
            foreach (array_unique($ids) as $uid) {
                if (Db::value("SELECT 1 FROM users WHERE id = ? AND role IN ('manager','technician')", [$uid])) {
                    Db::insert('building_staff', ['building_id' => $r->id, 'user_id' => $uid]);
                }
            }
        });
        Audit::log($r->user, 'staff', 'building', $r->id, ['user_ids' => $ids]);
        return ['ok' => true];
    }

    public static function createFloor(Request $r): array
    {
        $data = $r->validate(['building_id' => 'required|int', 'name' => 'required|string:60', 'level' => 'required|int']);
        Access::building($r->user, (int) $data['building_id']);
        $id = Db::insert('floors', $data);
        Audit::log($r->user, 'create', 'floor', $id, $data);
        return ['id' => $id];
    }

    public static function updateFloor(Request $r): array
    {
        $floor = Db::find('floors', $r->id, 'Floor');
        Access::row($r->user, $floor, 'Floor');
        Db::update('floors', $r->id, $r->validate(['name' => 'required|string:60', 'level' => 'required|int']));
        return ['id' => $r->id];
    }

    public static function deleteFloor(Request $r): array
    {
        $floor = Db::find('floors', $r->id, 'Floor');
        Access::row($r->user, $floor, 'Floor');
        Removal::run(fn () => Removal::floor($r->id));
        Audit::log($r->user, 'delete', 'floor', $r->id);
        return ['ok' => true];
    }

    public static function units(Request $r): array
    {
        $tenant = Access::isTenant($r->user);
        [$where, $params] = Access::scope($r->user, 'u', $r->int('building_id'), false);
        if ($tenant) {
            $where .= ' AND EXISTS (SELECT 1 FROM leases l WHERE l.unit_id = u.id AND l.tenant_id = ? AND ' . self::current('l') . ')';
            $params[] = $r->user['tenant_id'];
        }
        // Staff also get who rents each unit now, so forms can match units and tenants.
        $renter = $tenant ? '' : ', (SELECT l.tenant_id FROM leases l WHERE l.unit_id = u.id AND ' . self::current('l') . ' LIMIT 1) AS tenant_id';
        return Db::all("SELECT u.*, f.name AS floor_name $renter FROM units u JOIN floors f ON f.id = u.floor_id WHERE $where ORDER BY f.level, u.number", $params);
    }

    private static function assertFloor(int $floorId, int $buildingId): void
    {
        if (!Db::value('SELECT 1 FROM floors WHERE id = ? AND building_id = ?', [$floorId, $buildingId])) {
            throw HttpError::invalid('Choose a floor of this building.', ['floor_id' => 'Invalid floor.']);
        }
    }

    public static function createUnit(Request $r): array
    {
        $data = $r->validate(self::UNIT);
        $floor = Db::find('floors', (int) $data['floor_id'], 'Floor');
        Access::row($r->user, $floor, 'Floor');
        $data['area'] ??= 0;
        $id = Db::insert('units', $data + ['building_id' => $floor['building_id']]);
        Audit::log($r->user, 'create', 'unit', $id, $data);
        return ['id' => $id];
    }

    public static function updateUnit(Request $r): array
    {
        $unit = Db::find('units', $r->id, 'Unit');
        Access::row($r->user, $unit, 'Unit');
        $data = $r->validate(self::UNIT, true);
        if (isset($data['floor_id'])) self::assertFloor((int) $data['floor_id'], (int) $unit['building_id']);
        // The tenant can be changed right here: the old lease ends and the new one starts, billed monthly in advance.
        $lease = Db::tx(function () use ($r, $unit, $data) {
            Db::update('units', $r->id, $data);
            if (!array_key_exists('tenant_id', $r->body)) return 0;
            $tenant = (int) $r->body['tenant_id'];
            $current = Db::one('SELECT * FROM leases WHERE unit_id = ? AND ' . self::current('leases'), [$r->id]);
            if ($tenant === (int) ($current['tenant_id'] ?? 0)) return 0;
            if (!$tenant) {
                $from = $r->validate(['vacant_from' => 'date'])['vacant_from'] ?? date('Y-m-d');
                $last = date('Y-m-d', strtotime("$from -1 day"));
                if ($from < $current['start_date'] || $last > $current['end_date']) throw HttpError::invalid('Choose a date within the lease.', ['vacant_from' => 'Outside the lease.']);
                Leases::endLease($current, $last, $r->user);
                return 0;
            }
            return Leases::open([
                'unit_id' => $r->id, 'tenant_id' => $tenant, 'start_date' => $r->body['start_date'] ?? null, 'end_date' => $r->body['end_date'] ?? null,
                'rent_amount' => ($r->body['rent_amount'] ?? '') === '' ? 0 : $r->body['rent_amount'], 'billing_cycle' => 'monthly', 'billing_timing' => 'advance',
                'replace' => true, 'move' => !empty($r->body['move']),
            ], $r->user);
        });
        Audit::log($r->user, 'update', 'unit', $r->id, $data);
        if ($lease) Billing::generateRent(date('Y-m-d'), $lease);
        return ['id' => $r->id];
    }

    public static function deleteUnit(Request $r): array
    {
        $unit = Db::find('units', $r->id, 'Unit');
        Access::row($r->user, $unit, 'Unit');
        Removal::run(fn () => Removal::unit($r->id));
        Audit::log($r->user, 'delete', 'unit', $r->id);
        return ['ok' => true];
    }
}
