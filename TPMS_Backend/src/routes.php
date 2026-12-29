<?php
declare(strict_types=1);

use App\Controllers\{Auth, Billing, Electricity, Insights, Leases, Maintenance, Office, People, Property};
use App\Core\Db;

/** @var App\Core\Router $router */
$M = ['manager', 'owner'];                     // super_admin is implied everywhere; each is limited to their buildings
$OWN = ['owner'];                              // the owner of that building (and super_admin)
$STAFF = ['manager', 'owner'];
$TENANT = ['tenant_admin', 'tenant_user'];
$MONEY = [...$STAFF, ...$TENANT];
$ADMIN = [];                                   // super_admin only

$r = fn (string $method, string $path, array $handler, array|string|null $roles = '*') => $router->add($method, "/api$path", $handler(...), $roles);

$router->add('GET', '/api/health', fn () => ['ok' => true, 'needs_setup' => !Db::value('SELECT 1 FROM users LIMIT 1')], null);

$r('POST', '/auth/login', [Auth::class, 'login'], null);
$r('POST', '/auth/logout', [Auth::class, 'logout'], null);
$r('POST', '/auth/forgot', [Auth::class, 'forgot'], null);
$r('POST', '/auth/set-password', [Auth::class, 'setPassword'], null);
$r('GET', '/auth/me', [Auth::class, 'me']);
$r('PUT', '/auth/profile', [Auth::class, 'profile']);

$r('GET', '/buildings', [Property::class, 'buildings']);
$r('POST', '/buildings', [Property::class, 'createBuilding'], $ADMIN);
$r('GET', '/buildings/{id}', [Property::class, 'building']);
$r('PUT', '/buildings/{id}', [Property::class, 'updateBuilding'], $OWN);
$r('DELETE', '/buildings/{id}', [Property::class, 'deleteBuilding'], $OWN);
$r('PUT', '/buildings/{id}/staff', [Property::class, 'setStaff'], $OWN);
$r('GET', '/staff-accounts', [People::class, 'staffAccounts'], $OWN);
$r('POST', '/floors', [Property::class, 'createFloor'], $M);
$r('PUT', '/floors/{id}', [Property::class, 'updateFloor'], $M);
$r('DELETE', '/floors/{id}', [Property::class, 'deleteFloor'], $OWN);
$r('GET', '/units', [Property::class, 'units'], [...$STAFF, ...$TENANT]);
$r('POST', '/units', [Property::class, 'createUnit'], $M);
$r('PUT', '/units/{id}', [Property::class, 'updateUnit'], $M);
$r('DELETE', '/units/{id}', [Property::class, 'deleteUnit'], $OWN);

$r('GET', '/users', [People::class, 'users'], [...$M, 'tenant_admin']);
$r('POST', '/users', [People::class, 'createUser'], [...$M, 'tenant_admin']);
$r('PUT', '/users/{id}', [People::class, 'updateUser'], [...$M, 'tenant_admin']);
$r('POST', '/users/{id}/invite', [People::class, 'invite'], [...$M, 'tenant_admin']);
$r('GET', '/tenants', [People::class, 'tenants'], [...$STAFF, 'tenant_admin']);
$r('POST', '/tenants', [People::class, 'createTenant'], $M);
$r('GET', '/tenants/{id}', [People::class, 'tenant'], [...$STAFF, 'tenant_admin']);
$r('PUT', '/tenants/{id}', [People::class, 'updateTenant'], $M);

$r('GET', '/leases', [Leases::class, 'index'], $MONEY);
$r('POST', '/leases', [Leases::class, 'create'], $M);
$r('GET', '/leases/{id}', [Leases::class, 'show'], $MONEY);
$r('PUT', '/leases/{id}', [Leases::class, 'update'], $M);
$r('POST', '/leases/{id}/terminate', [Leases::class, 'terminate'], $M);
$r('POST', '/leases/{id}/checklist', [Leases::class, 'addItem'], $M);
$r('PUT', '/checklist/{id}', [Leases::class, 'toggleItem'], $M);
$r('GET', '/documents', [Leases::class, 'documents']);
$r('POST', '/documents', [Leases::class, 'upload'], [...$M, 'technician', ...$TENANT]);
$r('GET', '/documents/{id}/download', [Leases::class, 'download']);
$r('DELETE', '/documents/{id}', [Leases::class, 'deleteDocument'], $OWN);

$r('GET', '/invoices', [Billing::class, 'invoices'], $MONEY);
$r('POST', '/invoices', [Billing::class, 'createInvoice'], $M);
$r('GET', '/invoices/export', [Billing::class, 'export'], $MONEY);
$r('POST', '/invoices/generate', [Billing::class, 'generate'], $M);
$r('GET', '/invoices/{id}', [Billing::class, 'invoice'], $MONEY);
$r('POST', '/invoices/{id}/void', [Billing::class, 'void'], $M);
$r('POST', '/invoices/{id}/credit', [Billing::class, 'credit'], $M);
$r('POST', '/invoices/{id}/remind', [Billing::class, 'remind'], $M);
$r('GET', '/payments', [Billing::class, 'payments'], $MONEY);
$r('POST', '/payments', [Billing::class, 'createPayment'], $M);
$r('DELETE', '/payments/{id}', [Billing::class, 'reversePayment'], $OWN);
$r('GET', '/tenants/{id}/statement', [Billing::class, 'statement'], $MONEY);

$r('GET', '/electricity', [Electricity::class, 'overview'], $STAFF);
$r('POST', '/electricity/companies', [Electricity::class, 'addCompany'], $OWN);
$r('PUT', '/electricity/companies/{id}', [Electricity::class, 'setRate'], $OWN);
$r('DELETE', '/electricity/companies/{id}', [Electricity::class, 'removeCompany'], $OWN);
$r('GET', '/electricity/periods', [Electricity::class, 'periods'], $STAFF);
$r('GET', '/electricity/entries', [Electricity::class, 'history'], $MONEY);
$r('POST', '/electricity/entries', [Electricity::class, 'saveEntry'], $M);
$r('POST', '/electricity/bill', [Electricity::class, 'bill'], $M);

$r('GET', '/requests', [Maintenance::class, 'index']);
$r('POST', '/requests', [Maintenance::class, 'create'], [...$M, ...$TENANT]);
$r('GET', '/requests/{id}', [Maintenance::class, 'show']);
$r('PUT', '/requests/{id}', [Maintenance::class, 'update']);
$r('POST', '/requests/{id}/comments', [Maintenance::class, 'comment']);
$r('POST', '/requests/{id}/invoice', [Maintenance::class, 'invoice'], $M);
$r('GET', '/technicians', [Maintenance::class, 'technicians'], $STAFF);
$r('GET', '/preventive', [Maintenance::class, 'preventive'], $STAFF);
$r('POST', '/preventive', [Maintenance::class, 'createPreventive'], $M);
$r('POST', '/preventive/{id}/done', [Maintenance::class, 'done'], $M);
$r('DELETE', '/preventive/{id}', [Maintenance::class, 'deletePreventive'], $OWN);

$r('GET', '/expenses', [Office::class, 'expenses'], $STAFF);
$r('POST', '/expenses', [Office::class, 'createExpense'], $M);
$r('DELETE', '/expenses/{id}', [Office::class, 'deleteExpense'], $OWN);
$r('GET', '/announcements', [Office::class, 'announcements']);
$r('POST', '/announcements', [Office::class, 'announce'], $M);
$r('GET', '/notifications', [Office::class, 'notifications']);
$r('POST', '/notifications/read', [Office::class, 'markRead']);
$r('GET', '/settings', [Office::class, 'settings'], $ADMIN);
$r('PUT', '/settings', [Office::class, 'saveSettings'], $ADMIN);
$r('GET', '/email-log', [Office::class, 'emails'], $ADMIN);
$r('GET', '/audit-log', [Office::class, 'audit'], $ADMIN);
$r('POST', '/jobs/run', [Office::class, 'runJobs'], $ADMIN);

$r('GET', '/dashboard', [Insights::class, 'dashboard']);
$r('GET', '/analytics', [Insights::class, 'analytics'], $STAFF);

// Deleting is for the super admin and the building's owner only.
$r('DELETE', '/tenants/{id}', [People::class, 'deleteTenant'], $OWN);
$r('DELETE', '/users/{id}', [People::class, 'deleteUser'], $OWN);
$r('DELETE', '/leases/{id}', [Leases::class, 'delete'], $OWN);
$r('DELETE', '/requests/{id}', [Maintenance::class, 'delete'], $OWN);
$r('DELETE', '/announcements/{id}', [Office::class, 'deleteAnnouncement'], $OWN);
