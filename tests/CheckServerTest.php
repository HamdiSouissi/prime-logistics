<?php
declare(strict_types=1);

/**
 * V1.7 — Contrôle du serveur (B6) : tant que l'inscription est fermée et qu'aucune clé réelle
 * n'est posée, les réglages à venir sont « À REMPLIR » et ne bloquent pas le déploiement.
 *
 * Base `prime_logistics_test` ; aucun appel sortant (proxy mort).
 * Exécution : php tests/CheckServerTest.php
 */
require __DIR__ . '/support/forfaits-env.php';

$vide = ['mail' => ['hote' => ''], 'stripe' => ['cle_secrete' => '', 'secret_webhook' => '', 'taux_tva_id' => ''],
    'facturation' => ['raison_sociale' => '', 'adresse' => '', 'siret' => '', 'tva_intra' => '', 'capital' => '', 'rcs_ville' => '', 'penalites_taux' => ''],
    'legal' => ['cgv' => '', 'confidentialite' => '', 'mentions' => ''], 'inscription' => ['ouverte' => false]];
$banc = new Banc('check-v17', 8066, $vide);

$controler = static function (array $plus = []) use ($banc, $vide): array {
    $banc->configurer(array_replace_recursive($vide, $plus));
    $env = getenv() + [];
    $env['PRIME_LOGISTICS_CONFIG'] = $banc->config;
    foreach (['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY'] as $cle) {
        $env[$cle] = 'http://127.0.0.1:9';
    }
    $env['NO_PROXY'] = '';
    $p = proc_open([PHP_BINARY, RACINE . '/scripts/check-server.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $tuyaux, (string) realpath(RACINE), $env);
    $sortie = (string) stream_get_contents($tuyaux[1]);
    proc_close($p);
    $lignes = preg_split('/\R/', $sortie) ?: [];

    return ['sortie' => $sortie, 'reglages' => array_values(array_filter($lignes,
        static fn (string $l): bool => preg_match('/(E-mails|Stripe :|Facturation :|Page légale)/u', $l) === 1)),
        'migration' => implode('', array_filter($lignes, static fn (string $l): bool => str_contains($l, 'Migration 025')))];
};
$tous = static fn (array $lignes, string $debut): bool => $lignes !== [] && array_filter($lignes, static fn (string $l): bool => !str_starts_with($l, $debut)) === [];

section('Inscription fermée, aucune clé réelle : « À REMPLIR »', static function () use ($controler, $tous): void {
    $r = $controler();
    verifier('tous les réglages manquants sont « À REMPLIR »', $tous($r['reglages'], 'À REMPLIR'), $r['sortie']);
    verifier('migration 025 OK', str_starts_with($r['migration'], 'OK'), $r['migration']);
    $r = $controler(['stripe' => ['cle_secrete' => 'sk_test_abc', 'secret_webhook' => 'whsec_x', 'taux_tva_id' => 'txr_x']]);
    verifier('avec une clé de test : toujours aucun échec de réglage', array_filter($r['reglages'], static fn (string $l): bool => str_starts_with($l, 'ÉCHEC')) === [], $r['sortie']);
});

section('Inscription ouverte ou clé réelle : de nouveau des échecs', static function () use ($controler): void {
    foreach (['inscription ouverte' => ['inscription' => ['ouverte' => true]], 'clé live' => ['stripe' => ['cle_secrete' => 'sk_live_abc']]] as $cas => $plus) {
        $r = $controler($plus);
        verifier("$cas : les manques sont des échecs", array_filter($r['reglages'], static fn (string $l): bool => str_starts_with($l, 'À REMPLIR')) === []
            && count(array_filter($r['reglages'], static fn (string $l): bool => str_starts_with($l, 'ÉCHEC'))) >= 8, $r['sortie']);
    }
});

section('Migration 025 absente : toujours un échec', static function () use ($banc, $controler): void {
    $banc->sql('DROP TABLE abonnements');
    $r = $controler();
    verifier('ÉCHEC Migration 025', str_starts_with($r['migration'], 'ÉCHEC'), $r['migration']);
});

bilan();
