<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Journalise le contenu envoyé aux IA en développement, jamais les clés d'autorisation. */
final class AiRequestJournal
{
    public function __construct(
        private readonly string $directory,
        private readonly bool $enabled
    ) {
    }

    /**
     * @param string $provider Nom du fournisseur, jamais sa clé.
     * @param string $model    Modèle utilisé.
     * @param string $payload  Texte nettoyé effectivement envoyé.
     */
    public function record(string $provider, string $model, string $payload): void
    {
        if (!$this->enabled) {
            return;
        }

        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            return;
        }

        $entry = json_encode([
            'at' => date('c'),
            'provider' => $provider,
            'model' => $model,
            'characters' => mb_strlen($payload, 'UTF-8'),
            'payload' => $payload,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        if ($entry !== false) {
            file_put_contents(
                $this->directory . DIRECTORY_SEPARATOR . 'ai-outgoing.log',
                $entry . PHP_EOL,
                FILE_APPEND | LOCK_EX
            );
        }
    }
}
