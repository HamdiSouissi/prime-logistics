<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\Comptes\Siren;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeErreur;

/**
 * API métier — forfait (état, « Bien démarrer ») et données de l'entreprise (V1.7).
 * L'entreprise est toujours celle de la session : aucune route ne reçoit d'identifiant d'entreprise.
 */

// ------------------------------------------------------------------ forfait ---

$router->register('forfait.etat', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $role = (string) $session['utilisateur']['role'];
    $service = new ForfaitService($pdo);
    $ligne = $service->ligne($entrepriseId);
    $etat = ForfaitService::pourRole($service->etat($entrepriseId, $ligne), $role);

    $requete = $pdo->prepare('SELECT nom, depot_label, depot_lat, email_facturation FROM entreprises WHERE id = ?');
    $requete->execute([$entrepriseId]);
    $entreprise = $requete->fetch(\PDO::FETCH_ASSOC) ?: [];
    $etat['entreprise'] = (string) ($entreprise['nom'] ?? '');
    $etat['tauxTva'] = (float) (Config::get('facturation', [])['tva_taux'] ?? 20);
    // Données gardées jusqu'à 30 jours après la fin d'un essai.
    $etat['donneesJusquau'] = $etat['code'] === 'essai' && $etat['finLe'] !== null
        ? date('Y-m-d H:i:s', strtotime($etat['finLe'] . ' +30 days'))
        : null;

    if ($role === 'admin') {
        $prix = [];
        foreach (CatalogueForfaits::PAYANTS as $forfait) {
            $prix[$forfait] = [
                'mensuel' => CatalogueForfaits::prix($forfait, 'mensuel'),
                'annuel' => CatalogueForfaits::prix($forfait, 'annuel'),
            ];
        }
        $etat['prix'] = $prix;
        $etat['emailFacturation'] = $entreprise['email_facturation'] ?? $session['utilisateur']['email'];

        $compte = static function (string $sql) use ($pdo, $entrepriseId): bool {
            $statement = $pdo->prepare($sql);
            $statement->execute([$entrepriseId]);

            return $statement->fetchColumn() !== false;
        };
        $taches = [
            'depot' => ($entreprise['depot_lat'] ?? null) !== null,
            'comptes' => $compte("SELECT 1 FROM utilisateurs WHERE entreprise_id = ? AND actif = 1 AND role <> 'admin' LIMIT 1"),
            'points' => $compte('SELECT 1 FROM lieux WHERE entreprise_id = ? AND archive = 0 LIMIT 1'),
            'tournee' => $compte('SELECT 1 FROM tournees_types WHERE entreprise_id = ? LIMIT 1')
                || $compte('SELECT 1 FROM tournees WHERE entreprise_id = ? LIMIT 1'),
        ];
        $ferme = $pdo->prepare('SELECT demarrage_ferme_le FROM utilisateurs WHERE id = ?');
        $ferme->execute([(string) $session['utilisateur']['id']]);
        $fermeLe = $ferme->fetchColumn();
        $etat['demarrage'] = $taches + [
            'depotAdresse' => $entreprise['depot_label'] ?? null,
            'afficher' => $etat['code'] !== 'interne' && ($fermeLe === null || $fermeLe === false) && in_array(false, $taches, true),
        ];
    }

    Response::success($etat);
});

$router->register('forfait.demarrage.fermer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $pdoDeSession($session)->prepare('UPDATE utilisateurs SET demarrage_ferme_le = NOW() WHERE id = ? AND entreprise_id = ?')
        ->execute([(string) $session['utilisateur']['id'], (string) $session['entreprise_id']]);
    Response::success(['ferme' => true]);
});

// ---------------------------------------------------------------- paiement ---

/** Toute action de paiement : entreprise de la session, message Stripe affichable. */
$paiement = static function (callable $travail) use ($sessionOuRefusee, $pdoDeSession, $request): void {
    $session = $sessionOuRefusee();
    try {
        $service = AbonnementStripe::depuisConfig($pdoDeSession($session));
        Response::success($travail($service, (string) $session['entreprise_id'], $request->json()));
    } catch (StripeErreur $erreur) {
        Response::error('PAIEMENT', $erreur->getMessage(), 409);
    }
};
$actions = [
    'forfait.payer' => static fn (AbonnementStripe $s, string $id, array $d): array => ['url' => $s->payer($id, $d)],
    'forfait.changement.apercu' => static fn (AbonnementStripe $s, string $id, array $d): array => $s->apercu($id, $d),
    'forfait.changer' => static function (AbonnementStripe $s, string $id, array $d): array {
        $url = $s->changer($id, $d);

        return $url === null ? ['fait' => true] : ['fait' => false, 'url' => $url];
    },
    'forfait.changement.annuler' => static function (AbonnementStripe $s, string $id): array {
        $s->annulerChangement($id);

        return ['fait' => true];
    },
    'forfait.resilier' => static function (AbonnementStripe $s, string $id): array {
        $s->resilier($id);

        return ['fait' => true];
    },
    'forfait.reprendre' => static function (AbonnementStripe $s, string $id): array {
        $s->resilier($id, false);

        return ['fait' => true];
    },
    'forfait.portail' => static fn (AbonnementStripe $s, string $id): array => ['url' => $s->portail($id)],
    'forfait.regler' => static fn (AbonnementStripe $s, string $id): array => ['url' => $s->factureARegler($id)],
];
foreach ($actions as $action => $travail) {
    $router->register($action, static fn (Request $request) => $paiement($travail));
}

// --------------------------------------------------------------- entreprise ---

$lireEntreprise = static function (\PDO $pdo, string $entrepriseId): array {
    $requete = $pdo->prepare(
        'SELECT nom, siren, adresse_siege, tva_intra, telephone, email_facturation, type_livraison, depot_label
         FROM entreprises WHERE id = ?'
    );
    $requete->execute([$entrepriseId]);

    return $requete->fetch(\PDO::FETCH_ASSOC) ?: [];
};

$router->register('entreprise.lire', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lireEntreprise): void {
    $session = $sessionOuRefusee();
    Response::success($lireEntreprise($pdoDeSession($session), (string) $session['entreprise_id']));
});

$router->register('entreprise.modifier', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lireEntreprise): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $avant = $lireEntreprise($pdo, $entrepriseId);
    $texte = static fn (string $cle, int $max): string => mb_substr(trim(is_string($payload[$cle] ?? null) ? $payload[$cle] : ''), 0, $max);

    $nom = $texte('nom', 120);
    $adresse = $texte('adresse_siege', 200);
    if ($nom === '' || $adresse === '') {
        Response::error('VALIDATION', 'Le nom et l’adresse du siège sont obligatoires.', 422);
    }
    $tva = strtoupper(str_replace([' ', '.'], '', $texte('tva_intra', 30)));
    if ($tva !== '' && !preg_match('/^[A-Z]{2}[0-9A-Z+*]{2,13}$/', $tva)) {
        Response::error('VALIDATION', 'Le numéro de TVA intracommunautaire n’est pas valide.', 422);
    }
    $telephone = $texte('telephone', 40);
    if ($telephone !== '' && !preg_match('/^[0-9+ ().-]{6,40}$/', $telephone)) {
        Response::error('VALIDATION', 'Le numéro de téléphone n’est pas valide.', 422);
    }
    $email = $texte('email_facturation', 190);
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        Response::error('VALIDATION', 'L’e-mail des factures n’est pas valide.', 422);
    }
    $type = in_array($payload['type_livraison'] ?? null, ['magasins', 'boutiques', 'les_deux'], true)
        ? (string) $payload['type_livraison'] : ($avant['type_livraison'] ?? null);

    // Le SIREN ne se saisit qu'une fois, quand il est encore vide.
    $siren = $avant['siren'] ?? null;
    $saisi = Siren::normaliser($texte('siren', 20));
    if (($siren === null || $siren === '') && $saisi !== '') {
        if (!Siren::valide($saisi)) {
            Response::error('VALIDATION', 'Le numéro SIREN n’est pas valide.', 422);
        }
        $pris = $pdo->prepare(
            'SELECT 1 FROM entreprises WHERE siren = ? AND id <> ? UNION SELECT 1 FROM essais_siren WHERE siren = ? LIMIT 1'
        );
        $pris->execute([$saisi, $entrepriseId, $saisi]);
        if ($pris->fetchColumn() !== false) {
            Response::error('SIREN_PRIS', 'Ce numéro SIREN est déjà utilisé. Contactez-nous.', 409);
        }
        $siren = $saisi;
    }

    $apres = [
        'nom' => $nom,
        'siren' => $siren,
        'adresse_siege' => $adresse,
        'tva_intra' => $tva !== '' ? $tva : null,
        'telephone' => $telephone !== '' ? $telephone : null,
        'email_facturation' => $email !== '' ? $email : null,
        'type_livraison' => $type,
    ];
    $pdo->prepare(
        'UPDATE entreprises SET nom = ?, siren = ?, adresse_siege = ?, tva_intra = ?, telephone = ?,
         email_facturation = ?, type_livraison = ? WHERE id = ?'
    )->execute([...array_values($apres), $entrepriseId]);

    $libelles = [
        'nom' => 'Nom', 'siren' => 'Numéro SIREN', 'adresse_siege' => 'Adresse du siège',
        'tva_intra' => 'TVA intracommunautaire', 'telephone' => 'Téléphone',
        'email_facturation' => 'E-mail des factures', 'type_livraison' => 'Livraisons',
    ];
    $types = ['magasins' => 'Magasins', 'boutiques' => 'Boutiques', 'les_deux' => 'Magasins et boutiques'];
    $lignes = [];
    foreach ($apres as $champ => $valeur) {
        if ((string) ($avant[$champ] ?? '') !== (string) ($valeur ?? '')) {
            $affiche = $champ === 'type_livraison' ? ($types[(string) $valeur] ?? '') : (string) ($valeur ?? '');
            $lignes[] = [$libelles[$champ], $affiche !== '' ? $affiche : 'Retiré'];
        }
    }
    if ($lignes !== []) {
        try {
            AbonnementStripe::depuisConfig($pdo)->majClient($entrepriseId);
        } catch (StripeErreur $erreur) {
            error_log('Client Stripe non mis à jour : ' . $erreur->getMessage());
        }
    }
    $envoye = true;
    if ($lignes !== []) {
        $courriels = new Courriels($pdo);
        $destinataires = array_column($courriels->admins($entrepriseId), 'email');
        $ancien = (string) ($avant['email_facturation'] ?? '');
        if ($ancien !== '' && $ancien !== (string) ($apres['email_facturation'] ?? '')) {
            $destinataires[] = $ancien;
        }
        foreach (array_unique($destinataires) as $destinataire) {
            $envoye = $courriels->envoyer(
                (string) $destinataire,
                'Les données de votre entreprise ont changé',
                'Les données de votre entreprise ont changé',
                'Voici les informations modifiées.',
                $lignes,
                'Ouvrir Prime Logistics',
                Courriels::urlApplication(),
                'Ce changement est une erreur ? Répondez à cet e-mail.'
            ) && $envoye;
        }
    }

    Response::success(['entreprise' => $lireEntreprise($pdo, $entrepriseId), 'emailEnvoye' => $envoye]);
});
