<?php
declare(strict_types=1);
require __DIR__ . '/../bootstrap.php';

use App\Services\{Jobs, Notify};

// "--once" does one round and stops, for hosts that only offer cron.
$once = in_array('--once', $argv, true);
$lastJobs = 0;
while (true) {
    try {
        if (time() - $lastJobs >= 3600) {
            echo date('c'), ' jobs ', json_encode(Jobs::run()), PHP_EOL;
            $lastJobs = time();
        }
        Notify::flushEmails();
        if ($once) exit(0);
    } catch (\Throwable $e) {
        error_log('Scheduler: ' . $e->getMessage());
        exit(1);   // Docker restarts us with a fresh database connection
    }
    sleep(20);
}
