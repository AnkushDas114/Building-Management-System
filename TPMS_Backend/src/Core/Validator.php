<?php
declare(strict_types=1);
namespace App\Core;

/**
 * Rules: "required|string:150", "email", "int", "number:0", "date", "bool", "in:a,b", "phone" (10 digits).
 * Only listed keys are returned. With $partial, absent keys are skipped (updates).
 */
final class Validator
{
    public static function check(array $input, array $rules, bool $partial = false): array
    {
        $out = [];
        $errors = [];
        foreach ($rules as $field => $ruleString) {
            $parts = explode('|', $ruleString);
            $required = in_array('required', $parts, true);
            if ($partial && !array_key_exists($field, $input)) continue;
            $value = $input[$field] ?? null;
            if (is_string($value)) $value = trim($value);
            if ($value === null || $value === '') {
                if ($required) $errors[$field] = 'This field is required.';
                elseif (array_key_exists($field, $input)) $out[$field] = null;
                continue;
            }
            foreach ($parts as $part) {
                [$rule, $arg] = array_pad(explode(':', $part, 2), 2, null);
                $error = match ($rule) {
                    'string' => !is_scalar($value) || mb_strlen((string) $value) > (int) ($arg ?? 255) ? 'Too long (max ' . ($arg ?? 255) . ').' : null,
                    'phone' => !is_scalar($value) || !preg_match('/^\d{10}$/D', (string) $value) ? 'Enter a 10-digit phone number.' : null,
                    'email' => !filter_var($value, FILTER_VALIDATE_EMAIL) ? 'Enter a valid email address.' : null,
                    'int' => filter_var($value, FILTER_VALIDATE_INT) === false || ($arg !== null && $value < (int) $arg) ? 'Enter a whole number' . ($arg !== null ? " of at least $arg." : '.') : null,
                    'number' => !is_numeric($value) || ($arg !== null && $value < (float) $arg) || abs((float) $value) > 999999999 ? 'Enter a valid number' . ($arg !== null ? " of at least $arg." : '.') : null,
                    'date' => !self::isDate($value) ? 'Enter a valid date.' : null,
                    'in' => !is_scalar($value) || !in_array((string) $value, explode(',', (string) $arg), true) ? 'Choose a valid option.' : null,
                    default => null,
                };
                if ($error) { $errors[$field] = $error; continue 2; }
            }
            if (in_array('bool', $parts, true)) $value = filter_var($value, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
            if (!is_scalar($value)) { $errors[$field] = 'Invalid value.'; continue; }
            $out[$field] = $value;
        }
        if ($errors) throw HttpError::invalid('Please correct the highlighted fields.', $errors);
        return $out;
    }

    public static function isDate(mixed $v): bool
    {
        if (!is_string($v)) return false;
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);
        return $d !== false && $d->format('Y-m-d') === $v;
    }
}
