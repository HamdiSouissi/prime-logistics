<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\Administration\Administration;
use PrimeLogistics\Services\Forfaits\LimiteDepassee;
use PrimeLogistics\Services\Stripe\StripeErreur;

/**
 * API d'administration Prime Logistics. Seules routes qui reçoivent un identifiant d'entreprise.
 * Garde : droit « propriétaire » relu en base à chaque action, sur le compte réel, hors « Voir en tant que ».
 */

$proprietaire = static function (callable $travail) use ($sessionOuRefusee, $pdoDeSession, $request): void {
    $session = $sessionOuRefusee();
    $pdo = $pdoDeSession($session);
    if (!empty($session['apercu']) || !Administration::estProprietaire($pdo, (string) $session['reel']['id'])) {
        Response::error('FORBIDDEN', 'Action non autorisée.', 403);
    }
    $service = new Administration($pdo, ['id' => (string) $session['reel']['id'], 'nom' => (string) $session['reel']['nom']]);
    $donnees = $request->json();
    $texte = static fn (string $cle): string => is_scalar($donnees[$cle] ?? null) ? trim((string) $donnees[$cle]) : '';
    try {
        Response::success($travail($service, $texte, $donnees));
    } catch (\DomainException | LimiteDepassee $erreur) {
        Response::error('REFUS', $erreur->getMessage(), 409);
    } catch (StripeErreur $erreur) {
        Response::error('PAIEMENT', $erreur->getMessage(), 409);
    }
};

$routes = [
    'proprio.entreprises' => static fn (Administration $a, callable $t): array => $a->entreprises($t('q'), $t('filtre') ?: 'toutes', (int) $t('page')),
    'proprio.entreprise' => static fn (Administration $a, callable $t): array => $a->fiche($t('id')),
    'proprio.entreprise.modifier' => static fn (Administration $a, callable $t, array $d): array => $a->modifier($t('id'), $d),
    'proprio.entreprise.creer' => static fn (Administration $a, callable $t, array $d): array => $a->creer($d),
    'proprio.entreprise.desactiver' => static fn (Administration $a, callable $t, array $d): array => $a->desactiver($t('id'), $d),
    'proprio.entreprise.reactiver' => static fn (Administration $a, callable $t): array => $a->reactiver($t('id')),
    'proprio.stripe.arreter' => static fn (Administration $a, callable $t): array => ['arrete' => $a->arreterStripe($t('id'))],
    'proprio.siren' => static fn (Administration $a, callable $t): array => $a->chercherSiren($t('siren')),
    'proprio.essai.prolonger' => static fn (Administration $a, callable $t): array => $a->prolonger($t('id')),
    'proprio.forfait.offrir' => static fn (Administration $a, callable $t, array $d): array => $a->offrir($t('id'), $d),
    'proprio.utilisateurs' => static fn (Administration $a, callable $t): array => $a->utilisateurs($t('q'), (int) $t('page')),
    'proprio.compte.ajouter' => static fn (Administration $a, callable $t, array $d): array => $a->ajouterCompte($t('entrepriseId'), $d),
    'proprio.compte.lien' => static fn (Administration $a, callable $t): array => $a->lien($t('id')),
    'proprio.compte.desactiver' => static fn (Administration $a, callable $t): array => $a->activer($t('id'), false),
    'proprio.compte.reactiver' => static fn (Administration $a, callable $t): array => $a->activer($t('id'), true),
    'proprio.compte.deplacer' => static fn (Administration $a, callable $t): array => $a->deplacer($t('id'), $t('entrepriseId'), $t('role')),
    'proprio.email.renvoyer' => static fn (Administration $a, callable $t): array => $a->expedier((int) $t('journal')),
];
foreach ($routes as $action => $travail) {
    $router->register($action, static fn (Request $request) => $proprietaire($travail));
}
