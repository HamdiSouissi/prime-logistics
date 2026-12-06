<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use finfo;

/** Valide et nettoie la réponse vision avant renvoi au navigateur. */
final class AddressScanService
{
    public const MAX_IMAGE_BYTES = 2_000_000;
    private const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
    private const PERSONAL_DATA = '/[\p{L}0-9._%+\-]+@[\p{L}0-9.\-]+\.[\p{L}]{2,}|(?:\+33[\s.\-]?)?(?:0[1-9](?:[\s.\-]?\d{2}){4})\b|\b(?:appel(?:er)?|contact|t[eé]l|portable)\s+[A-ZÀ-Ÿ][\p{L}\'-]*/iu';

    public function __construct(
        private readonly GeminiClient $vision,
        private readonly TextSanitizer $sanitizer
    ) {
    }

    /** Vérifie le type réel du fichier, indépendamment du type déclaré par le navigateur. */
    public static function detectMime(string $bytes): ?string
    {
        if ($bytes === '' || strlen($bytes) > self::MAX_IMAGE_BYTES) {
            return null;
        }
        $detector = new finfo(FILEINFO_MIME_TYPE);
        $mime = $detector->buffer($bytes);
        if (!is_string($mime)) {
            return null;
        }
        // HEIC/HEIF est parfois annoncé comme image/heic sans signature reconnue par finfo.
        if (!in_array($mime, self::ALLOWED_MIME, true)) {
            return null;
        }

        return $mime;
    }

    /**
     * @return array<string, mixed> found=false ou found=true avec adresse vérifiée.
     */
    public function scan(string $bytes, string $mime): array
    {
        $detected = self::detectMime($bytes);
        if ($detected === null || !in_array($mime, self::ALLOWED_MIME, true)) {
            return ['found' => false, 'reason' => 'unreadable'];
        }

        $response = $this->vision->readAddressFromImage($bytes, $detected);
        if (!is_array($response) || !isset($response['found']) || !is_bool($response['found'])) {
            return ['found' => false, 'reason' => 'unavailable'];
        }

        if (!$response['found']) {
            $reason = $response['reason'] ?? 'no_address';
            $reason = $reason === 'unreadable' ? 'unreadable' : 'no_address';

            return ['found' => false, 'reason' => $reason];
        }

        $raw = $this->clean((string) ($response['rawText'] ?? ''));
        $address = $this->clean((string) ($response['address'] ?? ''));
        if ($address === '') {
            return ['found' => false, 'reason' => 'no_address'];
        }

        $confidence = $response['confidence'] ?? 0.0;
        $confidence = is_numeric($confidence) ? max(0.0, min(1.0, (float) $confidence)) : 0.0;
        $alternatives = [];
        foreach ((array) ($response['alternatives'] ?? []) as $alternative) {
            if (is_string($alternative)) {
                $cleaned = $this->clean($alternative);
                if ($cleaned !== '' && count($alternatives) < 3) {
                    $alternatives[] = $cleaned;
                }
            }
        }

        return [
            'found' => true,
            'rawText' => $raw,
            'address' => $address,
            // V1.1.2 D3 : nom du commerce ou de l'entreprise destinataire, jamais d'une personne.
            'pointName' => mb_substr($this->clean((string) ($response['pointName'] ?? '')), 0, 60),
            'corrected' => ($response['corrected'] ?? false) === true,
            'confidence' => $confidence,
            'alternatives' => $alternatives,
        ];
    }

    private function clean(string $text): string
    {
        $text = mb_substr($text, 0, 300, 'UTF-8');
        $cleaned = $this->sanitizer->stripPersonalData($text);
        $cleaned = (string) preg_replace(self::PERSONAL_DATA, ' ', $cleaned);
        $cleaned = (string) preg_replace('/\s+/u', ' ', $cleaned);

        return trim($cleaned, " \t\n\r\0\x0B,;:-");
    }
}
