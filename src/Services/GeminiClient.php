<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/** Deuxième fournisseur facultatif, utilisé si Groq échoue ou est désactivé. */
final class GeminiClient implements AiProvider
{
    /** @param array<string, mixed> $config */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly AiRequestJournal $journal,
        private readonly array $config,
        private readonly int $timeout = 15
    ) {
    }

    public function name(): string
    {
        return 'gemini';
    }

    /** Lecture d'étiquette : la photo reste en mémoire et n'est jamais journalisée. */
    public function readAddressFromImage(string $bytes, string $mime): ?array
    {
        return (new GeminiVisionClient($this->http, $this->config, $this->timeout))
            ->readAddressFromImage($bytes, $mime);
    }

    public function complete(string $systemPrompt, string $userPrompt): ?array
    {
        $key = trim((string) ($this->config['api_key'] ?? ''));
        if ($key === '') {
            return null;
        }

        $model = (string) ($this->config['model'] ?? 'gemini-3.5-flash-lite');
        $temperature = max(0.0, min(0.2, (float) ($this->config['temperature'] ?? 0.1)));
        $maxTokens = max(64, min(2000, (int) ($this->config['max_tokens'] ?? 800)));
        $endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/'
            . rawurlencode($model) . ':generateContent';

        $payload = [
            'systemInstruction' => ['parts' => [['text' => $systemPrompt]]],
            'contents' => [['role' => 'user', 'parts' => [['text' => $userPrompt]]]],
            'generationConfig' => [
                'responseMimeType' => 'application/json',
                'temperature' => $temperature,
                'maxOutputTokens' => $maxTokens,
            ],
        ];

        $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($body === false) {
            return null;
        }

        $this->journal->record($this->name(), $model, $userPrompt);

        try {
            // La clé voyage dans un en-tête : aucune URL contenant un secret n'est journalisée.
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
