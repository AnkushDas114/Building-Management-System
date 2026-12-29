<?php
declare(strict_types=1);
require __DIR__ . '/../src/bootstrap.php';

use App\Core\{Db, Money};
use App\Services\{Billing, Jobs};

$passed = 0; $failed = 0;
function check(string $name, mixed $actual, mixed $expected): void
{
    global $passed, $failed;
    if ($actual === $expected) { $passed++; return; }
    $failed++;
    echo "FAIL $name\n  expected " . var_export($expected, true) . "\n  got      " . var_export($actual, true) . "\n";
}

// ---------- billing arithmetic ----------
$lease = ['billing_cycle' => 'monthly', 'billing_timing' => 'advance', 'start_date' => '2026-01-16', 'end_date' => '2026-04-15', 'bill_from' => '2026-01-16'];
$p = Billing::periods($lease, '2027-01-01');
check('monthly periods', array_map(fn ($x) => $x['start'] . '..' . $x['end'], $p), ['2026-01-16..2026-01-31', '2026-02-01..2026-02-28', '2026-03-01..2026-03-31', '2026-04-01..2026-04-15']);
check('advance issues on period start', $p[1]['issue'], '2026-02-01');
check('arrears issues after period end', Billing::periods(['billing_timing' => 'arrears'] + $lease, '2026-02-01')[0]['issue'], '2026-02-01');
check('horizon limits periods', count(Billing::periods($lease, '2026-02-01')), 2);
check('quarterly periods', count(Billing::periods(['billing_cycle' => 'quarterly', 'start_date' => '2026-01-01', 'end_date' => '2026-12-31', 'bill_from' => '2026-01-01'] + $lease, '2027-01-01')), 4);
check('yearly periods', count(Billing::periods(['billing_cycle' => 'yearly', 'start_date' => '2026-01-01', 'end_date' => '2028-12-31', 'bill_from' => '2026-01-01'] + $lease, '2029-01-01')), 3);
check('termination cuts the last period', Billing::periods($lease + ['terminated_on' => '2026-02-10'], '2027-01-01')[1]['end'], '2026-02-10');
check('bill_from skips history', Billing::periods(['bill_from' => '2026-03-01'] + $lease, '2027-01-01')[0]['start'], '2026-03-01');
check('full month', Billing::charge('1000', '0', '2026-01-01', '2026-02-01', '2026-02-28'), 100000);
check('pro-rata half month', Billing::charge('900', '0', '2026-04-16', '2026-04-16', '2026-04-30'), 45000);
check('quarter is three months', Billing::charge('1000', '0', '2026-01-01', '2026-01-01', '2026-03-31'), 300000);
check('escalation after one year', Billing::charge('1000', '5', '2025-01-01', '2026-01-01', '2026-01-31'), 105000);
check('no escalation in first year', Billing::charge('1000', '5', '2026-01-01', '2026-12-01', '2026-12-31'), 100000);
check('money rounding', Money::str(Money::percent(Money::cents('33.33'), '19')), '6.33');

// ---------- API ----------
final class Client
{
    private string $jar;
    public function __construct() { $this->jar = tempnam('/tmp', 'jar'); }

    /** @return array{0:int,1:mixed} */
    public function call(string $method, string $path, ?array $body = null, bool $multipart = false, bool $csrf = true): array
    {
        $c = curl_init('http://127.0.0.1:8099/api' . $path);
        $headers = $csrf ? ['X-Requested-With: fetch'] : [];
        if ($body !== null && !$multipart) { $headers[] = 'Content-Type: application/json'; $body = json_encode($body); }
        curl_setopt_array($c, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_COOKIEJAR => $this->jar, CURLOPT_COOKIEFILE => $this->jar]);
        if ($body !== null) curl_setopt($c, CURLOPT_POSTFIELDS, $body);
        $raw = (string) curl_exec($c);
        $status = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        curl_close($c);
        return [$status, json_decode($raw, true) ?? $raw];
    }
    public function get(string $p): mixed { return $this->call('GET', $p)[1]; }
    public function post(string $p, array $b = []): array { return $this->call('POST', $p, $b); }
    public function status(string $m, string $p, ?array $b = null): int { return $this->call($m, $p, $b)[0]; }
}

$pw = (string) getenv('DEMO_PASSWORD');
$admin = new Client();
$anon = new Client();
check('health', $anon->status('GET', '/health'), 200);
check('anonymous blocked', $anon->status('GET', '/buildings'), 401);
check('wrong password', $anon->status('POST', '/auth/login', ['email' => 'admin@example.test', 'password' => 'nope-nope-nope']), 401);
check('admin login', $admin->status('POST', '/auth/login', ['email' => 'admin@example.test', 'password' => $pw]), 201);
check('request without CSRF header refused', $admin->call('POST', '/buildings', [], false, false)[0], 403);
check('empty building rejected', $admin->status('POST', '/buildings', []), 422);

/** Invite a user, accept the invitation, return a signed-in client. */
$account = function (Client $by, array $data) use ($pw, &$admin): array {
    [$status, $res] = $by->post('/users', $data);
    if ($status !== 201) throw new RuntimeException("user create failed: $status " . json_encode($res));
    $url = $res['invite_url'] ?? $admin->call('POST', "/users/{$res['id']}/invite")[1]['invite_url'];
    parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
    $client = new Client();
    check("set password {$data['email']}", $client->status('POST', '/auth/set-password', ['token' => $q['token'], 'password' => $pw]), 201);
    check('invite link is single use', $client->status('POST', '/auth/set-password', ['token' => $q['token'], 'password' => $pw]), 422);
    check("login {$data['email']}", $client->status('POST', '/auth/login', ['email' => $data['email'], 'password' => $pw]), 201);
    return [$client, $res['id']];
};

$newAccount = $account;   // $account is reused further down
[$owner, $ownerId] = $account($admin, ['name' => 'Owner A', 'email' => 'oa@example.test', 'role' => 'owner']);
[$manager, $managerId] = $account($admin, ['name' => 'Manager A', 'email' => 'ma@example.test', 'role' => 'manager']);
[$tech, $techId] = $account($admin, ['name' => 'Tech A', 'email' => 'te@example.test', 'role' => 'technician']);

$make = function (string $path, array $data) use (&$admin): int {
    [$status, $res] = $admin->post($path, $data);
    check("create $path", $status, 201);
    if ($status !== 201) echo json_encode($res), "\n";
    return (int) ($res['id'] ?? 0);
};
$bA = $make('/buildings', ['name' => 'Alpha', 'code' => 'ALP', 'tax_label' => 'VAT', 'tax_rate' => 10, 'owner_id' => $ownerId]);
$bB = $make('/buildings', ['name' => 'Beta', 'code' => 'BET', 'tax_label' => 'VAT', 'tax_rate' => 0]);
check('buildings are in rupees', Db::value('SELECT currency FROM buildings WHERE id = ?', [$bA]), 'INR');
check('rupee format', \App\Core\Money::rupees(123456750), '₹12,34,567.50');
check('duplicate building code', $admin->status('POST', '/buildings', ['name' => 'Dup', 'code' => 'alp', 'tax_label' => 'VAT', 'tax_rate' => 0]), 409);
check('staff assigned', $admin->status('PUT', "/buildings/$bA/staff", ['user_ids' => [$managerId, $techId]]), 200);

$fA = $make('/floors', ['building_id' => $bA, 'name' => 'Basement', 'level' => -1]);
$fB = $make('/floors', ['building_id' => $bB, 'name' => 'Ground', 'level' => 0]);
$u1 = $make('/units', ['floor_id' => $fA, 'number' => 'B01', 'type' => 'shop', 'area' => 50]);
$u2 = $make('/units', ['floor_id' => $fA, 'number' => 'B02', 'type' => 'office', 'area' => 60]);
$uB = $make('/units', ['floor_id' => $fB, 'number' => 'G01', 'type' => 'office', 'area' => 70]);
$t1 = $make('/tenants', ['building_id' => $bA, 'name' => 'One Ltd', 'type' => 'company', 'email' => 'one@example.test']);
$t2 = $make('/tenants', ['building_id' => $bA, 'name' => 'Two Ltd', 'type' => 'company', 'email' => 'two@example.test']);
$tB = $make('/tenants', ['building_id' => $bB, 'name' => 'Other Co', 'type' => 'company', 'email' => 'other@example.test']);
[$one, $oneUser] = $account($admin, ['name' => 'One Admin', 'email' => 'u1@example.test', 'role' => 'tenant_admin', 'tenant_id' => $t1]);
[$two] = $account($admin, ['name' => 'Two Admin', 'email' => 'u2@example.test', 'role' => 'tenant_admin', 'tenant_id' => $t2]);
[$staff] = $account($one, ['name' => 'One Staff', 'email' => 's1@example.test', 'role' => 'tenant_user', 'can_view_bills' => false]);
check('tenant admin cannot create staff accounts', $one->status('POST', '/users', ['name' => 'x', 'email' => 'x@example.test', 'role' => 'manager']), 403);
check('manager cannot create a super admin', $manager->status('POST', '/users', ['name' => 'x', 'email' => 'x@example.test', 'role' => 'super_admin']), 403);
check('manager cannot create buildings', $manager->status('POST', '/buildings', ['name' => 'x']), 403);
check('owner adds a floor in own building', $owner->status('POST', '/floors', ['building_id' => $bA, 'name' => 'x', 'level' => 3]), 201);
check('owner cannot add a floor elsewhere', $owner->status('POST', '/floors', ['building_id' => $bB, 'name' => 'x', 'level' => 3]), 404);
check('manager cannot touch another building', $manager->status('POST', '/floors', ['building_id' => $bB, 'name' => 'x', 'level' => 3]), 404);
check('manager cannot edit another tenant', $manager->status('PUT', "/tenants/$tB", ['name' => 'Hacked']), 404);

// ---------- leases and rent ----------
$month = date('Y-m-01');
// Keep next month's early invoice out of the figures, whatever day the tests run on.
check('settings saved', $admin->status('PUT', '/settings', ['generate_ahead_days' => '0']), 200);
$terms = ['start_date' => $month, 'bill_from' => $month, 'end_date' => date('Y-m-d', strtotime("$month +1 year -1 day")), 'rent_amount' => 1000, 'service_charge' => 100, 'billing_cycle' => 'monthly', 'billing_timing' => 'advance', 'late_fee_type' => 'fixed', 'late_fee_value' => 20, 'due_days' => 7, 'grace_days' => 2];
check('cross-building lease rejected', $admin->status('POST', '/leases', ['unit_id' => $uB, 'tenant_id' => $t1] + $terms), 422);
$l1 = $make('/leases', ['unit_id' => $u1, 'tenant_id' => $t1] + $terms);
$make('/leases', ['unit_id' => $u2, 'tenant_id' => $t2] + $terms);
check('double letting rejected', $admin->status('POST', '/leases', ['unit_id' => $u1, 'tenant_id' => $t2] + $terms), 422);
$inv = $one->get('/invoices?kind=rent');
check('one rent invoice per tenant so far', count($inv), 1);
$first = end($inv);
check('rent + service + 10% tax', $first['total'], '1210.00');
$id = (int) $first['id'];
check('generation is idempotent', $admin->post('/invoices/generate')[1]['created'], 0);
check('other tenant cannot read invoice', $two->status('GET', "/invoices/$id"), 404);
check('other tenant cannot filter into it', count($two->get("/invoices?tenant_id=$t1")), 0);
check('staff without bill access', $staff->status('GET', '/invoices'), 403);
check('technician has no billing', $tech->status('GET', '/invoices'), 403);
check('owner sees invoices', $owner->status('GET', "/invoices/$id"), 200);
check('tenant cannot record payment', $one->status('POST', '/payments', ['tenant_id' => $t1, 'amount' => 1, 'paid_on' => date('Y-m-d'), 'method' => 'cash']), 403);

$pay = fn (int $tenant, float $amount) => $manager->post('/payments', ['tenant_id' => $tenant, 'amount' => $amount, 'paid_on' => date('Y-m-d'), 'method' => 'bank']);
check('part payment', $pay($t1, 210)[0], 201);
check('status partial', $admin->get("/invoices/$id")['status'], 'partial');
check('credit note above open amount rejected', $admin->status('POST', "/invoices/$id/credit", ['amount' => 5000, 'reason' => 'x']), 422);
check('void refused after payment', $admin->status('POST', "/invoices/$id/void"), 422);
check('credit note', $admin->status('POST', "/invoices/$id/credit", ['amount' => 100, 'reason' => 'Goodwill']), 201);
[$status, $payment] = $pay($t1, 1000);
check('overpayment accepted', $status, 201);
check('invoice paid', $admin->get("/invoices/$id")['status'], 'paid');
check('excess kept as advance', $admin->get("/tenants/$t1")['advance'], '100.00');
$next = $make('/invoices', ['tenant_id' => $t1, 'kind' => 'other', 'description' => 'Cleaning', 'amount' => 50, 'issue_date' => date('Y-m-d'), 'due_date' => date('Y-m-d')]);
check('advance auto-applied', $admin->get("/invoices/$next")['status'], 'paid');
check('statement balance', array_slice($admin->get("/tenants/$t1/statement"), -1)[0]['balance'], '-45.00');
check('manager cannot reverse payment', $manager->status('DELETE', "/payments/{$payment['id']}"), 403);
check('admin reverses payment', $admin->status('DELETE', "/payments/{$payment['id']}"), 200);
check('invoice reopens', $admin->get("/invoices/$id")['status'], 'partial');
check('CSV export', str_contains((string) $admin->get('/invoices/export'), 'number,building_name'), true);

// Paying from an invoice settles that invoice, even when an older one is open.
$older = $make('/invoices', ['tenant_id' => $t2, 'kind' => 'other', 'description' => 'Older', 'amount' => 10, 'issue_date' => '2025-01-01', 'due_date' => '2025-01-08']);
$chosen = $make('/invoices', ['tenant_id' => $t2, 'kind' => 'other', 'description' => 'Chosen', 'amount' => 10, 'issue_date' => date('Y-m-d'), 'due_date' => date('Y-m-d')]);
check('payment for chosen invoice', $manager->post('/payments', ['tenant_id' => $t2, 'amount' => 11, 'paid_on' => date('Y-m-d'), 'method' => 'cash', 'invoice_id' => $chosen])[0], 201);
check('chosen invoice settled first', [$admin->get("/invoices/$chosen")['status'], $admin->get("/invoices/$older")['status']], ['paid', 'issued']);
check('cannot target another tenant\'s invoice', $manager->post('/payments', ['tenant_id' => $t2, 'amount' => 1, 'paid_on' => date('Y-m-d'), 'method' => 'cash', 'invoice_id' => $id])[0], 404);

// ---------- late fees and reminders ----------
$due = $admin->get("/invoices/$id")['due_date'];
$later = date('Y-m-d', strtotime("$due +5 days"));
check('late fees added', Billing::lateFees($later) >= 1, true);
check('late fee only once', Billing::lateFees($later), 0);
Db::run('DELETE FROM reminder_log');
check('reminders sent', Jobs::reminders($later) > 0, true);
check('reminders not repeated', Jobs::reminders($later), 0);
check('tenant got in-app notices', $one->get('/notifications')['unread'] > 0, true);

// A lease entered today must not produce a bill that is already overdue.
$u4 = $make('/units', ['floor_id' => $fA, 'number' => 'B04', 'type' => 'office', 'area' => 20]);
$let = ['tenant_id' => $t1, 'rent_amount' => 0, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year'))];
check('wrong building tenant rejected on unit edit', $admin->status('PUT', "/units/$uB", $let), 422);
check('bad dates keep the unit unchanged', $admin->status('PUT', "/units/$u4", ['number' => 'ZZ', 'end_date' => '2000-01-01'] + $let), 422);
check('unit number untouched', Db::value('SELECT number FROM units WHERE id = ?', [$u4]), 'B04');
check('tenant assigned from unit edit', $admin->status('PUT', "/units/$u4", $let), 200);
check('lease created for it', (int) Db::value('SELECT tenant_id FROM leases WHERE unit_id = ?', [$u4]), (int) $t1);
check('saving with the same tenant changes nothing', $admin->status('PUT', "/units/$u4", ['area' => 25, 'tenant_id' => $t1]), 200);
check('still one lease', (int) Db::value('SELECT COUNT(*) FROM leases WHERE unit_id = ?', [$u4]), 1);
$u3 = $make('/units', ['floor_id' => $fA, 'number' => 'B03', 'type' => 'office', 'area' => 20]);
$late = $make('/leases', ['unit_id' => $u3, 'tenant_id' => $t2] + array_diff_key($terms, ['bill_from' => 1]) + ['billing_cycle' => 'monthly']);
$fresh = $admin->get("/invoices?lease_id=$late");
check('new lease bills the current period', count($fresh), 1);
check('new lease bill is not overdue', $fresh[0]['due_date'] >= date('Y-m-d'), true);

// ---------- electricity ----------
$d = fn (int $ago) => date('Y-m-d', strtotime("-$ago days"));
$companyId = (int) $one->get('/auth/me')['tenant_id'];
$companyName = Db::value('SELECT name FROM tenants WHERE id = ?', [$companyId]);
$account = $make('/electricity/companies', ['floor_id' => $fA, 'name' => $companyName, 'rate' => 0.5, 'reading' => 100]);
check('existing company is reused', (int) Db::value('SELECT tenant_id FROM power_accounts WHERE id = ?', [$account]), $companyId);
$solar = $make('/electricity/companies', ['floor_id' => $fA, 'name' => 'Only Power Co', 'rate' => 0.8, 'reading' => 0]);
check('new company needs only a name, price and reading', (int) Db::value('SELECT COUNT(*) FROM tenants WHERE name = ?', ['Only Power Co']), 1);
check('same company twice on a floor is refused', $admin->status('POST', '/electricity/companies', ['floor_id' => $fA, 'name' => 'Only Power Co', 'rate' => 1, 'reading' => 0]), 422);
check('price must be above zero', $admin->status('POST', '/electricity/companies', ['floor_id' => $fA, 'name' => 'Free Co', 'rate' => 0, 'reading' => 0]), 422);
check('manager cannot set prices', $manager->status('PUT', "/electricity/companies/$account", ['rate' => 1]), 403);
$enter = fn (int $company, int $ago, $reading, array $x = []) => $manager->post('/electricity/entries', ['company_id' => $company, 'date' => $d($ago), 'reading' => $reading] + $x);
check('units are the difference from the start', $enter($account, 1, 110)[1]['units'], 10);
check('next day is measured from the last', $enter($account, 0, 114)[1]['units'], 4);
check('same day is corrected, not added', $enter($account, 0, 115)[1]['units'], 5);
check('back-filled day', $enter($account, 2, 104)[1]['units'], 4);
check('the day after it is recalculated', (float) Db::value('SELECT units FROM power_entries WHERE account_id = ? AND entry_date = ?', [$account, $d(1)]), 6.0);
$enter($account, 2, '');
check('removing a day recalculates the next', (float) Db::value('SELECT units FROM power_entries WHERE account_id = ? AND entry_date = ?', [$account, $d(1)]), 10.0);
check('lower reading rejected', $enter($account, 0, 50)[0], 422);
check('higher than a later day rejected', $enter($account, 1, 200)[0], 422);
check('replaced meter', $enter($solar, 1, 7, ['reset_start' => 2])[1]['units'], 5);
check('reading after replacement', $enter($solar, 0, 22)[1]['units'], 15);
check('future date rejected', $enter($account, -1, 500)[0], 422);
$view = fn () => array_column($manager->get("/electricity?building_id=$bA")['companies'], null, 'name');
check('unbilled units and amount per company', [(float) $view()[$companyName]['unbilled_units'], (float) $view()[$companyName]['unbilled_amount'], (float) $view()['Only Power Co']['unbilled_amount']], [15.0, 7.5, 16.0]);
check('new price applies to unbilled units', [$admin->status('PUT', "/electricity/companies/$account", ['rate' => 0.6]), (float) $view()[$companyName]['unbilled_amount']], [200, 9.0]);
check('cannot remove with unbilled units', $admin->status('DELETE', "/electricity/companies/$account"), 422);
[$status, $bill] = $admin->post('/electricity/bill', ['building_id' => $bA, 'date' => $d(0), 'company_id' => $account]);
check('one company billed alone', [$status, $bill['created']], [201, 1]);
$e = $one->get('/invoices?kind=electricity')[0];
check('units x price + tax', $e['total'], '9.90');
check('not billed twice', $admin->post('/electricity/bill', ['building_id' => $bA, 'date' => $d(0), 'company_id' => $account])[1]['created'], 0);
check('billed day is locked', $enter($account, 0, 130)[0], 422);
$admin->status('PUT', "/electricity/companies/$account", ['rate' => 2]);
check('billed days keep their price', (float) $one->get('/electricity/entries')[0]['rate'], 0.6);
check('company sees only its own days', array_values(array_unique(array_column($one->get('/electricity/entries'), 'company'))), [$companyName]);
check('other company sees none of them', $two->get('/electricity/entries'), []);
check('tenant cannot open the entry page', $one->status('GET', "/electricity?building_id=$bA"), 403);
check('void releases the days', $admin->status('POST', "/invoices/{$e['id']}/void"), 201);
check('bill all companies', $admin->post('/electricity/bill', ['building_id' => $bA, 'date' => $d(0)])[1]['created'], 2);
check('billed company is kept as history when removed', [$admin->status('DELETE', "/electricity/companies/$solar"), count($view())], [200, 1]);

// ---------- maintenance ----------
[$status, $req] = $one->post('/requests', ['unit_id' => $u1, 'category' => 'electrical', 'title' => 'Socket sparks', 'priority' => 'urgent']);
check('tenant raises request', $status, 201);
$q = $req['id'];
check('cannot raise for another unit', $one->status('POST', '/requests', ['unit_id' => $u2, 'category' => 'other', 'title' => 'x', 'priority' => 'low']), 404);
check('other tenant cannot see it', $two->status('GET', "/requests/$q"), 404);
check('unassigned technician cannot see it', $tech->status('GET', "/requests/$q"), 404);
check('tenant cannot assign', $one->status('PUT', "/requests/$q", ['assigned_to' => $techId]), 422);
check('assign', $manager->status('PUT', "/requests/$q", ['assigned_to' => $techId, 'cost' => 80, 'charge_to' => 'tenant']), 200);
check('status moved to assigned', $tech->get("/requests/$q")['status'], 'assigned');
$manager->post("/requests/$q/comments", ['body' => 'internal only', 'internal' => true]);
check('internal note hidden from tenant', count($one->get("/requests/$q")['comments']), 0);
check('technician resolves', $tech->status('PUT', "/requests/$q", ['status' => 'resolved']), 200);
check('tenant rates and closes', $one->status('PUT', "/requests/$q", ['status' => 'closed', 'rating' => 5]), 200);
check('cost billed to tenant', $manager->status('POST', "/requests/$q/invoice"), 201);
check('not billed twice', $manager->status('POST', "/requests/$q/invoice"), 422);

// ---------- documents ----------
$pdf = tempnam('/tmp', 'doc'); file_put_contents($pdf, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
$bad = tempnam('/tmp', 'bad'); file_put_contents($bad, "<?php echo 1;");
[$status, $doc] = $admin->call('POST', '/documents', ['lease_id' => $l1, 'file' => new CURLFile($pdf, 'application/pdf', 'agreement.pdf')], true);
check('upload agreement', $status, 201);
check('script upload refused', $admin->call('POST', '/documents', ['lease_id' => $l1, 'file' => new CURLFile($bad, 'application/pdf', 'x.pdf')], true)[0], 422);
check('tenant downloads own', $one->status('GET', "/documents/{$doc['id']}/download"), 200);
check('other tenant cannot download', $two->status('GET', "/documents/{$doc['id']}/download"), 404);
check('limited staff cannot download agreement', $staff->status('GET', "/documents/{$doc['id']}/download"), 404);

// ---------- office and dashboards ----------
check('announcement', $manager->post('/announcements', ['building_id' => $bA, 'title' => 'Hello', 'body' => 'World'])[1]['tenants_notified'], 2);
check('manager cannot broadcast to all', $manager->status('POST', '/announcements', ['title' => 'x', 'body' => 'y']), 422);
check('expense', $manager->status('POST', '/expenses', ['building_id' => $bA, 'category' => 'repair', 'description' => 'Door', 'amount' => 40, 'spent_on' => date('Y-m-d')]), 201);
foreach (['admin' => $admin, 'owner' => $owner, 'manager' => $manager, 'technician' => $tech, 'tenant' => $one, 'limited' => $staff] as $who => $c) {
    check("dashboard $who", $c->status('GET', '/dashboard'), 200);
}
$home = $two->get('/dashboard');
check('tenant due split adds up to the balance', number_format(array_sum(array_column($home['due_by_type'], 'amount')), 2, '.', ''), number_format((float) $home['balance'], 2, '.', ''));
check('tenant sees own rentals only', array_column($home['rentals'], 'unit_number'), ['B02', 'B03']);
check('limited staff sees no payments', isset($staff->get('/dashboard')['recent_payments']), false);
check('limited staff sees no balance', isset($staff->get('/dashboard')['balance']), false);
check('analytics', $admin->status('GET', '/analytics'), 200);
check('tenant has no analytics', $one->status('GET', '/analytics'), 403);
foreach (['/buildings', "/buildings/$bA", '/users', '/tenants', '/leases', "/leases/$l1", '/payments', '/electricity/entries', "/electricity?building_id=$bA", '/requests', '/preventive', '/expenses', '/announcements', '/settings', '/email-log', '/audit-log', '/units', "/technicians?building_id=$bA"] as $path) {
    check("GET $path", $admin->status('GET', $path), 200);
}
check('jobs run', $admin->status('POST', '/jobs/run'), 201);
check('SQL injection attempt is inert', $admin->status('GET', '/invoices?status=%27%20OR%201=1--&kind=%27;DROP%20TABLE%20users;--'), 200);

// ---------- termination and account lifecycle ----------
check('terminate lease', $admin->status('POST', "/leases/$l1/terminate", ['terminated_on' => date('Y-m-d')]), 201);
check('disable user', $admin->status('PUT', "/users/$oneUser", ['status' => 'disabled']), 200);
check('disabled user is signed out', $one->status('GET', '/auth/me'), 401);
for ($i = 0; $i < 5; $i++) $anon->post('/auth/login', ['email' => 'oa@example.test', 'password' => 'wrong-wrong']);
check('login rate limit', $anon->post('/auth/login', ['email' => 'oa@example.test', 'password' => $pw])[0], 429);


// ---------- reassigning a unit ----------
$mover = fn (string $n) => $make('/tenants', ['building_id' => $bA, 'name' => $n, 'type' => 'company', 'email' => strtolower(str_replace(' ', '', $n)) . '@example.test']);
$m1 = $mover('Mover One');
$m2 = $mover('Mover Two');
$u5 = $make('/units', ['floor_id' => $fA, 'number' => 'B05', 'type' => 'office', 'area' => 20]);
$rented = ['rent_amount' => 310] + $let;
$admin->status('PUT', "/units/$u5", ['tenant_id' => $m1] + $rented);
$bill = fn (int $tenant) => Db::one("SELECT i.* FROM invoices i JOIN leases l ON l.id = i.lease_id WHERE l.unit_id = ? AND i.tenant_id = ? ORDER BY i.id DESC LIMIT 1", [$u5, $tenant]);
check('first tenant billed', (bool) $bill((int) $m1), true);
$admin->post('/payments', ['tenant_id' => $m1, 'amount' => (float) $bill((int) $m1)['total'], 'paid_on' => date('Y-m-d'), 'method' => 'bank', 'invoice_id' => $bill((int) $m1)['id']]);
check('reassign to another tenant', $admin->status('PUT', "/units/$u5", ['tenant_id' => $m2] + $rented), 200);
check('old lease ended', Db::value('SELECT status FROM leases WHERE unit_id = ? AND tenant_id = ?', [$u5, $m1]), 'terminated');
check('old tenant fully credited for unused days', (float) $bill((int) $m1)['credited'], (float) $bill((int) $m1)['total']);
check('their payment is no longer tied to it', (float) $bill((int) $m1)['paid'], 0.0);
check('new tenant billed', (bool) $bill((int) $m2), true);
check('make vacant', $admin->status('PUT', "/units/$u5", ['tenant_id' => '']), 200);
check('no current tenant', Db::value('SELECT COUNT(*) FROM leases WHERE unit_id = ? AND CURDATE() BETWEEN start_date AND COALESCE(terminated_on, end_date)', [$u5]) == 0, true);
$u6 = $make('/units', ['floor_id' => $fA, 'number' => 'B06', 'type' => 'office', 'area' => 20]);
$admin->status('PUT', "/units/$u6", ['tenant_id' => $m1] + $rented);
$admin->status('PUT', "/units/$u5", ['tenant_id' => $m1, 'move' => true] + $rented);
check('moving ends their other unit', Db::value('SELECT status FROM leases WHERE unit_id = ?', [$u6]), 'terminated');

// ---------- phone numbers ----------
$tel = fn (string $v) => $admin->status('PUT', "/tenants/$m1", ['phone' => $v]);
check('9 digits rejected', $tel('786324892'), 422);
check('11 digits rejected', $tel('98765432101'), 422);
check('letters and symbols rejected', $tel('+919876543'), 422);
check('10 digits accepted', $tel('9876543210'), 200);
check('phone can be left empty', $tel(''), 200);
// ---------- building owner: manager rights, only in their own building ----------
[$own] = $newAccount($admin, ['name' => 'Owner B', 'email' => 'ob@example.test', 'role' => 'owner']);
$bC = $make('/buildings', ['name' => 'Gamma', 'code' => 'GAM', 'tax_label' => 'VAT', 'tax_rate' => 0, 'owner_id' => (int) Db::value("SELECT id FROM users WHERE email = 'ob@example.test'")]);
$fC = $own->post('/floors', ['building_id' => $bC, 'name' => 'G', 'level' => 0])[1]['id'];
$uC = $own->post('/units', ['floor_id' => $fC, 'number' => '1', 'type' => 'office', 'area' => 10])[1]['id'];
$tC = $own->post('/tenants', ['building_id' => $bC, 'name' => 'Gamma Co', 'type' => 'company', 'email' => 'g@example.test'])[1]['id'];
check('own: invite tenant login', $own->status('POST', '/users', ['name' => 'G', 'email' => 'gl@example.test', 'role' => 'tenant_admin', 'tenant_id' => $tC]), 201);
check('own: assign tenant', $own->status('PUT', "/units/$uC", ['tenant_id' => $tC, 'rent_amount' => 100, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year'))]), 200);
check('own: electricity company', $own->status('POST', '/electricity/companies', ['floor_id' => $fC, 'name' => 'Gamma Co', 'rate' => 8, 'reading' => 0]), 201);
check('own: expense', $own->status('POST', '/expenses', ['building_id' => $bC, 'category' => 'repair', 'description' => 'x', 'amount' => 1, 'spent_on' => date('Y-m-d')]), 201);
check('own: edit building', $own->status('PUT', "/buildings/$bC", ['name' => 'Gamma 2', 'owner_id' => $ownerId]), 200);
check('owner cannot hand the building to someone else', (int) Db::value('SELECT owner_id FROM buildings WHERE id = ?', [$bC]) !== (int) $ownerId, true);
check('own: staff list', $own->status('GET', '/staff-accounts'), 200);
check('other: edit building', $own->status('PUT', "/buildings/$bA", ['name' => 'Hijack']), 404);
check('other: staff', $own->status('PUT', "/buildings/$bA/staff", ['user_ids' => []]), 404);
check('other: unit', $own->status('PUT', "/units/$u1", ['area' => 1]), 404);
check('other: tenant', $own->status('PUT', "/tenants/$t1", ['name' => 'Hijack']), 404);
check('other: tenant login', $own->status('POST', '/users', ['name' => 'H', 'email' => 'h@example.test', 'role' => 'tenant_admin', 'tenant_id' => $t1]), 404);
check('other: electricity', $own->status('POST', '/electricity/companies', ['floor_id' => $fA, 'name' => 'H', 'rate' => 1, 'reading' => 0]), 404);
check('other: invoice', $own->status('GET', "/invoices/$id"), 404);
check('owner cannot create buildings', $own->status('POST', '/buildings', ['name' => 'N', 'code' => 'NNN', 'tax_label' => 'VAT', 'tax_rate' => 0]), 403);
check('owner cannot create staff accounts', $own->status('POST', '/users', ['name' => 'M', 'email' => 'm9@example.test', 'role' => 'manager']), 403);
check('owner has no system pages', $own->status('GET', '/settings'), 403);
// ---------- deleting ----------
[$boss] = $newAccount($admin, ['name' => 'Mgr D', 'email' => 'md@example.test', 'role' => 'manager']);
$admin->status('PUT', "/buildings/$bC/staff", ['user_ids' => [(int) Db::value("SELECT id FROM users WHERE email = 'md@example.test'")]]);
$fD = $own->post('/floors', ['building_id' => $bC, 'name' => 'Top', 'level' => 9])[1]['id'];
$uD = $own->post('/units', ['floor_id' => $fD, 'number' => 'D1', 'type' => 'office', 'area' => 10])[1]['id'];
$tD = $own->post('/tenants', ['building_id' => $bC, 'name' => 'Delta Co', 'type' => 'company', 'email' => 'd@example.test'])[1]['id'];
$own->status('PUT', "/units/$uD", ['tenant_id' => $tD, 'rent_amount' => 100, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year'))]);
check('manager cannot delete a floor', $boss->status('DELETE', "/floors/$fD"), 403);
check('manager cannot delete a unit', $boss->status('DELETE', "/units/$uD"), 403);
check('manager cannot delete a tenant', $boss->status('DELETE', "/tenants/$tD"), 403);
check('another owner cannot delete it', $owner->status('DELETE', "/floors/$fD"), 404);
check('floor with a live bill is kept', $own->status('DELETE', "/floors/$fD"), 422);
check('nothing was half deleted', (int) Db::value('SELECT COUNT(*) FROM leases WHERE unit_id = ?', [$uD]), 1);
foreach (Db::all('SELECT id FROM invoices WHERE tenant_id = ?', [$tD]) as $v) $own->post("/invoices/{$v['id']}/void");
check('after voiding, the floor goes', $own->status('DELETE', "/floors/$fD"), 200);
check('with its units and leases', (int) Db::value('SELECT COUNT(*) FROM units WHERE id = ?', [$uD]) + (int) Db::value('SELECT COUNT(*) FROM leases WHERE tenant_id = ?', [$tD]), 0);
$login = $own->post('/users', ['name' => 'D', 'email' => 'dl@example.test', 'role' => 'tenant_admin', 'tenant_id' => $tD])[1]['id'];
check('delete a user', $own->status('DELETE', "/users/$login"), 200);
check('delete a tenant', $own->status('DELETE', "/tenants/$tD"), 200);
check('tenant with payments is kept', $admin->status('DELETE', "/tenants/$t1"), 422);
check('cannot delete yourself', $admin->status('DELETE', '/users/' . (int) Db::value("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1")), 422);
$an = $own->post('/announcements', ['building_id' => $bC, 'title' => 'x', 'body' => 'y'])[1]['id'];
check('delete an announcement', $own->status('DELETE', "/announcements/$an"), 200);
$rq = $own->post('/requests', ['building_id' => $bC, 'category' => 'lift', 'title' => 'z', 'priority' => 'low'])[1]['id'];
check('delete a request', $own->status('DELETE', "/requests/$rq"), 200);
foreach (Db::all('SELECT id FROM invoices WHERE building_id = ?', [$bC]) as $v) $own->post("/invoices/{$v['id']}/void");
check('owner deletes their building', $own->status('DELETE', "/buildings/$bC"), 200);
$paid = $admin->get('/payments');
check('payments say who and where', isset($paid[0]['tenant_name'], $paid[0]['building_name']), true);
check('payments say what they were for', count(array_filter($paid, fn ($p) => $p['kinds'] !== null)) > 0, true);
// ---------- companies renting a floor show up on the electricity page ----------
$bR = $make('/buildings', ['name' => 'Rho', 'code' => 'RHO', 'tax_label' => 'VAT', 'tax_rate' => 0]);
$fR = $make('/floors', ['building_id' => $bR, 'name' => 'First', 'level' => 1]);
$uR = $make('/units', ['floor_id' => $fR, 'number' => '101', 'type' => 'office', 'area' => 10]);
$tR = $make('/tenants', ['building_id' => $bR, 'name' => 'Rho Co', 'type' => 'company', 'email' => 'rho@example.test']);
$admin->status('PUT', "/units/$uR", ['tenant_id' => $tR, 'rent_amount' => 0, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year'))]);
$seen = fn () => $admin->get("/electricity?building_id=$bR");
check('renting company is listed for its floor', [$seen()['renters'][0]['name'] ?? null, $seen()['renters'][0]['floor_id'] ?? null], ['Rho Co', (int) $fR]);
$admin->post('/electricity/companies', ['floor_id' => $fR, 'name' => 'Rho Co', 'rate' => 9, 'reading' => 10]);
check('once priced it is a normal company', [count($seen()['renters']), count($seen()['companies'])], [0, 1]);
check('same tenant, not a duplicate', (int) Db::value('SELECT COUNT(*) FROM tenants WHERE building_id = ?', [$bR]), 1);
// ---------- raising a request for a tenant ----------
$ask = fn (array $x) => $admin->post('/requests', ['building_id' => $bR, 'category' => 'other', 'title' => 'q', 'priority' => 'low'] + $x);
$made = $ask(['tenant_id' => $tR]);
check('request for a tenant without a unit', (int) Db::value('SELECT tenant_id FROM requests WHERE id = ?', [$made[1]['id'] ?? 0]), (int) $tR);
check('unit fills in its tenant', (int) Db::value('SELECT tenant_id FROM requests WHERE id = ?', [$ask(['unit_id' => $uR])[1]['id']]), (int) $tR);
check('tenant of another building rejected', $ask(['tenant_id' => $t1])[0], 422);
check('units list says who rents', (int) $admin->get("/units?building_id=$bR")[0]['tenant_id'], (int) $tR);
// ---------- monthly electricity bills ----------
$m = fn (string $rel) => date('Y-m-d', strtotime($rel));
$admin->post('/electricity/companies', ['floor_id' => $fR, 'name' => 'Month Co', 'rate' => 10, 'reading' => 100, 'joined_on' => $m('first day of -2 months')]);
$mc = (int) Db::value("SELECT a.id FROM power_accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.name = 'Month Co'");
foreach ([[$m('first day of -2 months'), 110], [$m('first day of last month'), 130], [$m('today'), 160]] as [$on, $read]) $admin->post('/electricity/entries', ['company_id' => $mc, 'date' => $on, 'reading' => $read]);
$mine = fn (string $by = 'month') => array_values(array_filter($admin->get("/electricity/periods?building_id=$bR&by=$by"), fn ($p) => $p['company_id'] === $mc));
$p = $mine();
check('one row per month since joining', count($p), 3);
check('each month has its own units', array_map(fn ($x) => (float) $x['units'], array_reverse($p)), [10.0, 20.0, 30.0]);
check('joining month is marked', [$p[2]['first'], $p[0]['first']], [true, false]);
check('invoice one month only', $admin->post('/electricity/bill', ['building_id' => $bR, 'company_id' => $mc, 'from' => $p[1]['from'], 'date' => $p[1]['to']])[1]['created'] ?? null, 1);
$p = $mine();
check('that month shows its invoice', [$p[1]['invoices'] !== '', (float) $p[1]['unbilled_units'], (float) $p[2]['unbilled_units']], [true, 0.0, 10.0]);
check('invoice amount is units times price', (float) Db::value('SELECT subtotal FROM invoices WHERE number = ?', [$p[1]['invoices']]), 200.0);
$admin->status('PUT', "/electricity/companies/$mc", ['rate' => 10, 'cycle' => 'year']);
check('yearly company totals the same units', (float) array_sum(array_column($mine(), 'units')), 60.0);

// ---------- billing start date, billing day and automatic invoices ----------
$pp = \App\Services\Electricity::periods('2026-01-12', 'month', 5, '2026-02-20');
check('periods run from billing day to billing day', array_map(fn ($x) => "{$x['from']}/{$x['to']}/{$x['bill_on']}", $pp), ['2026-01-12/2026-02-04/2026-02-05', '2026-02-05/2026-03-04/2026-03-05']);
$pq = \App\Services\Electricity::periods('2026-01-01', 'quarter', 1, '2026-01-01');
check('a quarter is three months', [$pq[0]['to'], $pq[0]['bill_on']], ['2026-03-31', '2026-04-01']);
$joinedOn = $m('first day of -2 months');
$chargeFrom = $m('first day of last month');
$admin->post('/electricity/companies', ['floor_id' => $fR, 'name' => 'Free Co', 'rate' => 10, 'reading' => 0, 'joined_on' => $joinedOn, 'billing_from' => $chargeFrom]);
$fc = (int) Db::value("SELECT a.id FROM power_accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.name = 'Free Co'");
foreach ([[$joinedOn, 40], [$chargeFrom, 50], [$m('today'), 90]] as [$on, $read]) $admin->post('/electricity/entries', ['company_id' => $fc, 'date' => $on, 'reading' => $read]);
$row = fn () => array_values(array_filter($admin->get("/electricity?building_id=$bR")['companies'], fn ($c) => $c['id'] === $fc))[0];
check('units before the billing date are free', (float) $row()['unbilled_units'], 50.0);
check('current period is shown', $row()['period']['bill_on'], $m('first day of next month'));
check('billing before joining is refused', $admin->status('PUT', "/electricity/companies/$fc", ['rate' => 10, 'billing_from' => $m('first day of -3 months')]), 422);
check('billing day is limited', $admin->status('PUT', "/electricity/companies/$fc", ['rate' => 10, 'bill_day' => 31]), 422);
check('nothing automatic unless chosen', \App\Services\Electricity::autoBill(date('Y-m-d')), 0);
$admin->status('PUT', "/electricity/companies/$fc", ['rate' => 10, 'auto_bill' => 1]);
check('finished period is invoiced by itself', \App\Services\Electricity::autoBill(date('Y-m-d')), 1);
check('only once, and not the running period', [\App\Services\Electricity::autoBill(date('Y-m-d')), (float) $row()['unbilled_units']], [0, 40.0]);
// ---------- rent after a lease changes ----------
$uL = $make('/units', ['floor_id' => $fR, 'number' => '301', 'type' => 'office', 'area' => 10]);
$tL = $make('/tenants', ['building_id' => $bR, 'name' => 'Lease Co', 'type' => 'company', 'email' => 'lease@example.test']);
$y = (int) date('Y') - 1;
$lid = $admin->post('/leases', ['unit_id' => $uL, 'tenant_id' => $tL, 'start_date' => "$y-01-01", 'end_date' => "$y-01-15", 'bill_from' => "$y-01-01", 'rent_amount' => 3100, 'billing_cycle' => 'monthly', 'billing_timing' => 'advance'])[1]['id'];
$rent = fn () => (float) Db::value("SELECT SUM(subtotal) FROM invoices WHERE lease_id = ? AND kind = 'rent'", [$lid]);
check('part month billed', $rent(), 1500.0);
$admin->status('PUT', "/leases/$lid", ['end_date' => "$y-01-31"]);
\App\Services\Billing::generateRent(date('Y-m-d'), (int) $lid);
check('extension bills the remaining days', $rent(), 3100.0);
$admin->status('PUT', "/leases/$lid", ['rent_amount' => 6200]);
$admin->status('PUT', "/leases/$lid", ['end_date' => "$y-01-20"]);
check('shortening credits what was billed, at the billed rent', (float) Db::value("SELECT SUM(c.amount) FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE i.lease_id = ?", [$lid]), 1100.0);

// ---------- a company added again starts from the reading given now ----------
$again = ['floor_id' => $fR, 'name' => 'Again Co', 'rate' => 10, 'reading' => 500, 'joined_on' => $m('first day of last month')];
$ac = $admin->post('/electricity/companies', $again)[1]['id'];
$admin->post('/electricity/entries', ['company_id' => $ac, 'date' => $m('first day of last month'), 'reading' => 510]);
$admin->post('/electricity/bill', ['building_id' => $bR, 'company_id' => $ac, 'date' => date('Y-m-d')]);
$admin->status('DELETE', "/electricity/companies/$ac");
$admin->post('/electricity/companies', ['reading' => 900] + $again);
check('correcting that day counts from the new reading', (float) ($admin->post('/electricity/entries', ['company_id' => $ac, 'date' => date('Y-m-d'), 'reading' => 910])[1]['units'] ?? -1), 10.0);
// ---------- electricity never gets a late fee, even with one on the lease ----------
$uF = $make('/units', ['floor_id' => $fR, 'number' => '401', 'type' => 'office', 'area' => 10]);
$tF = $make('/tenants', ['building_id' => $bR, 'name' => 'Late Co', 'type' => 'company', 'email' => 'late@example.test']);
$admin->post('/leases', ['unit_id' => $uF, 'tenant_id' => $tF, 'start_date' => date('Y-m-01'), 'end_date' => date('Y-m-d', strtotime('+1 year')), 'rent_amount' => 0, 'billing_cycle' => 'monthly', 'billing_timing' => 'advance', 'late_fee_type' => 'fixed', 'late_fee_value' => 25, 'grace_days' => 5]);
$bill = fn (int $tenant) => \App\Services\Billing::createInvoice(['building_id' => $bR, 'tenant_id' => $tenant, 'kind' => 'electricity', 'issue_date' => date('Y-m-d', strtotime('-30 days')), 'due_date' => date('Y-m-d', strtotime('-20 days'))], [['description' => 'Electricity', 'quantity' => 1, 'rate' => '100', 'amount' => 10000]]);
$late = $bill((int) $tF);
\App\Services\Billing::lateFees(date('Y-m-d'));
check('no late fee on overdue electricity', (int) Db::value('SELECT COUNT(*) FROM invoices WHERE source_invoice_id = ?', [$late]), 0);
// ---------- days credited by a shorter lease are billed again when it is extended ----------
$net = fn (int $lease) => (float) Db::value("SELECT SUM(subtotal - credited) FROM invoices WHERE lease_id = ? AND kind = 'rent'", [$lease]);
$extend = function (int $lease, string $to) use ($admin) {
    $admin->status('PUT', "/leases/$lease", ['end_date' => $to]);
    \App\Services\Billing::generateRent(date('Y-m-d'), $lease);
};
$extend((int) $lid, "$y-01-31");
check('credited days are billed again, at the rent of now', $net((int) $lid), 4200.0);
$extend((int) $lid, "$y-01-31");
check('and only once', $net((int) $lid), 4200.0);
$uW = $make('/units', ['floor_id' => $fR, 'number' => '302', 'type' => 'office', 'area' => 10]);
$wid = (int) $admin->post('/leases', ['unit_id' => $uW, 'tenant_id' => $tL, 'start_date' => "$y-01-01", 'end_date' => "$y-02-28", 'bill_from' => "$y-01-01", 'rent_amount' => 3100, 'billing_cycle' => 'monthly', 'billing_timing' => 'advance'])[1]['id'];
\App\Services\Billing::generateRent(date('Y-m-d'), $wid);
$extend($wid, "$y-01-31");
$extend($wid, "$y-02-28");
check('a wholly credited month is billed again', $net($wid), 6200.0);

// ---------- previous reading after a count restarts ----------
$row = fn () => array_values(array_filter($admin->get("/electricity?building_id=$bR")['companies'], fn ($c) => $c['id'] === (int) $ac))[0];
check('previous reading is where the count restarted', (float) $row()['previous'], 900.0);
$admin->post('/electricity/entries', ['company_id' => $ac, 'date' => date('Y-m-d'), 'reading' => '']);
check('clearing that reading keeps the restart', [(float) $row()['previous'], (float) $row()['units']], [900.0, 0.0]);
// ---------- analytics add up, and narrow by floor and tenant ----------
$an = fn (string $q = '') => $admin->get("/analytics?building_id=$bR&months=12$q");
$all = $an();
$sum = fn (array $rows, string $k) => round(array_sum(array_column($rows, $k)), 2);
$dbv = fn (string $sql) => round((float) Db::value($sql, [$bR]), 2);
$since = date('Y-m-01', strtotime('first day of -11 months'));
check('analytics billed matches invoices', $sum($all['trend'], 'billed'), $dbv("SELECT SUM(total - credited) FROM invoices WHERE building_id = ? AND status <> 'void' AND issue_date >= '$since'"));
check('analytics outstanding matches invoices', round((float) $all['balances']['outstanding'], 2), $dbv("SELECT COALESCE(SUM(total - paid - credited),0) FROM invoices WHERE building_id = ? AND status IN ('issued','partial')"));
check('floors add up to the total', $sum($all['by_floor'], 'billed'), $sum($all['trend'], 'billed'));
check('tenants add up to the total', $sum($all['by_tenant'], 'billed'), $sum($all['trend'], 'billed'));
check('tenants add up: owed', $sum($all['by_tenant'], 'outstanding'), round((float) $all['balances']['outstanding'], 2));
$one = $an("&tenant_id=$tL");
check('one tenant', [count($one['by_tenant']), $sum($one['trend'], 'billed'), $one['expenses_by_category']],
    [1, $dbv("SELECT SUM(total - credited) FROM invoices WHERE building_id = ? AND tenant_id = $tL AND status <> 'void' AND issue_date >= '$since'"), null]);
$onFloor = $an("&floor_id=$fR");
check('one floor agrees with its row', [count($onFloor['by_floor']), $sum($onFloor['trend'], 'billed'), $sum($onFloor['trend'], 'units')],
    [1, $sum(array_filter($all['by_floor'], fn ($f) => $f['id'] === (int) $fR), 'billed'), $sum(array_filter($all['by_floor'], fn ($f) => $f['id'] === (int) $fR), 'units')]);
check('collected on a floor is not more than collected', $sum($onFloor['trend'], 'collected') <= $sum($all['trend'], 'collected'), true);
check('a floor of another building shows nothing', $sum($admin->get("/analytics?building_id=$bR&floor_id=1")['trend'], 'billed'), 0.0);
echo "\n$passed passed, $failed failed\n";
exit($failed ? 1 : 0);
