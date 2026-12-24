<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\WebPushService;

/**
 * API métier — aides partagées (session, PDO, formats).
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

/** Session valide, avec le rôle exigé (sinon 403) et l'entreprise de la session. */
$sessionOuRefusee = static function (array $roles = []) use ($buildAuth, $request, &$sessionCourante): array {
    $session = $sessionCourante;
    if ($session === null) {
        $auth = $buildAuth();
        if ($auth === null) {
            Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
        }
        $session = authentifie($auth, $request);
        $sessionCourante = $session;
    }
    if ($roles !== [] && !in_array((string) $session['utilisateur']['role'], $roles, true)) {
        Response::error('FORBIDDEN', 'Action réservée à votre responsable.', 403);
    }
    WebPushService::setActeurCourant((string) ($session['reel']['id'] ?? ''));

    return $session;
};

/** PDO de l'entreprise de la session (requêtes préparées uniquement). */
$pdoDeSession = static function (array $session): \PDO {
    $pdo = Database::get(Config::all());

    return $pdo;
};

/** Mot de passe temporaire de 12 caractères, sans caractères ambigus. */
$motDePasseTemporaire = static function (): string {
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $out = '';
    for ($i = 0; $i < 12; $i++) {
        $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }

    return $out;
};

/** Lieu au format téléphone (durée apprise incluse). */
/** R : contact d'un lieu (téléphone, e-mail, informations), facultatif, contrôlé côté serveur. */
$contactDe = static function (array $raw): array {
    $telephone = is_string($raw['telephone'] ?? null) ? trim((string) $raw['telephone']) : '';
    $email = is_string($raw['email'] ?? null) ? trim((string) $raw['email']) : '';
    $informations = is_string($raw['informations'] ?? null) ? trim((string) $raw['informations']) : '';
    if (mb_strlen($telephone) > 40) {
        throw new InvalidArgumentException('Le téléphone ne doit pas dépasser 40 caractères.');
    }
    if (mb_strlen($email) > 120 || ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) === false)) {
        throw new InvalidArgumentException('L’adresse e-mail est invalide.');
    }
    if (mb_strlen($informations) > 500) {
        throw new InvalidArgumentException('Les informations ne doivent pas dépasser 500 caractères.');
    }

    return [
        'telephone' => $telephone !== '' ? $telephone : null,
        'email' => $email !== '' ? $email : null,
        'informations' => $informations !== '' ? $informations : null,
    ];
};

$lieuPublic = static function (array $row): array {
    return [
        'id' => (string) $row['id'],
        'nom' => (string) $row['nom'],
        'numero' => isset($row['numero']) && $row['numero'] !== '' ? (string) $row['numero'] : null,
        'telephone' => $row['telephone'] ?? null,
        'email' => $row['email'] ?? null,
        'informations' => $row['informations'] ?? null,
        'adresse' => $row['adresse'],
        'lat' => (float) $row['lat'],
        'lng' => (float) $row['lng'],
        'type' => (string) $row['type'],
        'enseigne' => $row['enseigne'],
        'creneau_debut' => $row['creneau_debut'] !== null ? substr((string) $row['creneau_debut'], 0, 5) : null,
        'creneau_fin' => $row['creneau_fin'] !== null ? substr((string) $row['creneau_fin'], 0, 5) : null,
        'duree_apprise_min' => $row['duree_apprise_min'] !== null ? (int) $row['duree_apprise_min'] : null,
        'favori' => (bool) $row['favori'],
        'archive' => !empty($row['archive']),
    ] + (isset($row['demande_consigne']) ? ['demande_consigne' => (string) $row['demande_consigne']] : [])
      + (isset($row['demande_email']) ? ['demande_email' => (string) $row['demande_email']] : []);
};
