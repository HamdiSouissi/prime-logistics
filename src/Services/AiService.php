<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Orchestre l'IA facultative : jamais d'invention, toujours un repli local. */
final class AiService
{
    private const PARSE_SYSTEM = <<<'TXT'
Tu normalises des adresses postales françaises ou italiennes.
Réponds uniquement avec un objet JSON : {"addresses":["adresse 1","adresse 2"]}.
Corrige l'orthographe et les abréviations (crs → cours, av → avenue, pl → place, lyon7 → Lyon 7).
Ne jamais inventer une adresse, un numéro, un code postal ni une ville absents du texte.
Ne conserve que les adresses réellement présentes, une par ligne, sans commentaire.
TXT;

    private const SUMMARY_SYSTEM = <<<'TXT'
Tu rédiges une phrase courte en français décrivant une tournée de livraison.
Réponds uniquement avec un objet JSON : {"summary":"..."}.
Utilise seulement les libellés d'adresses et les totaux fournis.
Ne jamais inventer de lieu, de nombre ou de détail. Maximum 160 caractères.
TXT;

    /**
     * @param list<AiProvider> $providers Fournisseurs essayés dans l'ordre configuré.
     */
    public function __construct(
        private readonly array $providers,
        private readonly TextSanitizer $sanitizer,
        private readonly LocalAddressSplitter $splitter,
        private readonly AddressGuard $guard,
        private readonly bool $enabled = true
    ) {
    }

    /**
     * @return array{addresses: list<string>, source: string, provider: string}
     */
    public function parse(string $text): array
    {
        $clean = $this->sanitizer->clean($text);
        $local = $this->splitter->split($clean);

        if ($clean === '' || $local === [] || !$this->enabled) {
            return ['addresses' => $local, 'source' => 'local', 'provider' => 'local'];
        }

        $prompt = "Texte nettoyé :\n" . $clean
            . "\n\nRéponds uniquement avec {\"addresses\":[\"adresse 1\", ...]}.";

        foreach ($this->providers as $provider) {
            $decoded = $provider->complete(self::PARSE_SYSTEM, $prompt);
            if (!is_array($decoded) || !isset($decoded['addresses']) || !is_array($decoded['addresses'])) {
                continue;
            }

            $addresses = $this->cleanList($decoded['addresses'], count($local));
            if ($addresses === []) {
                // Liste vide alors que le texte ne l'est pas : on essaie le fournisseur suivant.
                continue;
            }

            $accepted = [];
            $usedLocal = false;
            foreach ($local as $index => $fallback) {
                $candidate = $addresses[$index] ?? null;
                if ($candidate !== null && $this->guard->isValid($candidate, $clean)) {
                    $accepted[] = $candidate;
                } else {
                    // Chaque invention est remplacée par sa ligne locale correspondante.
                    $accepted[] = $fallback;
                    $usedLocal = true;
                }
            }

            return [
                'addresses' => $accepted,
                'source' => $usedLocal ? 'local' : 'ai',
                'provider' => $usedLocal ? 'local' : $provider->name(),
            ];
        }

        return ['addresses' => $local, 'source' => 'local', 'provider' => 'local'];
    }

    /**
     * Le résumé ne reçoit que les libellés et les totaux, jamais d'autre donnée.
     *
     * @param list<string> $labels
     * @return array{summary: string, source: string, provider: string}|null
     */
    public function summary(array $labels, float $distance, float $duration): ?array
    {
        if (!$this->enabled) {
            return null;
        }

        $cleanLabels = [];
        foreach ($labels as $label) {
            if (!is_string($label)) {
                continue;
            }
            $clean = trim($this->sanitizer->stripPersonalData($label));
            if ($clean !== '') {
                $cleanLabels[] = mb_substr($clean, 0, 200);
            }
        }
        if ($cleanLabels === []) {
            return null;
        }

        $minutes = (int) round(max(0.0, $duration) / 60);
        $durationLabel = $minutes < 60
            ? $minutes . ' min'
            : intdiv($minutes, 60) . ' h ' . ($minutes % 60);
        $prompt = "Libellés d'adresses :\n- " . implode("\n- ", array_slice($cleanLabels, 0, 25))
            . "\nDistance totale : " . number_format(max(0.0, $distance) / 1000, 1, ',', ' ') . ' km'
            . "\nDurée totale : " . $durationLabel
            . "\n\nRéponds uniquement avec {\"summary\":\"...\"}.";

        foreach ($this->providers as $provider) {
            $decoded = $provider->complete(self::SUMMARY_SYSTEM, $prompt);
            $text = $decoded['summary'] ?? null;
            if (!is_string($text)) {
                continue;
            }

            $text = trim($this->sanitizer->stripPersonalData($text));
            if ($text === '' || mb_strlen($text) > 200) {
                continue;
            }

            return ['summary' => $text, 'source' => 'ai', 'provider' => $provider->name()];
        }

        return null;
    }

    /** @param array<mixed> $values @return list<string> */
    private function cleanList(array $values, int $limit): array
    {
        $clean = [];
        foreach ($values as $value) {
            if (!is_string($value)) {
                continue;
            }
            $value = trim($value);
            if ($value !== '' && mb_strlen($value) <= 200) {
                $clean[] = $value;
            }
            if (count($clean) >= $limit) {
                break;
            }
        }

        return $clean;
    }
}
