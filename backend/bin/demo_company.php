<?php
declare(strict_types=1);
require_once __DIR__ . '/../src/bootstrap.php';

use App\Core\{Db, Money};
use App\Services\{Billing, Electricity};

/** A sample tenant company with paid, overdue and upcoming bills. Safe to run again. */
function addDemoCompany(): string
{
    $email = 'kirti@example.test';
    if (Db::value('SELECT 1 FROM users WHERE email = ?', [$email])) return "Already there: $email\n";
    $password = (string) getenv('DEMO_PASSWORD');
    if (strlen($password) < 8) throw new RuntimeException('DEMO_PASSWORD is not set.');

    $unit = Db::one(
        "SELECT u.*, b.code FROM units u JOIN buildings b ON b.id = u.building_id
         WHERE u.type IN ('office','shop') AND NOT EXISTS (SELECT 1 FROM leases l WHERE l.unit_id = u.id)
         ORDER BY b.id, u.number DESC LIMIT 1"
    ) ?? throw new RuntimeException('No vacant unit without history is available.');
    $bid = (int) $unit['building_id'];
    $today = new DateTimeImmutable('today');
    $from = $today->modify('first day of -2 months');

    $tid = Db::insert('tenants', ['building_id' => $bid, 'name' => 'Kirti Solar Power', 'contact_name' => 'Company owner', 'email' => $email]);
    Db::insert('users', ['name' => 'Kirti Owner', 'email' => $email, 'role' => 'tenant_admin', 'tenant_id' => $tid, 'password_hash' => password_hash($password, PASSWORD_DEFAULT), 'status' => 'active']);
    $lease = Db::insert('leases', [
        'building_id' => $bid, 'unit_id' => $unit['id'], 'tenant_id' => $tid, 'start_date' => $from->format('Y-m-d'),
        'end_date' => $from->modify('+2 years -1 day')->format('Y-m-d'), 'bill_from' => $from->format('Y-m-d'),
        'rent_amount' => 1500, 'service_charge' => 150, 'deposit_amount' => 4500, 'due_days' => 7,
    ]);
    $account = Db::find('power_accounts', Db::insert('power_accounts', ['building_id' => $bid, 'floor_id' => $unit['floor_id'], 'tenant_id' => $tid, 'rate' => 0.35, 'start_reading' => 2000]));
    $reading = 2000;
    for ($day = (int) $from->diff($today)->days; $day >= 1; $day--) {
        $reading += 14 + ($day % 7);
        Electricity::record($account, $today->modify("-$day days")->format('Y-m-d'), (string) $reading, null, null);
    }
    Billing::generateRent($today->format('Y-m-d'), $lease);
    foreach ([2, 1] as $ago) {
        $first = $today->modify("first day of -$ago months");
        Electricity::bill($bid, $first->modify('last day of this month')->format('Y-m-d'), $first->modify('+1 month')->format('Y-m-d'), (int) $account['id']);
    }
    // The two oldest months are paid; this month's and anything later stay open.
    $old = Db::all('SELECT * FROM invoices WHERE tenant_id = ? AND issue_date < ? ORDER BY due_date, id', [$tid, $today->modify('first day of this month')->format('Y-m-d')]);
    foreach ($old as $i) {
        Billing::recordPayment([
            'building_id' => $bid, 'tenant_id' => $tid, 'amount' => Money::str(Money::cents($i['total'])),
            'paid_on' => min($i['due_date'], $today->format('Y-m-d')), 'method' => 'bank', 'reference' => $i['number'],
        ], (int) $i['id']);
    }
    return "Created Kirti Solar Power in unit {$unit['number']}, login $email\n";
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) echo addDemoCompany();
