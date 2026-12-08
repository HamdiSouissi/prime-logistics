<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use ErrorException;
use PrimeLogistics\Http\Response;
use Throwable;

/** Convertit les erreurs PHP en exceptions et journalise sans rien divulguer au client. */
final class ErrorHandler
{
    public function __construct(private readonly Logger $logger)
    {
    }

    /** Installe les gestionnaires globaux. */
    public function register(): void
    {
        error_reporting(E_ALL);
        // Les détails vont uniquement dans storage/logs/, y compris en développement.
        ini_set('display_errors', '0');
        ini_set('log_errors', '0');

        set_error_handler(function (int $severity, string $message, string $file, int $line): bool {
            if ((error_reporting() & $severity) === 0) {
                return false;
            }
            // Une fonction dépréciée par une version récente de PHP (ex. curl_close en 8.5)
            // ne doit jamais casser une requête : on l'ignore (sans remplir les journaux à chaque appel).
            if (in_array($severity, [E_DEPRECATED, E_USER_DEPRECATED], true)) {
                return true;
            }
            throw new ErrorException($message, 0, $severity, $file, $line);
        });

        set_exception_handler(function (Throwable $error): void {
            $this->logger->log('error', $error->getMessage(), [
                'action' => (string) ($_GET['action'] ?? ''),
                'type' => get_class($error),
                'file' => $error->getFile(),
                'line' => $error->getLine(),
            ]);

            if (PHP_SAPI === 'cli') {
                fwrite(STDERR, 'Erreur : ' . $error->getMessage() . PHP_EOL);
                exit(1); // un script (ou une suite de tests) qui plante doit échouer

            }

            if (!headers_sent()) {
                Response::error('SERVER_ERROR', 'Erreur serveur, la tournée n’a pas été enregistrée. Réessayez.', 500);
            }
        });

        register_shutdown_function(function (): void {
            $lastError = error_get_last();
            if ($lastError === null) {
                return;
            }

            $fatalTypes = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR];
            if (in_array($lastError['type'], $fatalTypes, true)) {
                $this->logger->log('critical', $lastError['message'], [
                    'file' => $lastError['file'],
                    'line' => $lastError['line'],
                ]);
            }
        });
    }
}
