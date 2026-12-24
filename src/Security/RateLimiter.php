<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

/** Compte les requêtes par clé (utilisateur ou IP) et par action dans une fenêtre glissante d'une minute. */
final class RateLimiter
{
    private const WINDOW_SECONDS = 60;
    private int $lastRetryAfter = 0;

    public function __construct(
        private readonly string $directory,
        private readonly int $windowSeconds = self::WINDOW_SECONDS,
    ) {
    }

    /** Délai conseillé en secondes avant de réessayer après un refus (429). */
    public function lastRetryAfter(): int
    {
        return $this->lastRetryAfter;
    }

    /** Consomme un jeton et indique si la requête est autorisée. */
    public function allows(string $action, string $key, int $limit): bool
    {
        $this->lastRetryAfter = 0;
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

        $file = $this->directory . DIRECTORY_SEPARATOR . $action . '-' . hash('sha256', $key) . '.json';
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
            $window = max(1, $this->windowSeconds);
            $recent = array_values(array_filter(
                $timestamps,
                static fn (mixed $timestamp): bool => is_int($timestamp)
                    && $timestamp > $now - $window
            ));

            if (count($recent) >= $limit) {
                $this->lastRetryAfter = max(1, ($recent[0] + $window) - $now);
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
