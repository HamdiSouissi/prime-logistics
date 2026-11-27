<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Config;
use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\HttpClient;

/** Construit le service IA à partir de la configuration, sans exposer les clés. */
final class AiServiceFactory
{
    public static function create(string $logDirectory): AiService
    {
        $enabled = (bool) Config::get('ai.enabled', false);
        $shared = [
            'temperature' => Config::get('ai.temperature', 0.1),
            'max_tokens' => Config::get('ai.max_tokens', 800),
            'reasoning_effort' => Config::get('ai.reasoning_effort', 'low'),
        ];
        $timeout = (int) Config::get('ai.timeout', 15);
        $journal = new AiRequestJournal(
            $logDirectory,
            Config::get('app.env') === 'dev'
        );

        $clients = [
            'groq' => new GroqClient(
                new HttpClient(),
                $journal,
                array_merge($shared, (array) Config::get('ai.groq', [])),
                $timeout
            ),
            'gemini' => new GeminiClient(
                new HttpClient(),
                $journal,
                array_merge($shared, (array) Config::get('ai.gemini', [])),
                $timeout
            ),
        ];

        $providers = [];
        foreach ((array) Config::get('ai.providers', ['groq', 'gemini']) as $name) {
            if (is_string($name) && isset($clients[$name])) {
                $providers[] = $clients[$name];
            }
        }

        return new AiService(
            $providers,
            new TextSanitizer(),
            new LocalAddressSplitter(),
            new AddressGuard(),
            $enabled
        );
    }
}
