<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

/** Compte les requêtes par IP et par action dans une fenêtre glissante d'une minute. */
final class RateLimiter
{
    private const WINDOW_SECONDS = 60;

    public function __construct(private readonly string $directory)
    {
    }

    /** Consomme un jeton et indique si la requête est autorisée. */
    public function allows(string $action, string $ip, int $limit): bool
    {
        // V1.2 M2 : le point est admis (actions « auth.login »…) ; le nom sert
        // de préfixe de fichier, les autres caractères restent interdits.
        if ($limit <= 0 || preg_match('/^[a-z0-9._-]+$/', $action) !== 1) {
            return false;
        }

        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            return false;
        }

        $file = $this->directory . DIRECTORY_SEPARATOR . $action . '-' . hash('sha256', $ip) . '.json';
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            return false;
        }

        try {
            if (!flock($handle, LOCK_EX)) {
                return false;
            }

            $raw = stream_get_contents($handle);
            $timestamps = is_string($raw) ? json_decode($raw, true) : [];
            $timestamps = is_array($timestamps) ? $timestamps : [];

            $now = time();
            $recent = array_values(array_filter(
                $timestamps,
                static fn (mixed $timestamp): bool => is_int($timestamp)
                    && $timestamp > $now - self::WINDOW_SECONDS
            ));

            if (count($recent) >= $limit) {
                return false;
            }

            $recent[] = $now;
            rewind($handle);
            ftruncate($handle, 0);
            fwrite($handle, json_encode($recent));
            fflush($handle);

            return true;
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }
}
