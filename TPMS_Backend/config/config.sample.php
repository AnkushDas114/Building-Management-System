<?php
/*
 * BMS API: server configuration. Copy to config.php and replace every CHANGE_ME. config.php is never committed.
 * On the first request the API creates all tables and the first administrator.
 * An empty database, or the one of the old TPMS: its tables are then DELETED with their data.
 * The database is created too if the MySQL user may do so; on most shared hosts create it in the control panel first.
 *
 * Environment variables win over this file: BMS_DB_HOST, BMS_DB_NAME, BMS_MAIL_HOST, ...
 */
return [
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'CHANGE_ME',
        'user' => 'CHANGE_ME',
        'pass' => 'CHANGE_ME',
    ],

    // First administrator (Super Admin): created only while there are no users. Password: 10 characters or more.
    // Remove this block after the first sign-in.
    'admin' => [
        'name' => 'Administrator',
        'email' => 'CHANGE_ME',
        'password' => 'CHANGE_ME',
    ],

    // Outgoing email: invitations, invoices, reminders. With an empty host the mail function of the server is used,
    // which often ends up in spam. Better: a mailbox of your own domain, see "email accounts" in the control panel.
    'mail' => [
        'host' => '',            // e.g. mail.talentshapersorbit.com
        'port' => 465,           // 465 = SSL, 587 = STARTTLS
        'user' => '',            // e.g. billing@talentshapersorbit.com
        'pass' => '',
        'from' => '',            // empty = same as user
        'from_name' => 'Building Management',
    ],

    // Refuse plain http, so that passwords are never sent unencrypted.
    'force_https' => true,

    'timezone' => 'Asia/Kolkata',
];
