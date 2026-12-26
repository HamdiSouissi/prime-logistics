<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Stripe;

use PrimeLogistics\Config;
use PrimeLogistics\Services\Administration\Administration;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;

/**
 * Abonnements Stripe d'une entreprise. Règles : Stripe décide de l'argent ; le forfait
 * s'active seulement quand Stripe confirme ; aucun numéro de carte ni IBAN ne passe ici.
 */
final class AbonnementStripe
{
    private const RANG = ['essentiel' => 0, 'pro' => 1, 'frais' => 2];
    private const TERMINES = ['canceled', 'incomplete_expired'];

    public function __construct(private readonly \PDO $pdo, public readonly StripeClient $stripe)
    {
    }

    public static function depuisConfig(\PDO $pdo): self
    {
        return new self($pdo, StripeClient::depuisConfig());
    }

    public static function cle(string $forfait, string $periodicite): string
    {
        return 'pl_' . $forfait . '_' . $periodicite;
    }

    /** @return array<string, mixed> */
    private function ligne(string $entrepriseId, bool $verrou = false): array
    {
        $statement = $this->pdo->prepare('SELECT * FROM abonnements WHERE entreprise_id = ?' . ($verrou ? ' FOR UPDATE' : ''));
        $statement->execute([$entrepriseId]);

        return $statement->fetch(\PDO::FETCH_ASSOC) ?: throw new StripeErreur('Abonnement introuvable.');
    }

    /** Vérifie un choix venu du navigateur : jamais de prix, seulement des valeurs connues. */
    public function choix(string $entrepriseId, array $demande): array
    {
        $forfait = (string) ($demande['forfait'] ?? '');
        $periodicite = (string) ($demande['periodicite'] ?? '');
        $chauffeurs = (int) ($demande['chauffeurs'] ?? 0);
        if (!in_array($forfait, CatalogueForfaits::PAYANTS, true) || !in_array($periodicite, CatalogueForfaits::PERIODICITES, true)) {
            throw new StripeErreur('Forfait inconnu.');
        }
        $actifs = $this->pdo->prepare("SELECT COUNT(*) FROM utilisateurs WHERE entreprise_id = ? AND role = 'chauffeur' AND actif = 1");
        $actifs->execute([$entrepriseId]);
        $minimum = max(CatalogueForfaits::CHAUFFEURS_MIN, (int) $actifs->fetchColumn());
        if ($chauffeurs < $minimum || $chauffeurs > CatalogueForfaits::CHAUFFEURS_MAX) {
            throw new StripeErreur('Choisissez entre ' . $minimum . ' et ' . CatalogueForfaits::CHAUFFEURS_MAX . ' chauffeurs.');
        }

        return ['forfait' => $forfait, 'periodicite' => $periodicite, 'chauffeurs' => $chauffeurs];
    }

    private function prix(string $forfait, string $periodicite): string
    {
        $liste = $this->stripe->get('/v1/prices', ['lookup_keys' => [self::cle($forfait, $periodicite)], 'active' => 'true']);
        $id = (string) ($liste['data'][0]['id'] ?? '');
        if ($id === '') {
            throw new StripeErreur('Les prix ne sont pas encore configurés.');
        }

        return $id;
    }

    /** Refuse un paiement réel tant que les mentions obligatoires des factures manquent. */
    private function exigerFacturationComplete(): void
    {
        $facturation = (array) Config::get('facturation', []);
        foreach (['capital', 'rcs_ville', 'penalites_taux'] as $champ) {
            if (!$this->stripe->modeTest() && trim((string) ($facturation[$champ] ?? '')) === '') {
                error_log('Paiement réel refusé : facturation.' . $champ . ' est vide dans la configuration.');
                throw new StripeErreur('Le paiement n’est pas encore ouvert. Contactez-nous.');
            }
        }
    }

    private function client(string $entrepriseId, array $ligne): string
    {
        if (!empty($ligne['stripe_client'])) {
            return (string) $ligne['stripe_client'];
        }
        $client = $this->stripe->post('/v1/customers', $this->identite($entrepriseId) + [
            'preferred_locales' => ['fr'],
            'metadata' => ['entreprise_id' => $entrepriseId],
        ], 'client-' . $entrepriseId);
        $this->pdo->prepare('UPDATE abonnements SET stripe_client = ? WHERE entreprise_id = ?')
            ->execute([$client['id'], $entrepriseId]);

        return (string) $client['id'];
    }

    /** Nom, adresse et e-mail de facturation envoyés à Stripe. */
    private function identite(string $entrepriseId): array
    {
        $requete = $this->pdo->prepare('SELECT nom, adresse_siege, email_facturation FROM entreprises WHERE id = ?');
        $requete->execute([$entrepriseId]);
        $e = $requete->fetch(\PDO::FETCH_ASSOC) ?: [];
        $email = (string) ($e['email_facturation'] ?? '');
        if ($email === '') {
            $email = (string) ((new Courriels($this->pdo))->admins($entrepriseId)[0]['email'] ?? '');
        }

        return array_filter([
            'name' => (string) ($e['nom'] ?? ''),
            'email' => $email,
            'address' => !empty($e['adresse_siege']) ? ['line1' => (string) $e['adresse_siege'], 'country' => 'FR'] : null,
        ]);
    }

    /** Après une modification des données de l'entreprise. */
    public function majClient(string $entrepriseId): void
    {
        $ligne = $this->ligne($entrepriseId);
        if (!empty($ligne['stripe_client'])) {
            $this->stripe->post('/v1/customers/' . rawurlencode((string) $ligne['stripe_client']), $this->identite($entrepriseId));
        }
    }

    /** Page de paiement de Stripe (abonnement). Rien n'est activé ici. */
    public function payer(string $entrepriseId, array $demande): string
    {
        $choix = $this->choix($entrepriseId, $demande);
        $moyen = ($demande['moyen'] ?? '') === 'card' ? 'card' : 'sepa_debit';
        $this->exigerFacturationComplete();
        $ligne = $this->ligne($entrepriseId);
        $client = $this->client($entrepriseId, $ligne);
        // Un seul abonnement : on demande à Stripe, pas seulement à la base.
        foreach ($this->stripe->get('/v1/subscriptions', ['customer' => $client, 'limit' => 10])['data'] ?? [] as $existant) {
            if (!in_array($existant['status'], [...self::TERMINES, 'incomplete'], true)) {
                throw new StripeErreur('Votre entreprise a déjà un abonnement. Modifiez-le depuis « Mon forfait ».');
            }
        }
        $url = Courriels::urlApplication();
        $parametres = [
            'mode' => 'subscription',
            'customer' => $client,
            'client_reference_id' => $entrepriseId,
            'locale' => 'fr',
            'allowed_payment_method_types' => [$moyen],
            'line_items' => [['price' => $this->prix($choix['forfait'], $choix['periodicite']), 'quantity' => $choix['chauffeurs']]],
            'subscription_data' => ['metadata' => ['entreprise_id' => $entrepriseId]],
            'success_url' => $url . '/?paiement=retour',
            'cancel_url' => $url . '/',
        ];
        if ($this->stripe->tauxTvaId() !== '') {
            $parametres['subscription_data']['default_tax_rates'] = [$this->stripe->tauxTvaId()];
        } elseif ((float) (Config::get('facturation', [])['tva_taux'] ?? 20) > 0) {
            throw new StripeErreur('Le paiement n’est pas encore ouvert. Contactez-nous.');
        }
        if (!empty($ligne['fondateur'])) {
            $parametres['discounts'] = [['coupon' => 'pl_fondateur']];
        }
        $session = $this->stripe->post(
            '/v1/checkout/sessions',
            $parametres,
            'paiement-' . hash('sha256', implode('|', [$entrepriseId, ...array_values($choix), $moyen, intdiv(time(), 600)]))
        );

        return (string) $session['url'];
    }

    /** Abonnement en cours, lu chez Stripe. */
    private function abonnement(array $ligne): array
    {
        if (empty($ligne['stripe_abonnement']) || in_array((string) $ligne['stripe_statut'], self::TERMINES, true)) {
            throw new StripeErreur('Aucun abonnement en cours.');
        }

        return $this->stripe->get('/v1/subscriptions/' . rawurlencode((string) $ligne['stripe_abonnement']));
    }

    private static function immediat(array $ligne, array $choix): bool
    {
        return (self::RANG[$choix['forfait']] ?? 0) >= (self::RANG[$ligne['forfait']] ?? 0)
            && $choix['chauffeurs'] >= (int) $ligne['chauffeurs_max']
            && !($ligne['periodicite'] === 'annuel' && $choix['periodicite'] === 'mensuel');
    }

    /** Montant exact demandé à Stripe avant confirmation d'un changement. */
    public function apercu(string $entrepriseId, array $demande): array
    {
        $choix = $this->choix($entrepriseId, $demande);
        $ligne = $this->ligne($entrepriseId);
        $abonnement = $this->abonnement($ligne);
        $element = $abonnement['items']['data'][0];
        if (!self::immediat($ligne, $choix)) {
            return ['immediat' => false, 'date' => date('Y-m-d H:i:s', (int) $element['current_period_end'])];
        }
        $moment = time();
        $facture = $this->stripe->post('/v1/invoices/create_preview', [
            'customer' => $ligne['stripe_client'],
            'subscription' => $abonnement['id'],
            'subscription_details' => [
                'items' => [['id' => $element['id'], 'price' => $this->prix($choix['forfait'], $choix['periodicite']), 'quantity' => $choix['chauffeurs']]],
                'proration_behavior' => 'always_invoice',
                'proration_date' => $moment,
            ],
        ]);

        return ['immediat' => true, 'ttc' => (int) ($facture['amount_due'] ?? 0), 'prorationDate' => $moment];
    }

    /** Montée immédiate, ou descente programmée à la fin de la période. */
    public function changer(string $entrepriseId, array $demande): ?string
    {
        $choix = $this->choix($entrepriseId, $demande);
        $ligne = $this->ligne($entrepriseId);
        $abonnement = $this->abonnement($ligne);
        $element = $abonnement['items']['data'][0];
        $prix = $this->prix($choix['forfait'], $choix['periodicite']);
        $echeancier = is_string($abonnement['schedule'] ?? null) ? $abonnement['schedule'] : null;

        if (self::immediat($ligne, $choix)) {
            if ($echeancier !== null) {
                $this->stripe->post('/v1/subscription_schedules/' . rawurlencode($echeancier) . '/release');
            }
            $moment = (int) ($demande['proration_date'] ?? 0);
            if ($moment < time() - 900 || $moment > time()) {
                $moment = time();
            }
            // Le prélèvement SEPA est différé : la mise en attente du changement n'existe que pour la carte.
            $carte = !str_starts_with((string) $ligne['moyen_paiement'], 'Prélèvement');
            $reponse = $this->stripe->post('/v1/subscriptions/' . rawurlencode($abonnement['id']), [
                'items' => [['id' => $element['id'], 'price' => $prix, 'quantity' => $choix['chauffeurs']]],
                'proration_behavior' => 'always_invoice',
                'proration_date' => $moment,
                'payment_behavior' => $carte ? 'pending_if_incomplete' : 'allow_incomplete',
            ]);
            // Carte non débitée : Stripe n'applique pas le changement, il ne faut pas annoncer qu'il est actif.
            if (!empty($reponse['pending_update'])) {
                return $this->paiementNonAbouti((string) ($reponse['latest_invoice'] ?? ''));
            }
        } else {
            $echeancier ??= (string) $this->stripe->post('/v1/subscription_schedules', ['from_subscription' => $abonnement['id']])['id'];
            $actuel = $this->stripe->get('/v1/subscription_schedules/' . rawurlencode($echeancier));
            $phase = null;
            foreach ($actuel['phases'] as $candidate) {
                if ((int) $candidate['end_date'] > time()) {
                    $phase = $candidate;
                    break;
                }
            }
            if ($phase === null) {
                throw new StripeErreur('Le changement n’a pas pu être programmé. Contactez-nous.');
            }
            $taxes = $this->stripe->tauxTvaId() !== '' ? ['default_tax_rates' => [$this->stripe->tauxTvaId()]] : [];
            $remises = [];
            foreach ((array) ($phase['discounts'] ?? []) as $remise) {
                if (!empty($remise['coupon'])) {
                    $remises[] = ['coupon' => $remise['coupon']];
                }
            }
            $commun = $taxes + ($remises !== [] ? ['discounts' => $remises] : []);
            $this->stripe->post('/v1/subscription_schedules/' . rawurlencode($echeancier), [
                'end_behavior' => 'release',
                'proration_behavior' => 'none',
                'phases' => [
                    $commun + [
                        'items' => [['price' => is_array($phase['items'][0]['price']) ? $phase['items'][0]['price']['id'] : $phase['items'][0]['price'], 'quantity' => $phase['items'][0]['quantity']]],
                        'start_date' => $phase['start_date'],
                        'end_date' => $phase['end_date'],
                    ],
                    $commun + [
                        'items' => [['price' => $prix, 'quantity' => $choix['chauffeurs']]],
                        'duration' => ['interval' => $choix['periodicite'] === 'annuel' ? 'year' : 'month', 'interval_count' => 1],
                        'proration_behavior' => 'none',
                    ],
                ],
            ]);
        }
        $this->synchroniser((string) $abonnement['id']);

        return null;
    }

    /**
     * Changement non débité par carte : la banque demande une confirmation (adresse de la page Stripe à ouvrir),
     * ou elle refuse, et la facture est alors annulée pour ne rien laisser à régler.
     */
    private function paiementNonAbouti(string $factureId): string
    {
        $facture = $this->stripe->get('/v1/invoices/' . rawurlencode($factureId), ['expand' => ['payments.data.payment.payment_intent']]);
        if (in_array('requires_action', self::etatsPaiement($facture), true) && !empty($facture['hosted_invoice_url'])) {
            return (string) $facture['hosted_invoice_url'];
        }
        $this->stripe->post('/v1/invoices/' . rawurlencode($factureId) . '/void');
        // Si la notification de l'échec a déjà créé la facture ici, elle suit l'annulation.
        $this->pdo->prepare("UPDATE factures SET statut = 'annulee' WHERE stripe_facture = ? AND statut <> 'payee'")->execute([$factureId]);

        throw new StripeErreur('Paiement refusé : votre forfait n’a pas changé. Changez de carte dans « Factures et paiement », puis réessayez.');
    }

    /** @param array<string, mixed> $facture Facture Stripe, paiements développés. @return list<string> */
    private static function etatsPaiement(array $facture): array
    {
        return array_values(array_map(
            static fn (array $p): string => (string) ($p['payment']['payment_intent']['status'] ?? ''),
            $facture['payments']['data'] ?? []
        ));
    }

    public function annulerChangement(string $entrepriseId): void
    {
        $abonnement = $this->abonnement($this->ligne($entrepriseId));
        if (is_string($abonnement['schedule'] ?? null)) {
            $this->stripe->post('/v1/subscription_schedules/' . rawurlencode($abonnement['schedule']) . '/release');
        }
        $this->synchroniser((string) $abonnement['id']);
    }

    /** Résiliation à la fin de la période (false pour reprendre). */
    public function resilier(string $entrepriseId, bool $resilier = true): void
    {
        $abonnement = $this->abonnement($this->ligne($entrepriseId));
        if ($resilier && is_string($abonnement['schedule'] ?? null)) {
            $this->stripe->post('/v1/subscription_schedules/' . rawurlencode($abonnement['schedule']) . '/release');
        }
        $this->stripe->post('/v1/subscriptions/' . rawurlencode($abonnement['id']), [
            'cancel_at_period_end' => $resilier ? 'true' : 'false',
        ]);
        $this->synchroniser((string) $abonnement['id']);
    }

    /** Arrêt immédiat, sans remboursement (désactivation par Prime Logistics). */
    public function arreter(string $entrepriseId): void
    {
        $abonnement = $this->abonnement($this->ligne($entrepriseId));
        $this->stripe->supprimer('/v1/subscriptions/' . rawurlencode($abonnement['id']));
        $this->synchroniser((string) $abonnement['id']);
    }

    /** Portail Stripe limité au moyen de paiement. */
    public function portail(string $entrepriseId): string
    {
        $ligne = $this->ligne($entrepriseId);
        if (empty($ligne['stripe_client'])) {
            throw new StripeErreur('Aucun moyen de paiement à modifier.');
        }

        return (string) $this->stripe->post('/v1/billing_portal/sessions', [
            'customer' => $ligne['stripe_client'],
            'return_url' => Courriels::urlApplication() . '/',
            'flow_data' => ['type' => 'payment_method_update'],
        ])['url'];
    }

    /** Page Stripe de la facture à régler, ou null. */
    public function factureARegler(string $entrepriseId): ?string
    {
        $ligne = $this->ligne($entrepriseId);
        if (empty($ligne['stripe_client'])) {
            return null;
        }
        $liste = $this->stripe->get('/v1/invoices', ['customer' => $ligne['stripe_client'], 'status' => 'open', 'limit' => 1]);

        return isset($liste['data'][0]['hosted_invoice_url']) ? (string) $liste['data'][0]['hosted_invoice_url'] : null;
    }

    /**
     * Relit l'abonnement chez Stripe et applique son état actuel (l'ordre des événements n'importe pas).
     *
     * @param bool $mandatValide paiement terminé sur Stripe : un prélèvement en cours ouvre déjà l'accès
     * @param bool $confirme     une facture vient d'être payée
     */
    public function synchroniser(string $abonnementId, bool $mandatValide = false, bool $confirme = false): void
    {
        $abonnement = $this->stripe->get('/v1/subscriptions/' . rawurlencode($abonnementId), [
            'expand' => ['default_payment_method', 'schedule.phases.items.price'],
        ]);
        $client = (string) $abonnement['customer'];
        $requete = $this->pdo->prepare('SELECT entreprise_id FROM abonnements WHERE stripe_client = ?');
        $requete->execute([$client]);
        $entrepriseId = $requete->fetchColumn();
        if ($entrepriseId === false) {
            return; // Entreprise supprimée ou client créé hors de l'application.
        }
        $entrepriseId = (string) $entrepriseId;
        $element = $abonnement['items']['data'][0];
        [$forfait, $periodicite] = self::depuisCle((string) ($element['price']['lookup_key'] ?? ''));
        if ($forfait === null) {
            error_log('Stripe : prix inconnu sur ' . $abonnementId);

            return;
        }

        // Paiement : on demande à Stripe s'il reste une facture due (hors verrou, appel réseau).
        $suivi = $this->ligne($entrepriseId);
        $bloque = !empty($suivi['desactive_le']) && $suivi['desactive_motif'] === 'paiement';
        $due = $confirme || $bloque || !empty($suivi['impaye_depuis']) || $abonnement['status'] === 'past_due' ? $this->factureDue($client) : null;
        $regle = $bloque && $due === false && $this->payeeDepuis($client, (int) strtotime((string) $suivi['desactive_le']));
        $journal = null;

        $this->pdo->beginTransaction();
        try {
            $avant = $this->ligne($entrepriseId, true);
            $courant = (string) ($avant['stripe_abonnement'] ?? '');
            $statut = (string) $abonnement['status'];
            // Un ancien abonnement terminé ne remplace jamais celui en cours (mais son paiement compte).
            $ancien = $courant !== '' && $courant !== $abonnementId && in_array($statut, [...self::TERMINES, 'incomplete'], true) && !$mandatValide;
            // « past_due » sans facture due : le prélèvement est en route, l'accès suit la même règle qu'à l'achat.
            $ouvert = in_array($statut, ['active', 'trialing'], true) || ($mandatValide && $statut === 'incomplete') || ($statut === 'past_due' && $due === false);
            $fin = (int) ($element['current_period_end'] ?? 0);
            $resiliation = !empty($abonnement['cancel_at']) ? (int) $abonnement['cancel_at']
                : (!empty($abonnement['cancel_at_period_end']) ? $fin : 0);
            $maj = [
                'stripe_abonnement' => $abonnementId,
                'stripe_statut' => $statut,
                'stripe_maj_le' => date('Y-m-d H:i:s'),
                'stripe_echeancier' => is_array($abonnement['schedule'] ?? null) && $abonnement['schedule']['status'] === 'active' ? $abonnement['schedule']['id'] : null,
                'resiliation_le' => $resiliation > 0 ? date('Y-m-d H:i:s', $resiliation) : null,
            ];
            $moyen = self::moyen($abonnement['default_payment_method'] ?? null);
            if ($moyen !== null) {
                $maj['moyen_paiement'] = $moyen;
            }
            if ($due === false || in_array($statut, self::TERMINES, true)) {
                $maj['impaye_depuis'] = null;
            } elseif ($statut === 'past_due' && empty($avant['impaye_depuis'])) {
                $maj['impaye_depuis'] = date('Y-m-d H:i:s');
            }

            // Forfait offert en cours : Stripe ne change ni le forfait ni sa fin, sauf achat confirmé après l'offre.
            $offert = $avant['mode'] === 'offert' && (empty($avant['fin_le']) || strtotime((string) $avant['fin_le']) > time());
            $achat = !$offert || (($confirme || $mandatValide) && (int) $abonnement['created'] > strtotime((string) $avant['debut_le']));
            if ($achat && $ouvert) {
                $maj += [
                    'forfait' => $forfait,
                    'periodicite' => $periodicite,
                    'chauffeurs_max' => (int) $element['quantity'],
                    'mode' => 'stripe',
                    'fin_le' => $fin > 0 ? date('Y-m-d H:i:s', $fin) : null,
                ];
                if ($avant['mode'] !== 'stripe') {
                    $maj['debut_le'] = date('Y-m-d H:i:s');
                }
                $prevu = self::prevu($abonnement['schedule'] ?? null);
                $maj += [
                    'forfait_prevu' => $prevu['forfait'] ?? null,
                    'periodicite_prevue' => $prevu['periodicite'] ?? null,
                    'chauffeurs_prevus' => $prevu['chauffeurs'] ?? null,
                    'prevu_le' => $prevu['le'] ?? null,
                ];
            } elseif (in_array($statut, self::TERMINES, true) && $avant['mode'] === 'stripe') {
                // L'abonnement est terminé : l'accès s'arrête maintenant (lecture seule).
                $maj['fin_le'] = date('Y-m-d H:i:s', min(time(), $fin > 0 ? $fin : time()));
                $maj += ['forfait_prevu' => null, 'periodicite_prevue' => null, 'chauffeurs_prevus' => null, 'prevu_le' => null];
            }

            if ($ancien) {
                $maj = $due === false ? ['impaye_depuis' => null] : [];
            }
            if ($maj !== []) {
                $colonnes = implode(', ', array_map(static fn (string $c): string => "$c = ?", array_keys($maj)));
                $this->pdo->prepare("UPDATE abonnements SET $colonnes WHERE entreprise_id = ?")
                    ->execute([...array_values($maj), $entrepriseId]);
            }
            $apres = array_merge($avant, $maj);
            // Client désactivé pour impayé qui a tout réglé : réactivé sans attendre Prime Logistics.
            if ($regle && !empty($avant['desactive_le']) && $avant['desactive_motif'] === 'paiement') {
                $journal = $this->administration()->leverApresPaiement($entrepriseId);
            }
            $this->pdo->commit();
        } catch (\Throwable $erreur) {
            $this->pdo->rollBack();
            throw $erreur;
        }
        $this->prevenir($entrepriseId, $avant, $apres);
        if ($journal !== null) {
            $this->administration()->expedier($journal);
        }
    }

    private function administration(): Administration
    {
        return new Administration($this->pdo, ['id' => null, 'nom' => 'Stripe']);
    }

    /** Facture encore à régler chez Stripe. */
    private function factureDue(string $client): bool
    {
        foreach (['open', 'uncollectible'] as $statut) {
            foreach ($this->stripe->get('/v1/invoices', ['customer' => $client, 'status' => $statut, 'limit' => 10])['data'] ?? [] as $facture) {
                if ($statut !== 'open' || !$this->prelevementEnRoute((string) ($facture['id'] ?? ''))) {
                    return true;
                }
            }
        }

        return false;
    }

    /** Un prélèvement SEPA parti et pas encore confirmé par la banque n'est pas un impayé. */
    private function prelevementEnRoute(string $factureId): bool
    {
        try {
            $facture = $this->stripe->get('/v1/invoices/' . rawurlencode($factureId), ['expand' => ['payments.data.payment.payment_intent']]);
        } catch (StripeErreur) {
            return false; // Dans le doute, la facture reste due.
        }

        return in_array('processing', self::etatsPaiement($facture), true);
    }

    /** Une facture a été réglée depuis cette date (un paiement ancien ne réactive rien). */
    private function payeeDepuis(string $client, int $depuis): bool
    {
        foreach ($this->stripe->get('/v1/invoices', ['customer' => $client, 'status' => 'paid', 'limit' => 24])['data'] ?? [] as $facture) {
            if ((int) ($facture['total'] ?? 0) > 0 && (int) ($facture['status_transitions']['paid_at'] ?? 0) >= $depuis) {
                return true;
            }
        }

        return false;
    }

    /**
     * Le portail Stripe change le moyen par défaut du client ; l'abonnement garde le sien
     * tant qu'on ne le remplace pas.
     */
    public function adopterMoyen(string $client): void
    {
        $requete = $this->pdo->prepare('SELECT stripe_abonnement, stripe_statut FROM abonnements WHERE stripe_client = ?');
        $requete->execute([$client]);
        $ligne = $requete->fetch(\PDO::FETCH_ASSOC);
        if ($ligne === false || empty($ligne['stripe_abonnement']) || in_array((string) $ligne['stripe_statut'], self::TERMINES, true)) {
            return;
        }
        $moyen = $this->stripe->get('/v1/customers/' . rawurlencode($client))['invoice_settings']['default_payment_method'] ?? null;
        if (!is_string($moyen) || $moyen === '') {
            return;
        }
        $id = (string) $ligne['stripe_abonnement'];
        $this->stripe->post('/v1/subscriptions/' . rawurlencode($id), ['default_payment_method' => $moyen]);
        $this->synchroniser($id);
    }

    /** E-mails aux administrateurs, seulement sur un vrai changement. */
    private function prevenir(string $entrepriseId, array $avant, array $apres): void
    {
        $messages = [];
        $nom = CatalogueForfaits::nom((string) $apres['forfait']);
        if ($apres['mode'] === 'stripe' && ($avant['mode'] !== 'stripe' || $avant['forfait'] !== $apres['forfait']
            || $avant['periodicite'] !== $apres['periodicite'] || (int) $avant['chauffeurs_max'] !== (int) $apres['chauffeurs_max'])) {
            $messages[] = ['Votre forfait ' . $nom . ' est actif', $nom . ' est à vous.', 'Vos points, vos tournées et vos comptes restent en place.', [['Forfait', $nom], ['Chauffeurs', (string) $apres['chauffeurs_max']]]];
        }
        if (!empty($apres['forfait_prevu']) && ($avant['prevu_le'] ?? null) !== $apres['prevu_le']) {
            $messages[] = ['Changement de forfait programmé', 'Changement programmé.', 'Vous gardez votre forfait actuel jusqu’à cette date.', [['Nouveau forfait', CatalogueForfaits::nom((string) $apres['forfait_prevu'])], ['Chauffeurs', (string) $apres['chauffeurs_prevus']], ['À partir du', Courriels::date((string) $apres['prevu_le'])]]];
        }
        if (!empty($apres['resiliation_le']) && empty($avant['resiliation_le'])) {
            $messages[] = ['Votre abonnement est résilié', 'Résiliation enregistrée.', 'Votre accès reste ouvert jusqu’à la fin de la période payée.', [['Accès jusqu’au', Courriels::date((string) $apres['resiliation_le'])]]];
        }
        if (!empty($apres['impaye_depuis']) && empty($avant['impaye_depuis'])) {
            $messages[] = ['Votre paiement n’a pas abouti', 'Paiement à régler.', 'Changez de moyen de paiement dans les 7 jours, depuis « Factures et paiement » dans l’application.', [['Forfait', $nom]]];
        }
        if ($messages === []) {
            return;
        }
        $courriels = new Courriels($this->pdo);
        foreach ($courriels->admins($entrepriseId) as $admin) {
            foreach ($messages as [$sujet, $titre, $phrase, $lignes]) {
                $courriels->envoyer((string) $admin['email'], $sujet, $titre, $phrase, $lignes);
            }
        }
    }

    /** @return array{0: ?string, 1: ?string} */
    private static function depuisCle(string $cle): array
    {
        return preg_match('/^pl_(essentiel|pro|frais)_(mensuel|annuel)$/', $cle, $m) === 1 ? [$m[1], $m[2]] : [null, null];
    }

    private static function moyen(mixed $moyen): ?string
    {
        if (!is_array($moyen)) {
            return null;
        }
        if (($moyen['type'] ?? '') === 'sepa_debit') {
            return 'Prélèvement SEPA, compte finissant par ' . ($moyen['sepa_debit']['last4'] ?? '');
        }
        if (($moyen['type'] ?? '') === 'card') {
            return 'Carte ' . ucfirst((string) ($moyen['card']['brand'] ?? '')) . ' finissant par ' . ($moyen['card']['last4'] ?? '');
        }

        return null;
    }

    /** Phase future d'un échéancier actif, ou null. */
    private static function prevu(mixed $echeancier): ?array
    {
        if (!is_array($echeancier) || ($echeancier['status'] ?? '') !== 'active') {
            return null;
        }
        foreach ($echeancier['phases'] ?? [] as $phase) {
            if ((int) $phase['start_date'] > time()) {
                [$forfait, $periodicite] = self::depuisCle((string) ($phase['items'][0]['price']['lookup_key'] ?? ''));

                return $forfait === null ? null : [
                    'forfait' => $forfait,
                    'periodicite' => $periodicite,
                    'chauffeurs' => (int) $phase['items'][0]['quantity'],
                    'le' => date('Y-m-d H:i:s', (int) $phase['start_date']),
                ];
            }
        }

        return null;
    }
}
