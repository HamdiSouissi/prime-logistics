<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Factures;

use PrimeLogistics\Config;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Stripe\AbonnementStripe;

/**
 * Nos factures : une seule par paiement, numérotées en continu par année, jamais supprimées
 * ni renumérotées (conservation 10 ans). Les montants viennent de Stripe, rien n'est recalculé.
 */
final class Facturation
{
    public function __construct(private readonly \PDO $pdo, private readonly AbonnementStripe $abonnements)
    {
    }

    private static function uuid(): string
    {
        $octets = random_bytes(16);
        $octets[6] = chr((ord($octets[6]) & 0x0f) | 0x40);
        $octets[8] = chr((ord($octets[8]) & 0x3f) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($octets), 4));
    }

    /** Numéro suivant ; à appeler dans une transaction (la ligne du compteur reste verrouillée). */
    private function numero(string $type): string
    {
        $annee = (int) date('Y');
        // Une seule instruction : le verrou exclusif est pris d'emblée, sans interblocage entre créations simultanées.
        $this->pdo->prepare('INSERT INTO factures_compteurs (type, annee, dernier) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE dernier = dernier + 1')
            ->execute([$type, $annee]);
        $lecture = $this->pdo->prepare('SELECT dernier FROM factures_compteurs WHERE type = ? AND annee = ?');
        $lecture->execute([$type, $annee]);

        return sprintf('%s-%d-%04d', $type === 'avoir' ? 'PL-AV' : 'PL', $annee, (int) $lecture->fetchColumn());
    }

    /**
     * Crée notre facture pour une facture Stripe finalisée, ou met son état à jour.
     * Sans effet si le montant est nul.
     */
    public function depuisStripe(string $factureStripeId): void
    {
        // L'état se déduit de la facture relue, jamais du type d'événement : ils arrivent dans le désordre.
        $stripe = $this->abonnements->stripe->get('/v1/invoices/' . rawurlencode($factureStripeId), ['expand' => ['payments.data.payment.payment_intent']]);
        $statut = self::statut($stripe);
        $payeeLe = !empty($stripe['status_transitions']['paid_at']) ? date('Y-m-d H:i:s', (int) $stripe['status_transitions']['paid_at']) : null;

        $existante = $this->pdo->prepare('SELECT id, statut FROM factures WHERE stripe_facture = ?');
        $existante->execute([$factureStripeId]);
        $ligne = $existante->fetch(\PDO::FETCH_ASSOC);
        if ($ligne !== false) {
            if ($ligne['statut'] !== 'payee') {
                $this->pdo->prepare('UPDATE factures SET statut = ?, payee_le = ? WHERE id = ?')->execute([$statut, $payeeLe, $ligne['id']]);
            }

            return;
        }
        $ttc = (int) ($stripe['total'] ?? 0);
        if ($ttc <= 0 || !in_array($stripe['status'] ?? '', ['open', 'paid', 'uncollectible'], true)) {
            return;
        }
        $client = $this->pdo->prepare(
            'SELECT a.entreprise_id, a.moyen_paiement, e.nom, e.adresse_siege, e.siren, e.tva_intra, e.email_facturation
             FROM abonnements a JOIN entreprises e ON e.id = a.entreprise_id WHERE a.stripe_client = ?'
        );
        $client->execute([(string) $stripe['customer']]);
        $entreprise = $client->fetch(\PDO::FETCH_ASSOC);
        if ($entreprise === false) {
            return;
        }
        $ht = (int) ($stripe['total_excluding_tax'] ?? 0);
        $tva = 0;
        foreach ($stripe['total_taxes'] ?? [] as $taxe) {
            $tva += (int) $taxe['amount'];
        }
        if ($ht + $tva !== $ttc) {
            error_log("Facture Stripe $factureStripeId : HT + TVA différent du TTC, facture non émise.");
            $this->alerter('Une facture n’a pas été émise', $factureStripeId . ' : HT + TVA diffère du TTC.');

            return;
        }

        $lignes = $stripe['lines']['data'] ?? [];
        if (!empty($stripe['lines']['has_more'])) {
            $lignes = $this->abonnements->stripe->get('/v1/invoices/' . rawurlencode($factureStripeId) . '/lines', ['limit' => 100])['data'];
        }
        $detail = [];
        $debut = null;
        $fin = null;
        foreach ($lignes as $element) {
            $montant = (int) $element['amount'];
            $quantite = max(1, (int) ($element['quantity'] ?? 1));
            $d = (int) ($element['period']['start'] ?? 0);
            $f = (int) ($element['period']['end'] ?? 0);
            $debut = $debut === null ? $d : min($debut, $d);
            $fin = max((int) $fin, $f);
            $detail[] = [
                // Stripe répète la quantité et le prix (« 3 × Nom (à €55.00 / mois) ») : les colonnes les donnent déjà.
                // Les autres libellés (prorata d'un changement de forfait) restent tels quels.
                'designation' => preg_replace('/^\d+\s*×\s*(.+?)\s*\((?:à|at)\s[^()]*\/[^()]*\)$/u', '$1', (string) ($element['description'] ?? 'Prime Logistics')),
                'debut' => $d > 0 ? date('Y-m-d', $d) : null,
                'fin' => $f > 0 ? date('Y-m-d', $f) : null,
                'quantite' => $quantite,
                'unitaire' => (int) round($montant / $quantite),
                'total' => $montant,
            ];
        }
        // Remises appliquées par Stripe : une ligne à part.
        $remise = 0;
        foreach ($stripe['total_discount_amounts'] ?? [] as $reduction) {
            $remise += (int) $reduction['amount'];
        }
        if ($remise > 0) {
            $detail[] = ['designation' => 'Remise', 'debut' => null, 'fin' => null, 'quantite' => 1, 'unitaire' => -$remise, 'total' => -$remise];
        }

        $config = (array) Config::get('facturation', []);
        $vendeur = array_intersect_key($config, array_flip(['raison_sociale', 'forme', 'adresse', 'siret', 'tva_intra', 'email', 'capital', 'rcs_ville', 'penalites_taux']));
        $donnees = [
            'vendeur' => $vendeur,
            'client' => [
                'nom' => $entreprise['nom'], 'adresse' => $entreprise['adresse_siege'], 'siren' => $entreprise['siren'],
                'tva' => $entreprise['tva_intra'], 'email' => $entreprise['email_facturation'],
            ],
            'lignes' => $detail,
            'moyen' => $entreprise['moyen_paiement'],
            'cgv' => (string) (Config::get('legal', [])['cgv'] ?? ''),
        ];

        $id = self::uuid();
        $this->pdo->beginTransaction();
        try {
            $existante->execute([$factureStripeId]);
            if ($existante->fetch() !== false) {
                $this->pdo->rollBack();

                return;
            }
            $this->pdo->prepare(
                "INSERT INTO factures (id, entreprise_id, numero, type, stripe_facture, emise_le, periode_debut, periode_fin,
                    total_ht, tva_taux, total_tva, total_ttc, statut, payee_le, donnees)
                 VALUES (?, ?, ?, 'facture', ?, NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([
                $id, $entreprise['entreprise_id'], $this->numero('facture'), $factureStripeId,
                $debut ? date('Y-m-d', $debut) : null, $fin ? date('Y-m-d', $fin) : null,
                $ht, (float) ($config['tva_taux'] ?? 20), $tva, $ttc, $statut, $payeeLe,
                json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
            $this->pdo->commit();
        } catch (\Throwable $erreur) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $erreur; // Numéro doublé ou base en cause : Stripe renverra l'événement.
        }
        $this->envoyer($id);
    }

    /** @param array<string, mixed> $facture Facture Stripe, paiements développés. */
    private static function statut(array $facture): string
    {
        $etat = (string) ($facture['status'] ?? '');
        if ($etat === 'paid') {
            return 'payee';
        }
        if ($etat === 'void') {
            return 'annulee';
        }
        if ($etat === 'uncollectible') {
            return 'echec';
        }
        $intentions = [];
        foreach ($facture['payments']['data'] ?? [] as $paiement) {
            $intentions[] = (string) ($paiement['payment']['payment_intent']['status'] ?? '');
        }
        if (in_array('processing', $intentions, true) || empty($facture['attempted'])) {
            return 'en_cours';
        }

        return array_intersect($intentions, ['requires_payment_method', 'requires_action', 'canceled']) !== [] ? 'echec' : 'en_cours';
    }

    /** Avoir lié à la facture d'origine, pour la part remboursée pas encore couverte. */
    public function remboursement(string $paiementId, int $totalRembourse): void
    {
        $paiements = $this->abonnements->stripe->get('/v1/invoice_payments', [
            'payment' => ['type' => 'payment_intent', 'payment_intent' => $paiementId],
            'limit' => 1,
        ]);
        $factureStripe = (string) ($paiements['data'][0]['invoice'] ?? '');
        if ($factureStripe === '') {
            return;
        }
        $this->pdo->beginTransaction();
        try {
            $requete = $this->pdo->prepare('SELECT * FROM factures WHERE stripe_facture = ? FOR UPDATE');
            $requete->execute([$factureStripe]);
            $origine = $requete->fetch(\PDO::FETCH_ASSOC);
            if ($origine === false) {
                $this->pdo->rollBack();
                throw new \RuntimeException('Facture d’origine pas encore émise.');
            }
            $deja = $this->pdo->prepare("SELECT COALESCE(SUM(total_ttc), 0) FROM factures WHERE facture_origine_id = ? AND type = 'avoir'");
            $deja->execute([$origine['id']]);
            $ttc = min($totalRembourse, (int) $origine['total_ttc']) - (int) $deja->fetchColumn();
            if ($ttc <= 0) {
                $this->pdo->commit();

                return;
            }
            // Remboursement partiel : la ventilation suit le taux de la facture d'origine.
            $ht = $ttc === (int) $origine['total_ttc'] ? (int) $origine['total_ht'] : (int) round($ttc * 100 / (100 + (float) $origine['tva_taux']));
            $donnees = json_decode((string) $origine['donnees'], true) ?: [];
            $donnees['origine'] = $origine['numero'];
            $donnees['lignes'] = [['designation' => 'Remboursement de la facture ' . $origine['numero'], 'debut' => null, 'fin' => null, 'quantite' => 1, 'unitaire' => $ht, 'total' => $ht]];
            $id = self::uuid();
            $this->pdo->prepare(
                "INSERT INTO factures (id, entreprise_id, numero, type, facture_origine_id, emise_le, total_ht, tva_taux, total_tva, total_ttc, statut, payee_le, donnees)
                 VALUES (?, ?, ?, 'avoir', ?, NOW(), ?, ?, ?, ?, 'payee', NOW(), ?)"
            )->execute([
                $id, $origine['entreprise_id'], $this->numero('avoir'), $origine['id'], $ht, $origine['tva_taux'], $ttc - $ht, $ttc,
                json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
            $this->pdo->commit();
        } catch (\Throwable $erreur) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $erreur;
        }
        $this->envoyer($id);
    }

    /** Envoie le PDF. Un échec ne bloque rien : le script quotidien réessaie. */
    public function envoyer(string $id): bool
    {
        try {
            $requete = $this->pdo->prepare('SELECT * FROM factures WHERE id = ?');
            $requete->execute([$id]);
            $facture = $requete->fetch(\PDO::FETCH_ASSOC);
            if ($facture === false || $facture['entreprise_id'] === null) {
                return false;
            }
            $courriels = new Courriels($this->pdo);
            $adresse = $this->pdo->prepare('SELECT email_facturation FROM entreprises WHERE id = ?');
            $adresse->execute([$facture['entreprise_id']]);
            $destinataire = (string) ($adresse->fetchColumn() ?: '');
            if ($destinataire === '') {
                $destinataire = (string) ($courriels->admins((string) $facture['entreprise_id'])[0]['email'] ?? '');
            }
            if ($destinataire === '') {
                return false;
            }
            $nom = $facture['type'] === 'avoir' ? 'Avoir' : 'Facture';
            $parti = $courriels->envoyer(
                $destinataire,
                $nom . ' ' . $facture['numero'],
                'Votre ' . mb_strtolower($nom) . ' ' . $facture['numero'] . '.',
                'Le document est joint à cet e-mail et reste disponible dans l’application.',
                [['Montant TTC', number_format($facture['total_ttc'] / 100, 2, ',', ' ') . ' €']],
                'Ouvrir Prime Logistics',
                null,
                '',
                [['nom' => $facture['numero'] . '.pdf', 'type' => 'application/pdf', 'contenu' => FacturePdf::generer($facture)]]
            );
            if ($parti) {
                $this->pdo->prepare('UPDATE factures SET envoyee_le = NOW() WHERE id = ?')->execute([$id]);
            }

            return $parti;
        } catch (\Throwable $erreur) {
            error_log('Facture non envoyée : ' . $erreur->getMessage());

            return false;
        }
    }

    private function alerter(string $sujet, string $detail): void
    {
        $adresse = (string) (Config::get('mail', [])['alerte_proprietaire'] ?? '');
        if ($adresse !== '') {
            (new Courriels($this->pdo))->envoyer($adresse, $sujet, $sujet . '.', $detail);
        }
    }
}
