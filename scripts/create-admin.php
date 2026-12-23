<?php
declare(strict_types=1);

/**
 * Crée l'entreprise (si absente) puis un compte administrateur.
 * Usage : php scripts/create-admin.php
 * (ligne de commande uniquement ; refusé par le web).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    fwrite(STDERR, "config/config.php absent.\n");
    exit(1);
}
$config = require $configPath;
if (!Database::available($config)) {
    fwrite(STDERR, "Bloc `db` absent : créez-le d'abord dans config/config.php.\n");
    exit(1);
}

function prompt(string $label): string
{
    fwrite(STDOUT, $label . ' : ');
    $line = fgets(STDIN);
    if ($line === false) {
        fwrite(STDERR, PHP_EOL . "Entrée fermée : saisie incomplète.\n");
        exit(1);
    }

    return rtrim($line, "\r\n");
}

/**
 * Saisie masquée. Windows (terminal interactif) : PowerShell `Read-Host
 * -AsSecureString`, la valeur n'apparaît pas à l'écran. Unix : `stty -echo`.
 * Entrée redirigée (test ou CI) : lecture directe, rien n'est affiché de toute
 * façon. La saisie n'est jamais journalisée.
 */
function promptHidden(string $label): string
{
    fwrite(STDOUT, $label . ' : ');
    $tty = function_exists('stream_isatty') ? @stream_isatty(STDIN) : false;
    if ($tty && PHP_OS_FAMILY === 'Windows' && function_exists('shell_exec')) {
        $script = '& { $s = Read-Host -AsSecureString; $b = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) } }';
        $value = (string) shell_exec('powershell -NoProfile -Command ' . escapeshellarg($script));
        echo PHP_EOL;

        return rtrim($value, "\r\n");
    }
    if ($tty && function_exists('shell_exec')) {
        shell_exec('stty -echo 2>/dev/null');
    }
    $line = fgets(STDIN);
    if ($tty && function_exists('shell_exec')) {
        shell_exec('stty echo 2>/dev/null');
    }
    echo PHP_EOL;
    if ($line === false) {
        fwrite(STDERR, "Entrée fermée : saisie incomplète.\n");
        exit(1);
    }

    return rtrim($line, "\r\n");
}

function uuid(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);

    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

try {
    $pdo = Database::get($config);
} catch (Throwable $e) {
    fwrite(STDERR, 'Connexion MySQL impossible : ' . $e->getMessage() . "\n");
    exit(1);
}

fwrite(STDOUT, "Création d'un administrateur Prime Logistics V1.2\n");
fwrite(STDOUT, "----------------------------------------------\n");

$entreprise = trim(prompt("Nom de l'entreprise (Entrée = Prime Transport)")) ?: 'Prime Transport';
$nom = trim(prompt('Nom du compte administrateur'));
$email = trim(prompt('E-mail'));
do {
    do {
        $motDePasse = promptHidden('Mot de passe');
        if (mb_strlen($motDePasse) < 10) {
            fwrite(STDOUT, "Au moins 10 caractères.\n");
        }
    } while (mb_strlen($motDePasse) < 10);
    $confirmation = promptHidden('Confirmation');
    if ($confirmation !== $motDePasse) {
        fwrite(STDOUT, "Les deux saisies sont différentes, recommencez.\n");
    }
} while ($confirmation !== $motDePasse);

if ($nom === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Nom ou e-mail invalide.\n");
    exit(1);
}

$pdo->beginTransaction();
try {
    $id = $pdo->prepare('SELECT id FROM entreprises WHERE nom = ? LIMIT 1');
    $id->execute([$entreprise]);
    $entrepriseId = $id->fetchColumn();
    if ($entrepriseId === false) {
        $entrepriseId = uuid();
        $insert = $pdo->prepare(
            'INSERT INTO entreprises (id, nom) VALUES (?, ?)'
        );
        $insert->execute([$entrepriseId, $entreprise]);
        // V1.7 : une entreprise créée en ligne de commande est « interne », sans limite ni fin.
        $pdo->prepare("INSERT IGNORE INTO abonnements (entreprise_id, forfait, mode, fin_le) VALUES (?, 'interne', 'aucun', NULL)")
            ->execute([$entrepriseId]);
        echo "Entreprise créée : " . $entreprise . "\n";
    } else {
        echo "Entreprise existante : " . $entreprise . "\n";
    }

    $existing = $pdo->prepare(
        'SELECT id FROM utilisateurs WHERE entreprise_id = ? AND email = ? LIMIT 1'
    );
    $existing->execute([$entrepriseId, $email]);
    if ($existing->fetchColumn() !== false) {
        $pdo->rollBack();
        fwrite(STDERR, "Ce compte existe déjà dans l'entreprise.\n");
        exit(1);
    }

    $insert = $pdo->prepare(
        'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif)
         VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    $insert->execute([uuid(), $entrepriseId, $nom, $email, password_hash($motDePasse, PASSWORD_DEFAULT), 'admin']);
    $pdo->commit();
    echo "Administrateur créé : " . $nom . " <" . $email . ">\n";
} catch (Throwable $e) {
    $pdo->rollBack();
    fwrite(STDERR, 'Échec : ' . $e->getMessage() . "\n");
    exit(1);
}
