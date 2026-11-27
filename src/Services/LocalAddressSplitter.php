<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Découpe une liste déjà nettoyée en adresses, sans aucun appel externe. */
final class LocalAddressSplitter
{
    /**
     * @return list<string>
     */
    public function split(string $text): array
    {
        $segments = preg_split('/\n+|;|\s\/\s|\s+-\s+/u', $text) ?: [];
        $lines = [];

        foreach ($segments as $segment) {
            $line = trim((string) preg_replace('/\s+/u', ' ', $segment));
            if ($line !== '') {
                $lines[] = $line;
            }
        }

        return array_values(array_unique($lines));
    }
}
