<?php
declare(strict_types=1);

/**
 * Serveurs PHP de test (php -S), fiables sous Windows comme sous Linux.
 *
 * - Commande passée en tableau à proc_open : pas de cmd.exe intermédiaire,
 *   donc le PID obtenu est bien celui de php.exe et l'arrêt le tue vraiment
 *   (avant : seul cmd.exe était tué, php.exe restait accroché au port).
 * - Sorties envoyées dans un fichier journal, jamais dans un pipe non lu
 *   (un pipe plein bloque php -S et fait expirer la suite).
 * - Configuration de test transmise par la variable PRIME_LOGISTICS_CONFIG :
 *   config/config.php n'est plus jamais écrasé.
 * - Port déjà occupé : échec immédiat avec un message clair.
 */

/** Le port accepte-t-il déjà des connexions ? */
function testServerPortBusy(int $port): bool
{
    $socket = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
    if (is_resource($socket)) {
        fclose($socket);

        return true;
    }

    return false;
}

/**
 * Démarre `php -S 127.0.0.1:$port` ; $args = arguments après l'adresse
 * (ex. ['-t', 'public'] ou ['router.php']).
 *
 * @param list<string> $args
 * @param array<string, string> $env variables ajoutées à l'environnement
 * @return array{process: resource, port: int, log: string}
 */
function testServerStart(int $port, array $args, array $env = [], ?string $cwd = null): array
{
    if (testServerPortBusy($port)) {
        throw new RuntimeException(sprintf(
            'Port %d déjà occupé — un serveur php d\'un test précédent tourne encore. '
            . 'Windows : netstat -ano | findstr :%d puis taskkill /F /PID <pid>.',
            $port,
            $port
        ));
    }
    $log = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-test-' . $port . '.log';
    $command = [PHP_BINARY, '-S', '127.0.0.1:' . $port, ...$args];
    $descriptors = [
        0 => PHP_OS_FAMILY === 'Windows' ? ['file', 'NUL', 'r'] : ['file', '/dev/null', 'r'],
        1 => ['file', $log, 'w'],
        2 => ['file', $log, 'a'],
    ];
    $process = proc_open($command, $descriptors, $pipes, $cwd, [...getenv(), ...$env]);
    if (!is_resource($process)) {
        throw new RuntimeException('Démarrage impossible du serveur de test sur le port ' . $port);
    }
    $server = ['process' => $process, 'port' => $port, 'log' => $log];
    register_shutdown_function(static function () use ($server): void {
        testServerStop($server);
    });

    return $server;
}

/** Attend que le port réponde ; false après $timeoutMs. */
function testServerWait(array $server, int $timeoutMs = 8000): bool
{
    $deadline = microtime(true) + $timeoutMs / 1000;
    while (microtime(true) < $deadline) {
        if (testServerPortBusy($server['port'])) {
            return true;
        }
        $status = proc_get_status($server['process']);
        if (!$status['running']) {
            return false; // le serveur s'est arrêté (voir le journal)
        }
        usleep(100_000);
    }

    return false;
}

/** Arrête le serveur et ses éventuels enfants (idempotent). */
function testServerStop(array $server): void
{
    $process = $server['process'];
    if (!is_resource($process)) {
        return;
    }
    $status = proc_get_status($process);
    if ($status['running']) {
        if (PHP_OS_FAMILY === 'Windows') {
            exec('taskkill /F /T /PID ' . (int) $status['pid'] . ' 2>NUL');
        } else {
            proc_terminate($process, 9);
        }
    }
    proc_close($process);
}

/** Chemin d'une configuration de test temporaire pour `$name`. */
function testConfigPath(string $name): string
{
    return sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-' . $name . '-config.php';
}

/** Écrit une configuration de test dans un fichier temporaire ; renvoie son chemin. */
function testConfigFile(string $name, string $php): string
{
    $path = testConfigPath($name);
    file_put_contents($path, $php);

    return $path;
}
