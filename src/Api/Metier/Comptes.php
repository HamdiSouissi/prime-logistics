<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Forfaits\Limites;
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
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Support\Mailer;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — comptes utilisateurs (administrateur).
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ------------------------------------------------------------------ comptes ---

/** E-mail actif dans une autre entreprise : refusé sans dire où. */
$emailAilleurs = static function (\PDO $pdo, string $entrepriseId, string $email): void {
    $statement = $pdo->prepare('SELECT 1 FROM utilisateurs WHERE email = ? AND actif = 1 AND entreprise_id <> ? LIMIT 1');
    $statement->execute([$email, $entrepriseId]);
    if ($statement->fetchColumn() !== false) {
        Response::error('EMAIL_INDISPONIBLE', 'Cet e-mail ne peut pas être utilisé. Contactez-nous.', 409);
    }
};

/** Envoie l'invitation (forfait et durée pour un administrateur). Faux si la messagerie n'est pas prête ou en échec. */
$inviterCompte = static function (\PDO $pdo, array $session, array $compte): bool {
    if (!Mailer::depuisConfig()->configure()) {
        return false;
    }
    $entreprise = $pdo->prepare('SELECT nom FROM entreprises WHERE id = ?');
    $entreprise->execute([(string) $session['entreprise_id']]);
    $ligne = $session['forfaitLigne'] ?? [];
    $code = (string) ($ligne['forfait'] ?? 'interne');
    try {
        return (new Courriels($pdo))->invitation(
            $compte,
            (string) $entreprise->fetchColumn(),
            $code === 'interne' ? null : CatalogueForfaits::nom($code),
            !empty($ligne['fin_le']) ? Courriels::date((string) $ligne['fin_le']) : null
        );
    } catch (\Throwable $erreur) {
        error_log('Invitation non envoyée : ' . $erreur::class);

        return false;
    }
};

/**
 * Le compte propriétaire (Prime Logistics) a des droits sur toutes les entreprises :
 * aucun autre compte, même administrateur, ne peut en prendre le contrôle.
 */
$refuserCompteProtege = static function (): never {
    Response::error('COMPTE_PROTEGE', 'Ce compte ne peut pas être modifié ici.', 403);
};

$router->register('users.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $users = new UtilisateursRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    Response::success(['users' => array_map(static fn (array $u): array => [
        'id' => (string) $u['id'],
        'nom' => (string) $u['nom'],
        'email' => (string) $u['email'],
        'telephone' => $u['telephone'] !== null ? (string) $u['telephone'] : null,
        'role' => (string) $u['role'],
        'actif' => (bool) $u['actif'],
        'doit_changer_mdp' => (bool) $u['doit_changer_mdp'],
        'derniere_connexion' => $u['derniere_connexion'],
        'cree_le' => $u['cree_le'] ?? null,
    ], $users->list())]);
});

$router->register('users.create', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $motDePasseTemporaire, $emailAilleurs, $inviterCompte): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $nom = is_string($payload['nom'] ?? null) ? trim((string) $payload['nom']) : '';
    $email = is_string($payload['email'] ?? null) ? trim((string) $payload['email']) : '';
    $role = in_array($payload['role'] ?? null, ['admin', 'dispatcher', 'chauffeur', 'preparateur'], true) ? (string) $payload['role'] : 'chauffeur';
    $telephone = is_string($payload['telephone'] ?? null) ? mb_substr(trim((string) $payload['telephone']), 0, 40) : null;
    if ($nom === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        Response::error('INVALID_USER', 'Renseignez un nom et un e-mail valides.', 400);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    if ($users->findByEmail($email) !== null) {
        Response::error('EMAIL_TAKEN', 'Cet e-mail est déjà utilisé dans l’entreprise.', 409);
    }
    $emailAilleurs($pdo, (string) $session['entreprise_id'], $email);
    if ($role === 'preparateur' && !CatalogueForfaits::aFonction((string) ($session['forfaitLigne']['forfait'] ?? 'interne'), 'preparation')) {
        $requis = CatalogueForfaits::forfaitRequis('preparation');
        Response::error('FORFAIT_FONCTION', 'Cette fonction demande le forfait ' . CatalogueForfaits::nom($requis) . '.', 403, [
            'fonction' => 'preparation',
            'forfait' => $requis,
        ]);
    }
    $temporaire = $motDePasseTemporaire();
    $entrepriseId = (string) $session['entreprise_id'];
    $id = Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use ($pdo, $entrepriseId, $users, $nom, $email, $telephone, $temporaire, $role): string {
        $id = $users->create([
            'nom' => $nom,
            'email' => $email,
            'telephone' => $telephone !== '' ? $telephone : null,
            'password_hash' => password_hash($temporaire, PASSWORD_DEFAULT),
            'role' => $role,
            'actif' => 1,
            'doit_changer_mdp' => 1,
        ]);
        Limites::verifierComptes($pdo, $entrepriseId, $ligne, $role);

        return $id;
    });
    // Avec l'e-mail prêt, le mot de passe reste inconnu de tous : la personne choisit le sien par le lien.
    if ($inviterCompte($pdo, $session, ['id' => $id, 'nom' => $nom, 'email' => $email, 'role' => $role])) {
        Response::success(['id' => $id, 'invitation' => true]);
    }
    Response::success(['id' => $id, 'invitation' => false, 'temporary_password' => $temporaire]); // affiché une seule fois
});

$router->register('users.invitation.renvoyer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $inviterCompte): void {
    $session = $sessionOuRefusee();
    $id = is_string($request->json()['id'] ?? null) ? (string) $request->json()['id'] : '';
    $pdo = $pdoDeSession($session);
    $compte = (new UtilisateursRepository($pdo, (string) $session['entreprise_id']))->find($id);
    if ($compte === null || (int) $compte['actif'] !== 1) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    Response::success(['invitation' => $inviterCompte($pdo, $session, [
        'id' => $id, 'nom' => (string) $compte['nom'], 'email' => (string) $compte['email'], 'role' => (string) $compte['role'],
    ])]);
});

$router->register('users.update', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $emailAilleurs, $refuserCompteProtege): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $fields = [];
    if (is_string($payload['nom'] ?? null) && trim((string) $payload['nom']) !== '') {
        $fields['nom'] = trim((string) $payload['nom']);
    }
    if (is_string($payload['email'] ?? null) && filter_var((string) $payload['email'], FILTER_VALIDATE_EMAIL)) {
        $fields['email'] = trim((string) $payload['email']);
    }
    if (array_key_exists('telephone', $payload)) {
        // Champ facultatif : quarante caractères max, vide = retiré.
        $telephone = is_string($payload['telephone'] ?? null) ? mb_substr(trim((string) $payload['telephone']), 0, 40) : null;
        $fields['telephone'] = $telephone !== '' ? $telephone : null;
    }
    if (in_array($payload['role'] ?? null, ['admin', 'dispatcher', 'chauffeur', 'preparateur'], true)) {
        $fields['role'] = (string) $payload['role'];
    }
    if ($id === '' || $fields === []) {
        Response::error('INVALID_USER', 'Rien à mettre à jour.', 400);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $cible = $users->find($id);
    if ($cible === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    // Propriétaire : lui seul change son nom et son téléphone, rien d'autre par cette route.
    if (!empty($cible['proprietaire']) && ($id !== (string) $session['utilisateur']['id']
        || (isset($fields['email']) && strcasecmp($fields['email'], (string) $cible['email']) !== 0)
        || (isset($fields['role']) && $fields['role'] !== (string) $cible['role']))
    ) {
        $refuserCompteProtege();
    }
    if (isset($fields['email']) && ($autre = $users->findByEmail($fields['email'])) !== null
        && (string) $autre['id'] !== $id
    ) {
        Response::error('EMAIL_TAKEN', 'Cet e-mail est déjà utilisé dans l’entreprise.', 409);
    }
    if (isset($fields['email']) && strcasecmp($fields['email'], (string) $cible['email']) !== 0) {
        $emailAilleurs($pdo, (string) $session['entreprise_id'], $fields['email']);
    }
    // Impossible de retirer le rôle du dernier administrateur actif.
    if (isset($fields['role']) && $fields['role'] !== 'admin'
        && (string) $cible['role'] === 'admin' && (int) $cible['actif'] === 1
        && $users->countAdminsActifs() <= 1
    ) {
        Response::error('LAST_ADMIN', 'Impossible de retirer le rôle du dernier administrateur actif.', 409);
    }
    // V1.7 : un changement de rôle entre chauffeur et bureau respecte les limites du forfait.
    $changeFamille = isset($fields['role']) && (int) $cible['actif'] === 1
        && ($fields['role'] === 'chauffeur') !== ((string) $cible['role'] === 'chauffeur');
    if (($fields['role'] ?? null) === 'preparateur' && (string) $cible['role'] !== 'preparateur'
        && !CatalogueForfaits::aFonction((string) ($session['forfaitLigne']['forfait'] ?? 'interne'), 'preparation')
    ) {
        $requis = CatalogueForfaits::forfaitRequis('preparation');
        Response::error('FORFAIT_FONCTION', 'Cette fonction demande le forfait ' . CatalogueForfaits::nom($requis) . '.', 403, [
            'fonction' => 'preparation',
            'forfait' => $requis,
        ]);
    }
    $entrepriseId = (string) $session['entreprise_id'];
    Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use ($pdo, $entrepriseId, $users, $id, $fields, $changeFamille): void {
        $users->update($id, $fields);
        if ($changeFamille) {
            Limites::verifierComptes($pdo, $entrepriseId, $ligne, (string) $fields['role']);
        }
    });
    if (isset($fields['role']) && $fields['role'] !== (string) $cible['role'] && (int) $cible['actif'] === 1) {
        (new Courriels($pdo))->envoyer(
            (string) ($fields['email'] ?? $cible['email']),
            'Votre rôle a changé',
            'Votre rôle a changé',
            'Vos accès dans Prime Logistics ont été mis à jour.',
            [['Avant', Courriels::role((string) $cible['role'])], ['Maintenant', Courriels::role($fields['role'])]],
            'Ouvrir Prime Logistics',
            null,
            'Ce changement est une erreur ? Répondez à cet e-mail.'
        );
    }
    Response::success(['updated' => true]);
});

$router->register('users.reset_password', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $motDePasseTemporaire, $refuserCompteProtege): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $cible = $users->find($id);
    if ($cible === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    if (!empty($cible['proprietaire'])) {
        $refuserCompteProtege();
    }
    $temporaire = $motDePasseTemporaire();
    $users->update($id, [
        'password_hash' => password_hash($temporaire, PASSWORD_DEFAULT),
        'doit_changer_mdp' => 1,
    ]);
    // Toutes les sessions du compte sont supprimées.
    (new SessionsRepository($pdo, (string) $session['entreprise_id']))->deleteAllForUser($id);
    Response::success(['temporary_password' => $temporaire]); // affiché une seule fois
});

$router->register('users.deactivate', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $refuserCompteProtege): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === (string) $session['utilisateur']['id']) {
        Response::error('SELF_DEACTIVATE', 'Impossible de désactiver votre propre compte.', 409);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $cible = $users->find($id);
    if ($cible === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    if (!empty($cible['proprietaire'])) {
        $refuserCompteProtege();
    }
    if ((string) $cible['role'] === 'admin' && (int) $cible['actif'] === 1 && $users->countAdminsActifs() <= 1) {
        Response::error('LAST_ADMIN', 'Impossible de désactiver le dernier administrateur actif.', 409);
    }
    $users->update($id, ['actif' => 0]);
    (new SessionsRepository($pdo, (string) $session['entreprise_id']))->deleteAllForUser($id);
    if ((int) $cible['actif'] === 1) {
        (new Courriels($pdo))->envoyer(
            (string) $cible['email'],
            'Votre compte est désactivé',
            'Votre compte est désactivé',
            'Vous ne pouvez plus ouvrir Prime Logistics avec ce compte.',
            [],
            'Nous écrire',
            'mailto:contact@primevisionsolutions.fr',
            'Une erreur ? Voyez avec votre administrateur.'
        );
    }
    Response::success(['deactivated' => true]);
});
