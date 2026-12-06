<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/** Fournisseur vision : transmet l'image en mémoire à Gemini, sans journal ni cache. */
final class GeminiVisionClient
{
    private const SYSTEM_PROMPT = <<<'PROMPT'
Tu lis une étiquette de livraison. Extrais UNIQUEMENT l'adresse du destinataire (repères : « Destinataire », « Livrer à », « Ship to », bloc principal), jamais celle de l'expéditeur. Corrige les erreurs évidentes de lecture et les abréviations, mais n'invente aucune partie manquante. Ne renvoie aucun nom de personne ni numéro de téléphone. Tu peux proposer dans « pointName » le nom du commerce ou de l'entreprise destinataire visible sur l'étiquette, jamais un nom de personne. Réponds uniquement en JSON : {"found":true,"rawText":"...","address":"...","pointName":"...","corrected":true,"confidence":0.0,"alternatives":[]} ou {"found":false,"reason":"unreadable|no_address"}.
PROMPT;

    /** @param array<string, mixed> $config */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly array $config,
        private readonly int $timeout = 15
    ) {
    }

    /**
     * @return array<string, mixed>|null Réponse JSON validée Structure ou null si indisponible.
     */
    public function readAddressFromImage(string $bytes, string $mime): ?array
    {
        $key = trim((string) ($this->config['api_key'] ?? ''));
        if ($key === '' || $bytes === '') {
            return null;
        }

        $model = (string) ($this->config['model'] ?? 'gemini-3.5-flash-lite');
        $endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/'
            . rawurlencode($model) . ':generateContent';
        $payload = [
            'systemInstruction' => ['parts' => [['text' => self::SYSTEM_PROMPT]]],
            'contents' => [['role' => 'user', 'parts' => [[
                'inline_data' => ['mime_type' => $mime, 'data' => base64_encode($bytes)],
            ]]]],
            'generationConfig' => [
                'responseMimeType' => 'application/json',
                'temperature' => 0.0,
                'maxOutputTokens' => 400,
            ],
        ];
        $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($body === false) {
            return null;
        }

        try {
            // La clé voyage dans un en-tête : aucune URL avec secret, aucun journal de photo.
            $response = $this->http->post(
                $endpoint,
                $body,
                ['x-goog-api-key: ' . $key, 'Content-Type: application/json'],
                $this->timeout
            );
        } catch (RuntimeException) {
            return null;
        }

        if ($response['status'] < 200 || $response['status'] >= 300) {
            return null;
        }

        $decoded = json_decode($response['body'], true);
        $parts = $decoded['candidates'][0]['content']['parts'] ?? [];
        if (!is_array($parts)) {
            return null;
        }

        $text = '';
        foreach ($parts as $part) {
            if (is_array($part) && isset($part['text']) && is_string($part['text']) && empty($part['thought'])) {
                $text .= $part['text'];
            }
        }
        if ($text === '') {
            return null;
        }

        $result = json_decode($text, true);

        return is_array($result) ? $result : null;
    }
}
