<?php
declare(strict_types=1);

/**
 * V1.7 — En-tête Reply-To des e-mails (legal.contact) : les messages disent « Répondez à cet e-mail ».
 * Aucune base, aucun SMTP : les messages sont écrits dans un dossier temporaire.
 *
 * Exécution : php tests/MailerTest.php
 */
require __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Config;
use PrimeLogistics\Support\Mailer;

$dossier = sys_get_temp_dir() . '/pl-mailer-' . bin2hex(random_bytes(4));

/** En-têtes du message écrit par ce Mailer (jusqu'à la première ligne vide). */
$entetes = static function (Mailer $mailer, string $racine): string {
    $avant = glob($racine . '/storage/logs/mails/*.eml') ?: [];
    if (!$mailer->envoyer('client@example.test', 'Sujet', 'Texte', '<p>Texte</p>')) {
        return '';
    }
    $nouveaux = array_values(array_diff(glob($racine . '/storage/logs/mails/*.eml') ?: [], $avant));
    $brut = (string) file_get_contents($nouveaux[0]);
    unlink($nouveaux[0]);

    return explode("\r\n\r\n", $brut, 2)[0];
};
$avec = static fn (string $contact): string => $entetes(new Mailer(['expediteur' => 'ne-pas-repondre@example.test'], false, $dossier, $contact), $dossier);

section('Reply-To', static function () use ($avec): void {
    $h = $avec('contact@example.test');
    verifier('en-tête Reply-To présent', preg_match('/^Reply-To: <contact@example\.test>\r?$/m', $h) === 1, $h);
    verifier('expéditeur inchangé', str_contains($h, '<ne-pas-repondre@example.test>'));
    foreach ([
        'saut de ligne' => "contact@example.test\r\nBcc: pirate@example.test",
        'saut de ligne seul' => "contact@example.test\nBcc: pirate@example.test",
        'deux adresses' => 'contact@example.test, pirate@example.test',
        'chevrons' => 'contact@example.test> <pirate@example.test',
        'adresse invalide' => 'pas une adresse',
        'vide' => '',
    ] as $cas => $valeur) {
        $h = $avec($valeur);
        verifier("$cas : ni Reply-To ni en-tête ajouté", $h !== '' && !str_contains($h, 'Reply-To') && !str_contains($h, 'Bcc') && !str_contains($h, 'pirate'), $h);
    }
});

section('Reply-To lu dans legal.contact', static function () use ($entetes): void {
    $charger = static function (array $legal): void {
        $config = ['app' => ['env' => 'dev'], 'mail' => ['hote' => '', 'expediteur' => 'test@example.test'], 'legal' => $legal];
        Config::load(testConfigFile('mailer-v17', "<?php\nreturn " . var_export($config, true) . ";\n"));
    };
    $charger(['contact' => 'aide@example.test']);
    $h = $entetes(Mailer::depuisConfig(), realpath(RACINE));
    verifier('adresse de la configuration', str_contains($h, "Reply-To: <aide@example.test>"), $h);
    $charger([]);
    $h = $entetes(Mailer::depuisConfig(), realpath(RACINE));
    verifier('sans réglage : contact Prime', str_contains($h, "Reply-To: <contact@primevisionsolutions.fr>"), $h);
});

array_map('unlink', glob($dossier . '/storage/logs/mails/*.eml') ?: []);
@rmdir($dossier . '/storage/logs/mails');
@rmdir($dossier . '/storage/logs');
@rmdir($dossier . '/storage');
@rmdir($dossier);

bilan();
