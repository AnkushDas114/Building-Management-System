<?php
declare(strict_types=1);
require __DIR__ . '/../src/bootstrap.php';

use App\Services\{Jobs, Notify};

$lastJobs = 0;
while (true) {
    try {
        if (time() - $lastJobs >= 3600) {
            echo date('c'), ' jobs ', json_encode(Jobs::run()), PHP_EOL;
            $lastJobs = time();
        }
        Notify::flushEmails();
    } catch (\Throwable $e) {
        error_log('Scheduler: ' . $e->getMessage());
        exit(1);   // Docker restarts us with a fresh database connection
    }
    sleep(20);
}
