<?php
declare(strict_types=1);

/**
 * V1.7.1 — Helpers communs pour les suites serveur des 8 types de livraison (lots 3 et 4).
 * S'appuie sur Banc (`tests/support/forfaits-env.php`), base `prime_logistics_test`.
 */
require_once __DIR__ . '/forfaits-env.php';

/** PNG 1×1 valide minimal (signature ou photo PNG). */
function pngMinimal(): string
{
    return (string) base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
}

/** Upload d'un média PNG valide (signature) via `medias.upload` en multipart/form-data. */
function uploaderMedia(Banc $banc, array $session, string $mediaId, string $contenu, string $mime = 'image/png', string $nom = 'media.png'): array
{
    $tmp = tempnam(sys_get_temp_dir(), 'pl-media-');
    file_put_contents($tmp, $contenu);
    try {
        $ch = curl_init('http://127.0.0.1:' . $banc->port . '/api/?action=medias.upload');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_PROXY => '',
            CURLOPT_HTTPHEADER => [
                'X-Requested-With: PrimeLogistics',
                'Origin: http://127.0.0.1:' . $banc->port,
                'Cookie: pl_session=' . $session['cookie'],
                'X-CSRF-Token: ' . $session['csrf'],
            ],
            CURLOPT_POSTFIELDS => [
                'id' => $mediaId,
                'fichier' => new \CURLFile($tmp, $mime, $nom),
            ],
        ]);
        $brut = (string) curl_exec($ch);
        $statut = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        $json = json_decode($brut, true);

        return [
            'status' => $statut,
            'code' => (string) ($json['error']['code'] ?? ''),
            'data' => (array) ($json['data'] ?? []),
            'raw' => $brut,
        ];
    } finally {
        @unlink($tmp);
    }
}

/** GET binaire (PDF, média) avec session. */
function httpGetBinaire(Banc $banc, string $chemin, ?array $session = null): array
{
    $entetes = ['Origin: http://127.0.0.1:' . $banc->port];
    if ($session !== null) {
        $entetes[] = 'Cookie: pl_session=' . $session['cookie'];
    }
    $ch = curl_init('http://127.0.0.1:' . $banc->port . $chemin);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => $entetes,
    ]);
    $brut = (string) curl_exec($ch);
    $statut = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $ctype = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    curl_close($ch);

    return ['status' => $statut, 'content_type' => $ctype, 'body' => $brut];
}

/**
 * Crée une entreprise complète avec admin, 2 chauffeurs, préparateur, et une entreprise B d'isolation.
 * @return array{a: array, b: array, sa_admin: array, sa_c1: array, sa_c2: array, sa_prep: array, sb_admin: array}
 */
function creerContexteActivite(Banc $banc, string $prefixe, string $activite, string $forfait = 'frais'): array
{
    $a = $banc->entreprise($prefixe . ' A', $forfait, ['mode' => 'manuel', 'chauffeurs_max' => 5], [
        'admin' => 'admin', 'c1' => 'chauffeur', 'c2' => 'chauffeur', 'prep' => 'preparateur',
    ]);
    $b = $banc->entreprise($prefixe . ' B', $forfait, ['mode' => 'manuel', 'chauffeurs_max' => 5], [
        'admin' => 'admin', 'c1' => 'chauffeur',
    ]);
    $saAdmin = $banc->connexion($a['comptes']['admin']['email']);
    $saC1 = $banc->connexion($a['comptes']['c1']['email']);
    $saC2 = $banc->connexion($a['comptes']['c2']['email']);
    $saPrep = $banc->connexion($a['comptes']['prep']['email']);
    $sbAdmin = $banc->connexion($b['comptes']['admin']['email']);

    // Configure dépôt + société minimale pour la lettre de voiture
    $banc->api('settings.company.save', [
        'depot_label' => '10 Rue du Dépôt, 69007 Lyon',
        'depot_lat' => 45.748,
        'depot_lng' => 4.846,
    ], $saAdmin);

    if ($activite !== '') {
        $r = $banc->api('activite.choisir', ['activite' => $activite], $saAdmin);
        if ($r['status'] !== 200) {
            throw new \RuntimeException("activite.choisir({$activite}) a échoué : {$r['status']} {$r['raw']}");
        }
    }

    return [
        'a' => $a,
        'b' => $b,
        'sa_admin' => $saAdmin,
        'sa_c1' => $saC1,
        'sa_c2' => $saC2,
        'sa_prep' => $saPrep,
        'sb_admin' => $sbAdmin,
    ];
}

/** Crée un lieu + tournée + arrêt pour la date du jour. */
function creerTourneeEtArret(Banc $banc, string $entId, string $chauffeurId, string $nomLieu, string $type = 'magasin', ?string $date = null, string $statutTour = 'en_cours', string $statutArret = 'prevu', string $nomTour = 'Tournée Test'): array
{
    $date ??= date('Y-m-d');
    $lieuId = uuid();
    $tourId = uuid();
    $arretId = uuid();
    $ttId = uuid();
    $affId = uuid();
    $banc->sql('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$lieuId, $entId, $nomLieu, '12 Rue de Test, 69007 Lyon', 45.752, 4.852, $type]);
    $banc->sql('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)', [$ttId, $entId, $nomTour]);
    $banc->sql('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 1)', [$ttId, $lieuId]);
    $banc->sql("INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '07:00:00', 'prevue')",
        [$affId, $entId, $date, $ttId, $chauffeurId]);
    $banc->sql('INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, ?, ?, \'07:00:00\', ?)',
        [$tourId, $entId, $chauffeurId, $affId, $ttId, $nomTour, $date, $statutTour]);
    $banc->sql('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, statut) VALUES (?, ?, ?, ?, 1, ?)',
        [$arretId, $entId, $tourId, $lieuId, $statutArret]);

    return compact('lieuId', 'tourId', 'arretId', 'ttId', 'affId', 'date');
}

/** Ouvre une session « Voir en tant que » côté admin A vers le chauffeur c1. */
function ouvrirApercu(Banc $banc, array $saAdmin, string $chauffeurId): array
{
    $r = $banc->api('auth.apercu.start', ['utilisateur_id' => $chauffeurId], $saAdmin);
    if ($r['status'] !== 200) {
        return ['ok' => false, 'status' => $r['status'], 'code' => $r['code'], 'raw' => $r['raw']];
    }

    return ['ok' => true, 'session' => ['cookie' => $saAdmin['cookie'], 'csrf' => $saAdmin['csrf']], 'data' => $r['data']];
}
