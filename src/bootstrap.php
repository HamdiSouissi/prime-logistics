<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Support\ErrorHandler;
use PrimeLogistics\Support\Logger;

require_once __DIR__ . '/Config.php';

$projectRoot = dirname(__DIR__);

// Autoload maison : PrimeLogistics\Http\Router => src/Http/Router.php
spl_autoload_register(static function (string $class) use ($projectRoot): void {
    $prefix = 'PrimeLogistics\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }

    $relative = substr($class, strlen($prefix));
    $file = $projectRoot . '/src/' . str_replace('\\', '/', $relative) . '.php';
    if (is_file($file)) {
        require_once $file;
    }
});

$configFile = $projectRoot . '/config/config.php';
// Tests d'intégration : configuration de test fournie par variable
// d'environnement (config/config.php n'est jamais écrasé). Absente en prod.
$configOverride = getenv('PRIME_LOGISTICS_CONFIG');
if (is_string($configOverride) && $configOverride !== '' && is_file($configOverride)) {
    $configFile = $configOverride;
} elseif (!is_file($configFile)) {
    $configFile = $projectRoot . '/config/config.example.php';
}
Config::load($configFile);

date_default_timezone_set((string) Config::get('app.timezone', 'Europe/Paris'));

$logger = new Logger($projectRoot . '/storage/logs');
(new ErrorHandler($logger))->register();

return Config::all();
