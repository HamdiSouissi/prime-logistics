<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Cache fichier simple : clé hachée, valeur JSON, expiration en secondes. */
final class FileCache
{
    public function __construct(private readonly string $directory)
    {
    }

    /** Retourne la valeur tant qu'elle n'a pas expiré, sinon null. */
    public function get(string $key): mixed
    {
        $file = $this->filePath($key);
        if (!is_file($file)) {
            return null;
        }

        $raw = file_get_contents($file);
        if ($raw === false) {
            return null;
        }

        $entry = json_decode($raw, true);
        if (!is_array($entry) || !isset($entry['expires_at'], $entry['value'])) {
            return null;
        }

        if ((int) $entry['expires_at'] <= time()) {
            unlink($file);
            return null;
        }

        return $entry['value'];
    }

    /** Écrit une valeur avec une durée de vie relative. */
    public function set(string $key, mixed $value, int $ttlSeconds): void
    {
        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            return;
        }

        $entry = json_encode([
            'expires_at' => time() + max(0, $ttlSeconds),
            'value'      => $value,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $file = $this->filePath($key);
        $temporary = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        file_put_contents($temporary, $entry, LOCK_EX);
        rename($temporary, $file);
    }

    private function filePath(string $key): string
    {
        return $this->directory . DIRECTORY_SEPARATOR . hash('sha256', $key) . '.json';
    }
}
