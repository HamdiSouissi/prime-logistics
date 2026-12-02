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

function promptHidden(string $label): string
{
    fwrite(STDOUT, $label . ' : ');
    $line = fgets(STDIN);
    if ($line === false) {
        fwrite(STDERR, PHP_EOL . "Entrée fermée : saisie incomplète.\n");
        exit(1);
    }
    // Aucun masque d'écho natif fiable sous Windows : la saisie n'est ni affichée
    // par le script ni journalisée ; un terminal réel peut masquer visuellement.
    echo PHP_EOL;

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
    $motDePasse = promptHidden('Mot de passe');
    if (mb_strlen($motDePasse) < 10) {
        fwrite(STDOUT, "Au moins 10 caractères.\n");
    }
} while (mb_strlen($motDePasse) < 10);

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
