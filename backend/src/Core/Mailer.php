<?php
declare(strict_types=1);
namespace App\Core;

/** Minimal SMTP client. Locally it talks to Mailpit; TLS/auth would be added for a real provider. */
final class Mailer
{
    public static function send(string $to, string $subject, string $body): void
    {
        $socket = @fsockopen((string) getenv('SMTP_HOST'), (int) getenv('SMTP_PORT'), $errno, $errstr, 5);
        if (!$socket) throw new \RuntimeException("SMTP connection failed: $errstr");
        stream_set_timeout($socket, 5);
        $from = (string) getenv('MAIL_FROM');
        $to = str_replace(["\r", "\n", '<', '>'], '', $to);

        $expect = function (int $code) use ($socket): void {
            do { $line = (string) fgets($socket, 600); } while (strlen($line) > 3 && $line[3] === '-');
            if ((int) substr($line, 0, 3) !== $code) throw new \RuntimeException('SMTP error: ' . trim($line));
        };
        $cmd = function (string $line, int $code) use ($socket, $expect): void {
            fwrite($socket, $line . "\r\n");
            $expect($code);
        };

        try {
            $expect(220);
            $cmd('EHLO localhost', 250);
            $cmd("MAIL FROM:<$from>", 250);
            $cmd("RCPT TO:<$to>", 250);
            $cmd('DATA', 354);
            $headers = [
                "From: Building Management <$from>", "To: <$to>",
                'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
                'Date: ' . date(DATE_RFC2822), 'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
            ];
            fwrite($socket, implode("\r\n", $headers) . "\r\n\r\n" . chunk_split(base64_encode($body)));
            $cmd('.', 250);
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }
}
