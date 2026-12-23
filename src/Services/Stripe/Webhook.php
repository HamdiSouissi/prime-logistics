<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Stripe;

use PrimeLogistics\Config;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Factures\Facturation;

/** Traite un événement Stripe déjà vérifié. Une exception demande à Stripe de le renvoyer. */
final class Webhook
{
    public function __construct(private readonly \PDO $pdo, private readonly AbonnementStripe $abonnements)
    {
    }

    public static function signatureValide(string $corps, string $entete, string $secret, int $maintenant): bool
    {
        $horodatage = 0;
        $signatures = [];
        foreach (explode(',', $entete) as $partie) {
            [$cle, $valeur] = array_pad(explode('=', trim($partie), 2), 2, '');
            if ($cle === 't') {
                $horodatage = (int) $valeur;
            } elseif ($cle === 'v1') {
                $signatures[] = $valeur;
            }
        }
        if ($horodatage <= 0 || abs($maintenant - $horodatage) > 300) {
            return false;
        }
        $attendue = hash_hmac('sha256', $horodatage . '.' . $corps, $secret);
        foreach ($signatures as $signature) {
            if (hash_equals($attendue, $signature)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param array<string, mixed> $objet
     * @param array<string, mixed> $avant valeurs remplacées (`previous_attributes` des événements `.updated`)
     */
    public function traiter(string $type, array $objet, array $avant = []): void
    {
        $id = (string) ($objet['id'] ?? '');
        switch ($type) {
            case 'checkout.session.completed':
                if (is_string($objet['subscription'] ?? null)) {
                    $this->abonnements->synchroniser($objet['subscription'], ($objet['status'] ?? '') === 'complete', ($objet['payment_status'] ?? '') === 'paid');
                }
                break;
            case 'checkout.session.async_payment_failed':
                if (is_string($objet['subscription'] ?? null)) {
                    $this->pdo->prepare('UPDATE abonnements SET impaye_depuis = COALESCE(impaye_depuis, NOW()) WHERE stripe_abonnement = ?')
                        ->execute([$objet['subscription']]);
                    $this->abonnements->synchroniser($objet['subscription']);
                }
                break;
            case 'customer.updated':
                // Seulement si le moyen de paiement par défaut vient de changer (portail Stripe).
                if (isset($avant['invoice_settings'])) {
                    $this->abonnements->adopterMoyen($id);
                }
                break;
            case 'customer.subscription.created':
            case 'customer.subscription.updated':
            case 'customer.subscription.deleted':
                $this->abonnements->synchroniser($id);
                break;
            case 'invoice.finalized':
            case 'invoice.paid':
            case 'invoice.payment_failed':
            case 'invoice.payment_action_required':
                $abonnement = $objet['parent']['subscription_details']['subscription'] ?? null;
                if (is_string($abonnement)) {
                    $this->abonnements->synchroniser($abonnement, false, $type === 'invoice.paid');
                    $this->factures()->depuisStripe($id);
                }
                break;
            case 'invoice.finalization_failed':
                $this->alerter('Une facture Stripe n’a pas pu être finalisée', $id);
                break;
            case 'charge.refunded':
                if (is_string($objet['payment_intent'] ?? null)) {
                    $this->factures()->remboursement($objet['payment_intent'], (int) ($objet['amount_refunded'] ?? 0));
                }
                break;
            case 'charge.dispute.created':
                // Aucun accès coupé automatiquement : la décision revient à Prime Logistics.
                $this->alerter('Un paiement est contesté', $id);
                break;
        }
    }

    private function factures(): Facturation
    {
        return new Facturation($this->pdo, $this->abonnements);
    }

    private function alerter(string $sujet, string $reference): void
    {
        $adresse = (string) (Config::get('mail', [])['alerte_proprietaire'] ?? '');
        if ($adresse === '') {
            error_log($sujet . ' : ' . $reference);

            return;
        }
        (new Courriels($this->pdo))->envoyer($adresse, $sujet, $sujet . '.', 'À vérifier dans le tableau de bord Stripe.', [['Référence', $reference]]);
    }
}
