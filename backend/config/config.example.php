<?php
// Copy to config.local.php (never commit that file) and fill in your hosting values.
return [
    'DB_HOST' => 'localhost',
    'DB_NAME' => 'bms',
    'DB_USER' => 'bms',
    'DB_PASSWORD' => '',
    'APP_URL' => 'https://your-domain.example',   // used in emailed links; https turns on secure cookies
    'SMTP_HOST' => 'localhost',
    'SMTP_PORT' => '25',
    'MAIL_FROM' => 'no-reply@your-domain.example',
    'TZ' => 'Asia/Kolkata',
    'DEMO_PASSWORD' => '',                         // password for the first admin account, 8+ characters
    'SEED_DEMO' => 'false',
];
