<?php
declare(strict_types=1);
require __DIR__ . '/../src/bootstrap.php';

use App\Core\{Db, Money};
use App\Services\{Billing, Electricity};

/** First start only. Demo data goes through the same services the app uses, so it is consistent. */
if (Db::value('SELECT COUNT(*) FROM users') > 0) exit(0);

$password = (string) getenv('DEMO_PASSWORD');
if (strlen($password) < 8) {
    fwrite(STDERR, "Set DEMO_PASSWORD (8+ characters) in .env to create the first account.\n");
    exit(1);
}
$hash = password_hash($password, PASSWORD_DEFAULT);
$user = fn (string $name, string $email, string $role, ?int $tenant = null) =>
    Db::insert('users', ['name' => $name, 'email' => $email, 'role' => $role, 'tenant_id' => $tenant, 'password_hash' => $hash, 'status' => 'active']);

$admin = $user('System Admin', 'admin@example.test', 'super_admin');
if (getenv('SEED_DEMO') !== 'true') {
    echo "Created admin@example.test\n";
    exit(0);
}

mt_srand(42);
$today = new DateTimeImmutable('today');
$d = fn (string $mod) => $today->modify($mod)->format('Y-m-d');

$owner = $user('Demo Owner', 'owner@example.test', 'owner');
$manager = $user('Demo Manager', 'manager@example.test', 'manager');
$tech = $user('Demo Technician', 'technician@example.test', 'technician');

$buildings = [
    ['Riverside Tower', 'RST', 'Hafenstrasse 12', 'Hamburg', [-1 => 'Basement', 0 => 'Ground floor', 1 => 'First floor', 2 => 'Second floor']],
    ['Parkview House', 'PVH', 'Parkallee 4', 'Bremen', [0 => 'Ground floor', 1 => 'First floor']],
];
$names = ['Nordlicht Bakery', 'Kontor Legal', 'Blue Harbor Studio', 'Vita Physio', 'Orbit Software', 'Grunwald Books', 'Meridian Travel', 'Atlas Architects', 'Fennel Cafe'];
$t = 0;

foreach ($buildings as $bi => [$name, $code, $address, $city, $floors]) {
    $bid = Db::insert('buildings', ['owner_id' => $owner, 'name' => $name, 'code' => $code, 'address' => $address, 'city' => $city, 'country' => 'Germany', 'currency' => 'INR', 'tax_label' => 'GST', 'tax_rate' => 19]);
    foreach ([$manager, $tech] as $staff) Db::insert('building_staff', ['building_id' => $bid, 'user_id' => $staff]);
    $companies = [];
    foreach ($floors as $level => $floorName) {
        $fid = Db::insert('floors', ['building_id' => $bid, 'name' => $floorName, 'level' => $level]);
        $count = $level < 0 ? 2 : 3;
        for ($n = 1; $n <= $count; $n++) {
            $number = ($level < 0 ? 'B' : $level) . '0' . $n;
            $type = $level < 0 ? ($n === 1 ? 'storage' : 'parking') : ($level === 0 ? 'shop' : 'office');
            $area = mt_rand(40, 160);
            $uid = Db::insert('units', ['building_id' => $bid, 'floor_id' => $fid, 'number' => $number, 'type' => $type, 'area' => $area]);
            if ($level < 0 || ($n === 3 && $level !== 1) || $t >= count($names)) continue;   // leave some vacant

            $tname = $names[$t];
            $email = $t === 0 ? 'tenant@example.test' : 'contact' . $t . '@example.test';
            $tid = Db::insert('tenants', ['building_id' => $bid, 'name' => $tname, 'contact_name' => "$tname contact", 'email' => $email, 'phone' => '98' . mt_rand(10000000, 99999999)]);
            if ($t === 0) {
                $user('Demo Tenant', 'tenant@example.test', 'tenant_admin', $tid);
                $user('Demo Tenant Staff', 'staff@example.test', 'tenant_user', $tid);
            }
            $start = $today->modify('first day of this month')->modify('-' . mt_rand(7, 20) . ' months')->format('Y-m-d');
            $lease = [
                'building_id' => $bid, 'unit_id' => $uid, 'tenant_id' => $tid, 'start_date' => $start,
                'end_date' => $t === 3 ? $d('+55 days') : (new DateTimeImmutable($start))->modify('+3 years -1 day')->format('Y-m-d'),
                'bill_from' => $d('first day of -5 months'), 'rent_amount' => $area * mt_rand(11, 18), 'service_charge' => $area * 2,
                'deposit_amount' => $area * 40, 'billing_cycle' => $t === 4 ? 'quarterly' : 'monthly', 'due_days' => 7,
                'late_fee_type' => 'fixed', 'late_fee_value' => 25,
            ];
            Db::insert('leases', $lease);
            $companies[] = [Db::insert('power_accounts', ['building_id' => $bid, 'floor_id' => $fid, 'tenant_id' => $tid, 'rate' => 0.39, 'start_reading' => mt_rand(1000, 5000)]), mt_rand(8, 30)];
            $t++;
        }
    }
    foreach ($companies as [$accountId, $avg]) {
        $account = Db::find('power_accounts', $accountId);
        $reading = (float) $account['start_reading'];
        for ($day = 75; $day >= 1; $day--) {
            $reading += round($avg * mt_rand(75, 125) / 100, 1);
            Electricity::record($account, $d("-$day days"), (string) round($reading, 1), null, $manager);
        }
    }
}

Billing::generateRent($today->format('Y-m-d'));
foreach (Db::all('SELECT id FROM buildings') as $b) {
    foreach ([2, 1] as $ago) {
        $first = $today->modify("first day of -$ago months");
        Electricity::bill((int) $b['id'], $first->modify('last day of this month')->format('Y-m-d'), $first->modify('+1 month')->format('Y-m-d'));
    }
}

// Pay most past invoices, so there is a realistic mix of paid, partial and overdue.
foreach (Db::all('SELECT * FROM invoices WHERE due_date < ? ORDER BY due_date, id', [$d('-1 day')]) as $i) {
    $slot = (int) $i['tenant_id'] % 5;
    if ($slot === 2 && $i['due_date'] > $d('-60 days')) continue;
    $cents = Money::cents($i['total']);
    if ($slot === 3 && $i['due_date'] > $d('-45 days')) $cents = intdiv($cents, 2);
    Billing::recordPayment([
        'building_id' => $i['building_id'], 'tenant_id' => $i['tenant_id'], 'amount' => Money::str($cents),
        'paid_on' => min($i['due_date'], $d('today')), 'method' => 'bank', 'reference' => $i['number'], 'recorded_by' => $manager,
    ]);
}

$jobs = [
    ['electrical', 'Corridor lights flickering', 'high', 'assigned'], ['cleanliness', 'Staircase needs cleaning', 'low', 'open'],
    ['hvac', 'Office heating not warm', 'urgent', 'in_progress'], ['plumbing', 'Leaking tap in pantry', 'medium', 'resolved'],
    ['lift', 'Lift stops between floors', 'urgent', 'open'], ['security', 'Entrance door does not lock', 'high', 'closed'],
];
$occupied = Db::all('SELECT l.building_id, l.tenant_id, l.unit_id FROM leases l ORDER BY l.id');
foreach ($jobs as $i => [$category, $title, $priority, $status]) {
    $l = $occupied[$i % count($occupied)];
    $done = in_array($status, ['resolved', 'closed'], true);
    Db::insert('requests', [
        'building_id' => $l['building_id'], 'tenant_id' => $l['tenant_id'], 'unit_id' => $l['unit_id'], 'category' => $category, 'title' => $title,
        'description' => $title . '. Please take a look.', 'priority' => $priority, 'status' => $status,
        'assigned_to' => $status === 'open' ? null : $tech, 'due_at' => $today->modify('+' . ($i - 1) . ' days')->format('Y-m-d 17:00:00'),
        'resolved_at' => $done ? $today->format('Y-m-d 10:00:00') : null, 'cost' => $done ? 85 : 0, 'created_by' => $admin,
        'created_at' => $today->modify('-' . (8 - $i) . ' days')->format('Y-m-d 09:00:00'),
    ]);
}
$bid = (int) Db::value('SELECT MIN(id) FROM buildings');
foreach ([['utility', 'Electricity supplier invoice', 640, '-20 days'], ['cleaning', 'Cleaning contract', 380, '-12 days'], ['insurance', 'Building insurance', 910, '-45 days'], ['repair', 'Lift service', 260, '-6 days']] as [$c, $desc, $amount, $when]) {
    Db::insert('expenses', ['building_id' => $bid, 'category' => $c, 'description' => $desc, 'amount' => $amount, 'spent_on' => $d($when)]);
}
Db::insert('preventive_tasks', ['building_id' => $bid, 'title' => 'Lift inspection', 'category' => 'lift', 'frequency_days' => 90, 'next_due' => $d('+12 days')]);
Db::insert('preventive_tasks', ['building_id' => $bid, 'title' => 'Fire extinguisher check', 'category' => 'security', 'frequency_days' => 365, 'next_due' => $d('+40 days')]);
Db::insert('announcements', ['building_id' => $bid, 'title' => 'Water supply maintenance', 'body' => 'Water will be off on Monday from 09:00 to 11:00.', 'created_by' => $admin]);

require __DIR__ . '/demo_company.php';
echo addDemoCompany();

// Do not email a backlog of demo history.
Db::run("UPDATE email_queue SET status = 'sent', sent_at = NOW()");
Db::run('UPDATE notifications SET read_at = NOW()');
echo "Demo data created.\n";
