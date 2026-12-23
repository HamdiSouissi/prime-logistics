<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\Factures\FacturePdf;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeErreur;

/**
 * API métier — factures de l'entreprise de la session (administrateur seul).
 */

$router->register('facture.liste', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $requete = $pdo->prepare(
        'SELECT id, numero, type, emise_le, total_ttc, statut FROM factures WHERE entreprise_id = ? ORDER BY emise_le DESC, numero DESC'
    );
    $requete->execute([$entrepriseId]);

    $ligne = $pdo->prepare(
        'SELECT a.mode, a.stripe_client, a.stripe_abonnement, a.stripe_statut, a.moyen_paiement, a.resiliation_le, a.fin_le, e.email_facturation
         FROM abonnements a JOIN entreprises e ON e.id = a.entreprise_id WHERE a.entreprise_id = ?'
    );
    $ligne->execute([$entrepriseId]);
    $a = $ligne->fetch(\PDO::FETCH_ASSOC) ?: [];
    $actif = !empty($a['stripe_abonnement']) && !in_array((string) $a['stripe_statut'], ['canceled', 'incomplete_expired'], true);

    // Prochain paiement : montant demandé à Stripe, jamais calculé ici.
    $prochain = null;
    if ($actif && empty($a['resiliation_le'])) {
        try {
            $apercu = AbonnementStripe::depuisConfig($pdo)->stripe->post('/v1/invoices/create_preview', [
                'customer' => $a['stripe_client'],
                'subscription' => $a['stripe_abonnement'],
            ]);
            $prochain = ['ttc' => (int) $apercu['amount_due'], 'le' => $a['fin_le']];
        } catch (StripeErreur) {
            $prochain = null;
        }
    }

    Response::success([
        'factures' => array_map(static fn (array $f): array => [
            'id' => $f['id'],
            'numero' => $f['numero'],
            'type' => $f['type'],
            'emiseLe' => $f['emise_le'],
            'ttc' => (int) $f['total_ttc'],
            'statut' => $f['statut'],
        ], $requete->fetchAll(\PDO::FETCH_ASSOC)),
        'prochain' => $prochain,
        'abonnement' => $actif,
        'moyenPaiement' => $a['moyen_paiement'] ?? null,
        'resiliationLe' => $a['resiliation_le'] ?? null,
        'email' => !empty($a['email_facturation']) ? $a['email_facturation'] : $session['utilisateur']['email'],
    ]);
});

$router->register('facture.pdf', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin']);
    $id = $request->query('id');
    $requete = $pdoDeSession($session)->prepare('SELECT * FROM factures WHERE id = ? AND entreprise_id = ?');
    $requete->execute([is_string($id) ? $id : '', (string) $session['entreprise_id']]);
    $facture = $requete->fetch(\PDO::FETCH_ASSOC);
    if ($facture === false) {
        Response::error('FACTURE_INCONNUE', 'Facture inconnue.', 404);
    }
    $contenu = FacturePdf::generer($facture);
    http_response_code(200);
    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="' . preg_replace('/[^A-Z0-9-]/', '', (string) $facture['numero']) . '.pdf"');
    header('Content-Length: ' . strlen($contenu));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    echo $contenu;
    exit;
}, ['GET']);

// Adresse d'envoi des factures.
$router->register('facture.email', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $email = is_string($request->json()['email'] ?? null) ? trim((string) $request->json()['email']) : '';
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 190) {
        Response::error('VALIDATION', 'L’e-mail n’est pas valide.', 422);
    }
    $pdo = $pdoDeSession($session);
    $pdo->prepare('UPDATE entreprises SET email_facturation = ? WHERE id = ?')->execute([$email, (string) $session['entreprise_id']]);
    try {
        AbonnementStripe::depuisConfig($pdo)->majClient((string) $session['entreprise_id']);
    } catch (StripeErreur $erreur) {
        error_log('Client Stripe non mis à jour : ' . $erreur->getMessage());
    }
    Response::success(['email' => $email]);
});
