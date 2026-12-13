<?php

namespace App\Modules\VendorIntegrations\Clients;

use RuntimeException;

/**
 * Lightweight dependency-free MikroTik RouterOS Binary API client (ports 8728 / 8729).
 * Supports RouterOS 6.43+ plaintext auth as well as legacy challenge-response auth.
 */
class RouterOsSocketClient
{
    /** @var resource|null */
    private $socket = null;

    public function __destruct()
    {
        $this->disconnect();
    }

    public function connect(string $host, int $port = 8728, string $username = 'admin', string $password = '', bool $ssl = false, int $timeout = 5): void
    {
        $transport = $ssl ? "tls://{$host}:{$port}" : "tcp://{$host}:{$port}";
        $context = stream_context_create([
            'ssl' => [
                'verify_peer' => false,
                'verify_peer_name' => false,
            ],
        ]);

        $sock = @stream_socket_client($transport, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $context);
        if (! $sock) {
            throw new RuntimeException("RouterOS API connection failed ({$host}:{$port}): {$errstr}");
        }

        stream_set_timeout($sock, $timeout);
        $this->socket = $sock;

        $response = $this->command('/login', [
            'name' => $username,
            'password' => $password,
        ]);

        // Legacy pre-6.43 challenge fallback if router returned =ret=...
        if (isset($response[0]['ret'])) {
            $challenge = hex2bin((string) $response[0]['ret']);
            $hash = '00' . md5("\x00" . $password . $challenge);
            $response = $this->command('/login', [
                'name' => $username,
                'response' => $hash,
            ]);
        }

        if (isset($response['!trap'])) {
            throw new RuntimeException('RouterOS API authentication failed: ' . ($response['!trap'][0]['message'] ?? 'unauthorized'));
        }
    }

    public function disconnect(): void
    {
        if (is_resource($this->socket)) {
            fclose($this->socket);
        }
        $this->socket = null;
    }

    /**
     * @param  array<string, scalar>  $attrs
     * @return array<int|string, mixed>
     */
    public function command(string $path, array $attrs = []): array
    {
        if (! is_resource($this->socket)) {
            throw new RuntimeException('RouterOS socket not connected.');
        }

        $this->writeWord($path);
        foreach ($attrs as $key => $val) {
            $prefix = str_starts_with((string) $key, '?') ? '' : '=';
            $this->writeWord("{$prefix}{$key}={$val}");
        }
        $this->writeWord('');

        return $this->readResponse();
    }

    private function writeWord(string $word): void
    {
        $len = strlen($word);
        $encoded = match (true) {
            $len < 0x80 => chr($len),
            $len < 0x4000 => pack('n', $len | 0x8000),
            $len < 0x200000 => substr(pack('N', $len | 0xC00000), 1),
            $len < 0x10000000 => pack('N', $len | 0xE0000000),
            default => "\xF0" . pack('N', $len),
        };
        fwrite($this->socket, $encoded . $word);
    }

    private function readWord(): string
    {
        $byte = fread($this->socket, 1);
        if ($byte === false || $byte === '') {
            return '';
        }

        $first = ord($byte);
        if (($first & 0x80) === 0) {
            $len = $first;
        } elseif (($first & 0xC0) === 0x80) {
            $len = (($first & ~0x80) << 8) + ord((string) fread($this->socket, 1));
        } elseif (($first & 0xE0) === 0xC0) {
            $rest = unpack('n', (string) fread($this->socket, 2));
            $len = (($first & ~0xC0) << 16) + $rest[1];
        } elseif (($first & 0xF0) === 0xE0) {
            $rest = unpack('N', "\x00" . (string) fread($this->socket, 3));
            $len = (($first & ~0xE0) << 24) + $rest[1];
        } else {
            $rest = unpack('N', (string) fread($this->socket, 4));
            $len = $rest[1];
        }

        if ($len === 0) {
            return '';
        }

        $data = '';
        while (strlen($data) < $len) {
            $chunk = fread($this->socket, $len - strlen($data));
            if ($chunk === false || $chunk === '') {
                break;
            }
            $data .= $chunk;
        }

        return $data;
    }

    private function readResponse(): array
    {
        $rows = [];
        $traps = [];
        $current = [];
        $inTrap = false;

        while (true) {
            $word = $this->readWord();
            if ($word === '') {
                if ($current !== []) {
                    if ($inTrap) {
                        $traps[] = $current;
                    } else {
                        $rows[] = $current;
                    }
                    $current = [];
                    $inTrap = false;
                }
                if (isset($done)) {
                    break;
                }
                continue;
            }

            if ($word === '!done') {
                $done = true;
                continue;
            }
            if ($word === '!re') {
                $inTrap = false;
                continue;
            }
            if ($word === '!trap' || $word === '!fatal') {
                $inTrap = true;
                continue;
            }

            if (str_starts_with($word, '=')) {
                $parts = explode('=', substr($word, 1), 2);
                $current[$parts[0]] = $parts[1] ?? '';
            }
        }

        if ($traps !== []) {
            $rows['!trap'] = $traps;
        }

        return $rows;
    }
}
