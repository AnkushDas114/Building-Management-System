<?php
declare(strict_types=1);
namespace App\Core;

/**
 * This application replaces the older "Tenant & Property Management System" (TPMS), which used some of the same table names.
 * If its tables are in the database they are DELETED WITH THEIR DATA, so this application starts empty.
 * It cannot happen twice: Setup calls this only while the database has no tables of this application.
 */
final class OldTpms
{
    private const TABLES = [
        'schema_meta' => 'id hash applied_at',
        'settings' => 'name value',
        'counters' => 'name value',
        'properties' => 'id name type address city state postal_code electricity_rate notes created_at updated_at',
        'floors' => 'id property_id name level created_at updated_at',
        'units' => 'id floor_id unit_no type area_sqft base_rent maintenance_amount status created_at updated_at',
        'tenants' => 'id type name company gstin pan billing_address charge_gst email phone id_type id_number permanent_address emergency_name emergency_phone status notes created_at updated_at',
        'tenant_contacts' => 'id tenant_id role name phone email gets_bills created_at updated_at',
        'users' => 'id role tenant_id name email password_hash must_change_password is_active last_login_at created_at updated_at',
        'auth_tokens' => 'id user_id token_hash expires_at created_at',
        'login_attempts' => 'id identifier ip created_at',
        'agreements' => 'id agreement_no tenant_id unit_id start_date end_date rent_amount maintenance_amount deposit_amount status terms document_path document_name document_mime created_at updated_at',
        'agreement_documents' => 'id agreement_id kind path name mime size uploaded_by created_at updated_at',
        'agreement_charges' => 'id agreement_id description amount created_at updated_at',
        'deposit_entries' => 'id agreement_id kind amount entry_date method notes recorded_by created_at updated_at',
        'meters' => 'id unit_id meter_no initial_reading status created_at updated_at',
        'bills' => 'id bill_no agreement_id period dedupe_key issue_date due_date is_void gst_type seller_gstin buyer_name buyer_gstin buyer_address notes created_at updated_at',
        'bill_items' => 'id bill_id type description amount gst_rate gst_amount sac',
        'meter_readings' => 'id meter_id agreement_id bill_id reading_date previous_reading current_reading rate amount recorded_by created_at updated_at',
        'payments' => 'id receipt_no bill_id amount method reference paid_on status notes recorded_by created_at updated_at',
        'messages' => 'id tenant_id bill_id payment_id kind channel recipient sent_by created_at',
        'requests' => 'id request_no tenant_id unit_id type category priority status title description assigned_to created_at updated_at',
        'request_comments' => 'id request_id user_id body is_internal created_at',
        'audit_log' => 'id user_id user_name action created_at',
    ];

    /** @param array<string, array<string, true>> $have existing columns by table. @return int number of deleted tables */
    public static function remove(array $have): int
    {
        foreach (['schema_meta', 'agreements', 'agreement_charges', 'bills', 'bill_items'] as $table) {
            if (!isset($have[$table])) return 0;
        }
        if (!isset($have['users']['must_change_password'])) return 0;
        $drop = [];
        foreach (self::TABLES as $table => $columns) {
            if (!isset($have[$table])) continue;
            $unknown = array_diff(array_keys($have[$table]), explode(' ', $columns));
            if ($unknown) {
                // Perhaps shared with yet another application: better ask than break that one.
                throw new HttpError(503, "The old TPMS table $table has unknown columns (" . implode(', ', $unknown) . '). Nothing was changed. Create an empty database for this application.');
            }
            $drop[] = "`$table`";
        }
        Db::pdo()->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            Db::pdo()->exec('DROP TABLE ' . implode(', ', $drop));
        } finally {
            Db::pdo()->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
        error_log('BMS: deleted ' . count($drop) . ' tables of the old TPMS');
        return count($drop);
    }
}
