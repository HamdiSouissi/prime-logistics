<?php
declare(strict_types=1);

/**
 * V1.7 — Stripe (faux client HTTP) : signature, idempotence, achat, échec, tolérance,
 * réactivation (B1), rapprochement (B5), forfait offert (M1), portail, clés refusées.
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8061.
 * Exécution : php tests/StripeTest.php
 */
require __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Services\Administration\Administration;
use PrimeLogistics\Services\Factures\Facturation;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeClient;
use PrimeLogistics\Services\Stripe\StripeErreur;
use PrimeLogistics\Services\Stripe\Webhook;

$banc = new Banc('stripe-v17', 8061);
$faux = new FauxStripe();
$stripe = $banc->stripe($faux);
$webhook = new Webhook($banc->pdo, $stripe);
$statut = static fn (string $id): string => ForfaitService::statut($banc->abonnement($id));
$payee = static fn (string $abo, string $facture): array => ['id' => $facture, 'parent' => ['subscription_details' => ['subscription' => $abo]]];

/** Client qui paie par Stripe. @return array{0: array, 1: string, 2: string} entreprise, client, abonnement */
$clientPayant = static function (string $nom, array $plus = []) use ($banc, $faux, $stripe): array {
    $e = $banc->entreprise($nom, 'essai', ['fin_le' => date('Y-m-d H:i:s', time() + 86400)]);
    $client = 'cus_' . bin2hex(random_bytes(6));
    $banc->changer($e['id'], ['stripe_client' => $client]);
    $abo = $faux->abonnement($client, 'pro', 3, $plus);
    $stripe->synchroniser($abo, false, true);

    return [$e, $client, $abo];
};

section('Activation', static function () use ($banc, $clientPayant, $statut): void {
    [$e] = $clientPayant('Activation');
    $a = $banc->abonnement($e['id']);
    verifier('abonnement confirmé : forfait Pro par Stripe', $a['forfait'] === 'pro' && $a['mode'] === 'stripe' && (int) $a['chauffeurs_max'] === 3);
    verifier('statut actif', $statut($e['id']) === 'actif');
});

section('Échec, tolérance, lecture seule, paiement', static function () use ($banc, $faux, $webhook, $clientPayant, $statut, $payee): void {
    [$e, $client, $abo] = $clientPayant('Impayé');
    $faux->abonnements[$abo]['status'] = 'past_due';
    $f = $faux->facture($client, $abo, 'open', ['attempted' => true]);
    $webhook->traiter('invoice.payment_failed', $payee($abo, $f));
    verifier('échec : tolérance', $statut($e['id']) === 'tolerance', $statut($e['id']));
    $banc->changer($e['id'], ['impaye_depuis' => date('Y-m-d H:i:s', time() - 8 * 86400)]);
    verifier('après 7 jours : lecture seule', $statut($e['id']) === 'lecture_seule');
    $faux->abonnements[$abo]['status'] = 'active';
    $faux->factures[$f] = array_replace($faux->factures[$f], ['status' => 'paid', 'status_transitions' => ['paid_at' => time()]]);
    $webhook->traiter('invoice.paid', $payee($abo, $f));
    verifier('paiement : réouverture', $statut($e['id']) === 'actif' && $banc->abonnement($e['id'])['impaye_depuis'] === null);
});

section('Prélèvement refusé après l’achat (checkout.session.async_payment_failed)', static function () use ($banc, $faux, $webhook, $statut, $payee): void {
    $e = $banc->entreprise('Prélèvement refusé', 'essai', ['fin_le' => date('Y-m-d H:i:s', time() + 86400)]);
    $client = 'cus_' . bin2hex(random_bytes(6));
    $banc->changer($e['id'], ['stripe_client' => $client]);
    $abo = $faux->abonnement($client, 'pro', 3);
    $session = ['id' => 'cs_async', 'subscription' => $abo, 'status' => 'complete', 'payment_status' => 'unpaid'];
    $webhook->traiter('checkout.session.completed', $session);
    verifier('mandat signé : accès ouvert', $statut($e['id']) === 'actif' && $banc->abonnement($e['id'])['forfait'] === 'pro', $statut($e['id']));
    $f = $faux->facture($client, $abo, 'open', ['attempted' => true]);
    $webhook->traiter('checkout.session.async_payment_failed', $session);
    verifier('échec : tolérance', $statut($e['id']) === 'tolerance', $statut($e['id']));
    $depuis = (string) $banc->abonnement($e['id'])['impaye_depuis'];
    verifier('impayé daté de maintenant', abs(strtotime($depuis) - time()) < 120, $depuis);
    $banc->changer($e['id'], ['impaye_depuis' => date('Y-m-d H:i:s', time() - 6 * 86400)]);
    $webhook->traiter('checkout.session.async_payment_failed', $session);
    verifier('second avis : le délai ne repart pas', $statut($e['id']) === 'tolerance'
        && strtotime((string) $banc->abonnement($e['id'])['impaye_depuis']) < time() - 5 * 86400);
    $banc->changer($e['id'], ['impaye_depuis' => date('Y-m-d H:i:s', time() - 8 * 86400)]);
    verifier('après 7 jours : lecture seule', $statut($e['id']) === 'lecture_seule', $statut($e['id']));
    $faux->factures[$f] = array_replace($faux->factures[$f], ['status' => 'paid', 'status_transitions' => ['paid_at' => time()]]);
    $webhook->traiter('invoice.paid', $payee($abo, $f));
    verifier('paiement : réouverture', $statut($e['id']) === 'actif' && $banc->abonnement($e['id'])['impaye_depuis'] === null, $statut($e['id']));
});

// --- B1 : un client désactivé pour impayé qui paie est réactivé.
foreach (['actif' => 'active', 'arrêté' => 'canceled'] as $cas => $statutStripe) {
    section("B1 · abonnement $cas", static function () use ($banc, $faux, $webhook, $clientPayant, $statut, $payee, $cas, $statutStripe): void {
        [$e, $client, $abo] = $clientPayant('B1 ' . $cas);
        $due = $faux->facture($client, $abo, 'open', ['attempted' => true]);
        $autre = $faux->facture($client, $abo, 'open', ['attempted' => true]);
        $banc->changer($e['id'], ['desactive_le' => date('Y-m-d H:i:s', time() - 3600), 'desactive_motif' => 'paiement', 'impaye_depuis' => date('Y-m-d H:i:s', time() - 9 * 86400)]);
        $faux->abonnements[$abo]['status'] = $statutStripe;
        $avantMails = $banc->marque();
        $payer = static function (string $f) use ($faux, $webhook, $payee, $abo): void {
            $faux->factures[$f] = array_replace($faux->factures[$f], ['status' => 'paid', 'status_transitions' => ['paid_at' => time()]]);
            $webhook->traiter('invoice.paid', $payee($abo, $f));
        };
        $payer($due);
        verifier("B1 $cas : une autre facture due, toujours désactivée", $statut($e['id']) === 'desactivee', $statut($e['id']));
        $payer($autre);
        $attendu = $cas === 'actif' ? 'actif' : 'lecture_seule';
        verifier("B1 $cas : tout payé, accès rendu ($attendu)", $statut($e['id']) === $attendu, $statut($e['id']));
        $a = $banc->abonnement($e['id']);
        verifier("B1 $cas : motif et date vidés", $a['desactive_le'] === null && $a['desactive_motif'] === null);
        verifier("B1 $cas : ligne au journal", (int) $banc->un("SELECT COUNT(*) FROM administration_journal WHERE entreprise_id = ? AND action = 'entreprise.reactivee'", [$e['id']]) === 1);
        $sujets = array_column($banc->mails($avantMails), 'sujet');
        verifier("B1 $cas : e-mail « de nouveau active »", count(array_filter($sujets, static fn ($s) => str_contains($s, 'de nouveau active'))) === 1, implode(' / ', $sujets));
    });
}

section('B1 · autre motif et paiement antérieur', static function () use ($banc, $faux, $webhook, $clientPayant, $statut, $payee): void {
    [$e, $client, $abo] = $clientPayant('B1 usage');
    $f = $faux->facture($client, $abo, 'paid');
    $banc->changer($e['id'], ['desactive_le' => date('Y-m-d H:i:s', time() - 3600), 'desactive_motif' => 'usage']);
    $webhook->traiter('invoice.paid', $payee($abo, $f));
    verifier('motif « usage » : seul Hamdi réactive', $statut($e['id']) === 'desactivee');
    [$e, $client, $abo] = $clientPayant('B1 ancien');
    $f = $faux->facture($client, $abo, 'paid', ['status_transitions' => ['paid_at' => time() - 30 * 86400]]);
    $banc->changer($e['id'], ['desactive_le' => date('Y-m-d H:i:s', time() - 3600), 'desactive_motif' => 'paiement']);
    $webhook->traiter('invoice.paid', $payee($abo, $f));
    verifier('paiement d’avant la désactivation : reste désactivée', $statut($e['id']) === 'desactivee');
});

// --- B5 : webhook invoice.paid perdu, rattrapé par la tâche quotidienne.
foreach (['actif' => 'active', 'arrêté' => 'canceled'] as $cas => $statutStripe) {
    section("B5 · abonnement $cas", static function () use ($banc, $faux, $stripe, $clientPayant, $statut, $cas, $statutStripe): void {
        [$e, $client, $abo] = $clientPayant('B5 ' . $cas);
        $faux->facture($client, $abo, 'paid');
        $banc->changer($e['id'], ['impaye_depuis' => date('Y-m-d H:i:s', time() - 9 * 86400)]
            + ($cas === 'arrêté' ? ['desactive_le' => date('Y-m-d H:i:s', time() - 3600), 'desactive_motif' => 'paiement'] : []));
        $faux->abonnements[$abo]['status'] = $statutStripe;
        $stripe->synchroniser($abo); // ce que fait la tâche quotidienne : sans « confirmé »
        verifier("B5 $cas : impayé effacé", $banc->abonnement($e['id'])['impaye_depuis'] === null);
        $attendu = $cas === 'actif' ? 'actif' : 'lecture_seule';
        verifier("B5 $cas : accès rendu ($attendu)", $statut($e['id']) === $attendu, $statut($e['id']));
    });
}

section('B5 · facture encore due', static function () use ($banc, $faux, $stripe, $clientPayant): void {
    [$e, $client, $abo] = $clientPayant('B5 due');
    $faux->facture($client, $abo, 'open', ['attempted' => true]);
    $banc->changer($e['id'], ['impaye_depuis' => date('Y-m-d H:i:s', time() - 9 * 86400)]);
    $faux->abonnements[$abo]['status'] = 'past_due';
    $stripe->synchroniser($abo);
    verifier('B5 : facture due, impayé conservé', $banc->abonnement($e['id'])['impaye_depuis'] !== null);
});

// --- M1 : forfait offert plus court que la période payée.
section('M1 · offre plus courte que la période payée', static function () use ($banc, $faux, $stripe, $clientPayant, $statut): void {
    foreach (['actif' => 'active', 'arrêté' => 'canceled'] as $cas => $statutStripe) {
        [$e, , $abo] = $clientPayant('M1 ' . $cas);
        $banc->changer($e['id'], ['mode' => 'offert', 'forfait' => 'essentiel', 'fin_le' => date('Y-m-d H:i:s', time() - 60),
            'stripe_statut' => $statutStripe, 'resiliation_le' => date('Y-m-d H:i:s', time() + 10 * 86400)]);
        $attendu = $cas === 'actif' ? 'actif' : 'lecture_seule';
        verifier("M1 $cas : $attendu", $statut($e['id']) === $attendu, $statut($e['id']));
    }
    [$e] = $clientPayant('M1 période finie');
    $banc->changer($e['id'], ['mode' => 'offert', 'fin_le' => date('Y-m-d H:i:s', time() - 60), 'resiliation_le' => date('Y-m-d H:i:s', time() - 30)]);
    verifier('M1 : période payée finie elle aussi : lecture seule', $statut($e['id']) === 'lecture_seule');
});

section('Forfait offert pendant un abonnement, achat pendant une offre', static function () use ($banc, $faux, $stripe, $clientPayant): void {
    [$e, , $abo] = $clientPayant('Offre');
    $banc->changer($e['id'], ['mode' => 'offert', 'forfait' => 'frais', 'debut_le' => date('Y-m-d H:i:s'), 'fin_le' => date('Y-m-d H:i:s', time() + 90 * 86400)]);
    $faux->abonnements[$abo]['created'] = time() - 86400;
    $stripe->synchroniser($abo, false, true);
    $a = $banc->abonnement($e['id']);
    verifier('Stripe ne change ni le forfait offert ni sa fin', $a['forfait'] === 'frais' && $a['mode'] === 'offert');
    $banc->changer($e['id'], ['debut_le' => date('Y-m-d H:i:s', time() - 3600)]);
    $nouveau = $faux->abonnement((string) $a['stripe_client'], 'essentiel', 2);
    $stripe->synchroniser($nouveau, false, true);
    $a = $banc->abonnement($e['id']);
    verifier('achat pendant une offre : passe en Stripe', $a['mode'] === 'stripe' && $a['forfait'] === 'essentiel');
});

section('Montée, descente, annulation, résiliation, reprise', static function () use ($banc, $faux, $stripe, $clientPayant): void {
    [$e, , $abo] = $clientPayant('Changements');
    $stripe->changer($e['id'], ['forfait' => 'frais', 'periodicite' => 'mensuel', 'chauffeurs' => 4]);
    $a = $banc->abonnement($e['id']);
    verifier('montée immédiate', $a['forfait'] === 'frais' && (int) $a['chauffeurs_max'] === 4);
    $avant = $faux->compter('POST', 'subscription_schedules');
    $stripe->changer($e['id'], ['forfait' => 'essentiel', 'periodicite' => 'mensuel', 'chauffeurs' => 2]);
    verifier('descente : échéancier, forfait inchangé', $faux->compter('POST', 'subscription_schedules') > $avant && $banc->abonnement($e['id'])['forfait'] === 'frais');
    $faux->abonnements[$abo]['schedule'] = 'sub_sched_1';
    $stripe->annulerChangement($e['id']);
    verifier('annulation du changement : échéancier relâché', $faux->compter('POST', '/release') >= 1);
    $faux->abonnements[$abo]['schedule'] = null;
    $stripe->resilier($e['id']);
    verifier('résiliation : date enregistrée', $banc->abonnement($e['id'])['resiliation_le'] !== null);
    $stripe->resilier($e['id'], false);
    verifier('reprise', $banc->abonnement($e['id'])['resiliation_le'] === null);
    $banc->changer($e['id'], ['moyen_paiement' => 'Carte Visa finissant par 4242']);
});

section('Choix refusés et clés refusées', static function () use ($banc, $faux, $stripe): void {
    $e = $banc->entreprise('Refus', 'essai', ['fin_le' => date('Y-m-d H:i:s', time() + 86400)]);
    foreach (['forfait inventé' => ['forfait' => 'gratuit', 'periodicite' => 'mensuel', 'chauffeurs' => 2],
        'périodicité inventée' => ['forfait' => 'pro', 'periodicite' => 'semaine', 'chauffeurs' => 2],
        '21 chauffeurs' => ['forfait' => 'pro', 'periodicite' => 'mensuel', 'chauffeurs' => 21]] as $cas => $demande) {
        try {
            $stripe->payer($e['id'], $demande);
            verifier($cas . ' refusé', false);
        } catch (StripeErreur) {
            verifier($cas . ' refusé', true);
        }
    }
    $stripe->payer($e['id'], ['forfait' => 'pro', 'periodicite' => 'mensuel', 'chauffeurs' => 3, 'moyen' => 'card', 'prix' => 1, 'price' => 'price_offert']);
    $session = array_values(array_filter($faux->appels, static fn ($a) => $a[1] === '/v1/checkout/sessions'));
    verifier('aucun prix ne vient du navigateur', ($session[0][2]['line_items'][0]['price'] ?? '') === 'price_pl_pro_mensuel');
    verifier('payer n’active rien', $banc->abonnement($e['id'])['forfait'] === 'essai');
    $horsProd = new StripeClient(['cle_secrete' => 'sk_live_faux'], false, $faux);
    verifier('clé live hors production refusée', $horsProd->refus() !== null);
    verifier('clé test en production refusée', (new StripeClient(['cle_secrete' => 'sk_test_faux'], true, $faux))->refus() !== null);
    $live = $banc->stripe($faux, ['cle_secrete' => 'sk_live_faux', 'autoriser_hors_mode' => true]);
    $banc->configurer(['facturation' => ['capital' => '', 'rcs_ville' => '']]);
    try {
        $live->payer($e['id'], ['forfait' => 'pro', 'periodicite' => 'mensuel', 'chauffeurs' => 3]);
        verifier('paiement réel sans mentions de facture : refusé', false);
    } catch (StripeErreur) {
        verifier('paiement réel sans mentions de facture : refusé', true);
    }
    $banc->configurer([]);
});

section('Moyen de paiement changé par le portail', static function () use ($banc, $faux, $webhook, $clientPayant): void {
    [$e, $client, $abo] = $clientPayant('Portail');
    $faux->clients[$client] = ['id' => $client, 'invoice_settings' => ['default_payment_method' => 'pm_nouveau']];
    $webhook->traiter('customer.updated', ['id' => $client]);
    verifier('sans changement de moyen : rien', ($faux->abonnements[$abo]['default_payment_method']['id'] ?? '') === 'pm_1');
    $webhook->traiter('customer.updated', ['id' => $client], ['invoice_settings' => ['default_payment_method' => null]]);
    verifier('l’abonnement utilise le nouveau moyen', $faux->abonnements[$abo]['default_payment_method']['id'] === 'pm_nouveau');
    verifier('moyen affiché à jour', str_ends_with((string) $banc->abonnement($e['id'])['moyen_paiement'], '9999'), (string) $banc->abonnement($e['id'])['moyen_paiement']);
});

section('Webhook HTTP : signature et doublon', static function () use ($banc): void {
    $banc->demarrer();
    $envoyer = static function (array $evenement, ?string $signature = null, int $age = 0) use ($banc): array {
        $corps = (string) json_encode($evenement);
        $t = time() - $age;
        $signature ??= 't=' . $t . ',v1=' . hash_hmac('sha256', $t . '.' . $corps, 'whsec_faux');

        return $banc->http('/stripe-webhook.php', $corps, ['Content-Type: application/json', 'Stripe-Signature: ' . $signature]);
    };
    $litige = ['id' => 'evt_litige', 'type' => 'charge.dispute.created', 'data' => ['object' => ['id' => 'dp_1']]];
    verifier('sans signature : 400', $envoyer($litige, '')['status'] === 400);
    verifier('fausse signature : 400', $envoyer($litige, 't=' . time() . ',v1=' . str_repeat('0', 64))['status'] === 400);
    verifier('signature trop vieille : 400', $envoyer($litige, null, 400)['status'] === 400);
    $avant = $banc->nbMails();
    verifier('premier envoi : 200', $envoyer($litige)['status'] === 200);
    verifier('second envoi : 200', $envoyer($litige)['status'] === 200);
    verifier('un seul effet (une alerte)', $banc->nbMails() === $avant + 1, (string) ($banc->nbMails() - $avant));
});

section('Événements dans le désordre', static function () use ($banc, $faux, $webhook, $clientPayant, $payee): void {
    [$e, $client, $abo] = $clientPayant('Désordre');
    $f = $faux->facture($client, $abo, 'paid');
    foreach (['invoice.paid', 'invoice.payment_failed', 'invoice.finalized', 'customer.subscription.updated'] as $type) {
        $webhook->traiter($type, $type === 'customer.subscription.updated' ? ['id' => $abo] : $payee($abo, $f));
    }
    verifier('état final : payé, sans impayé', $banc->abonnement($e['id'])['impaye_depuis'] === null
        && $banc->un('SELECT statut FROM factures WHERE stripe_facture = ?', [$f]) === 'payee');
});

bilan();
