<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\HttpClient;
use RuntimeException;

/** Appelle Groq en mode JSON, avec une sortie volontairement courte. */
final class GroqClient implements AiProvider
{
    private const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

    /** @param array<string, mixed> $config */
    public function __construct(
        private readonly HttpClient $http,
        private readonly AiRequestJournal $journal,
        private readonly array $config,
        private readonly int $timeout = 15
    ) {
    }

    public function name(): string
    {
        return 'groq';
    }

    public function complete(string $systemPrompt, string $userPrompt): ?array
    {
        $key = trim((string) ($this->config['api_key'] ?? ''));
        if ($key === '') {
            return null;
        }

        $model = (string) ($this->config['model'] ?? 'openai/gpt-oss-120b');
        $temperature = max(0.0, min(0.2, (float) ($this->config['temperature'] ?? 0.1)));
        $maxTokens = max(64, min(2000, (int) ($this->config['max_tokens'] ?? 800)));

        $payload = [
            'model' => $model,
            'messages' => [
                ['role' => 'system', 'content' => $systemPrompt],
                ['role' => 'user', 'content' => $userPrompt],
            ],
            'response_format' => ['type' => 'json_object'],
            'temperature' => $temperature,
            'max_tokens' => $maxTokens,
            'reasoning_effort' => (string) ($this->config['reasoning_effort'] ?? 'low'),
        ];

        $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($body === false) {
            return null;
        }

        // Seul le texte nettoyé est tracé : l'en-tête d'autorisation n'est jamais journalisé.
        $this->journal->record($this->name(), $model, $userPrompt);

        try {
            $response = $this->http->post(
                self::ENDPOINT,
                $body,
                ['Authorization: Bearer ' . $key, 'Content-Type: application/json'],
                $this->timeout
            );
        } catch (RuntimeException) {
            return null;
        }

        if ($response['status'] < 200 || $response['status'] >= 300) {
            return null;
        }

        $decoded = json_decode($response['body'], true);
        $content = $decoded['choices'][0]['message']['content'] ?? null;
        if (!is_string($content)) {
            return null;
        }

        $result = json_decode($content, true);

        return is_array($result) ? $result : null;
    }
}
