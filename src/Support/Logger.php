<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Écrit les erreurs techniques dans storage/logs, jamais dans la réponse HTTP. */
final class Logger
{
    private const REDACTED_PATTERN = '/(key|token|secret|password|authorization)/i';

    public function __construct(private readonly string $logDirectory)
    {
    }

    /** Ajoute une entrée datée au journal du jour. */
    public function log(string $level, string $message, array $context = []): void
    {
        if (!is_dir($this->logDirectory)
            && !mkdir($this->logDirectory, 0775, true)
            && !is_dir($this->logDirectory)
        ) {
            return;
        }

        $entry = sprintf(
            '[%s] %s : %s',
            date('Y-m-d H:i:s'),
            strtoupper($level),
            $this->sanitize($message)
        );

        if ($context !== []) {
            $entry .= ' ' . json_encode(
                $this->sanitize($context),
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
            );
        }

        $file = $this->logDirectory . DIRECTORY_SEPARATOR . 'app-' . date('Y-m-d') . '.log';
        file_put_contents($file, $entry . PHP_EOL, FILE_APPEND | LOCK_EX);
    }

    /** Nettoie les espaces et masque les clés éventuelles. */
    private function sanitize(mixed $value): mixed
    {
        if (is_array($value)) {
            foreach ($value as $key => $item) {
                $value[$key] = preg_match(self::REDACTED_PATTERN, (string) $key) === 1
                    ? '[REDACTED]'
                    : $this->sanitize($item);
            }
            return $value;
        }

        return is_string($value) ? preg_replace('/\s+/', ' ', trim($value)) : $value;
    }
}
