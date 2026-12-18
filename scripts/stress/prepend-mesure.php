<?php
// Chargé par auto_prepend_file (php.ini du stress test uniquement) : journalise, sans toucher au code de l'application,
// l'action, le statut HTTP, la durée et le pic de mémoire PHP de chaque requête dans runtime/logs/memoire.log.
$GLOBALS['__stress_t0'] = microtime(true);
register_shutdown_function(static function (): void {
    $action = (string) ($_GET['action'] ?? basename((string) ($_SERVER['SCRIPT_NAME'] ?? '')));
    $ligne = json_encode([
        'a' => $action,
        's' => http_response_code() ?: 200,
        'ms' => round((microtime(true) - $GLOBALS['__stress_t0']) * 1000, 1),
        'peak' => memory_get_peak_usage(false),
        'peak_reel' => memory_get_peak_usage(true),
        't' => round(microtime(true), 3),
    ]);
    @file_put_contents(__DIR__ . '/runtime/logs/memoire.log', $ligne . "\n", FILE_APPEND | LOCK_EX);
});
