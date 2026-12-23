<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Factures;

use PrimeLogistics\Services\LettreVoiturePdf;

require_once __DIR__ . '/../../Vendor/fpdf/fpdf.php';

/**
 * PDF d'une facture ou d'un avoir (maquette Facture, A4 : 794 px = 210 mm).
 * Les polices de la maquette ne sont pas embarquées : Helvetica.
 */
final class FacturePdf extends \FPDF
{
    private const GAUCHE = 17.0;
    private const LARGEUR = 176.0;
    private const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

    /** Le symbole est ajouté ici : « 1 000 », « 1 000 € » et « 1000 EUR » donnent le même pied de page. */
    public static function capital(string $saisi): string
    {
        return trim((string) preg_replace('/\s*(€|EUR|euros?)\s*$/iu', '', trim($saisi))) . ' €';
    }

    /** @param array<string, mixed> $facture ligne de la table factures */
    public static function generer(array $facture): string
    {
        $pdf = new self('P', 'mm', 'A4');
        $pdf->SetMargins(self::GAUCHE, 16, self::GAUCHE);
        $pdf->SetAutoPageBreak(true, 14);
        $pdf->SetTitle(self::t(($facture['type'] === 'avoir' ? 'Avoir ' : 'Facture ') . $facture['numero']));
        $pdf->SetAuthor('Prime Logistics');
        $pdf->AddPage();
        $pdf->construire($facture, json_decode((string) $facture['donnees'], true) ?: []);

        return $pdf->Output('S');
    }

    private static function t(?string $texte): string
    {
        // « € » existe en Windows-1252 (0x80) : on le protège de la translittération.
        return str_replace('EUR_SIGNE', chr(128), LettreVoiturePdf::t(str_replace('€', 'EUR_SIGNE', (string) $texte)));
    }

    private static function euros(int $centimes): string
    {
        return number_format($centimes / 100, 2, ',', ' ') . ' €';
    }

    private static function date(?string $valeur): string
    {
        if ($valeur === null || $valeur === '') {
            return '';
        }
        $d = new \DateTimeImmutable($valeur);
        $jour = (int) $d->format('j');

        return ($jour === 1 ? '1er' : (string) $jour) . ' ' . self::MOIS[(int) $d->format('n') - 1] . ' ' . $d->format('Y');
    }

    private function encre(bool $gris = false): void
    {
        $gris ? $this->SetTextColor(74, 79, 85) : $this->SetTextColor(20, 20, 20);
    }

    private function regle(float $y, float $epaisseur = 0.4, bool $claire = false): void
    {
        $claire ? $this->SetDrawColor(201, 205, 210) : $this->SetDrawColor(20, 20, 20);
        $this->SetLineWidth($epaisseur);
        $this->Line(self::GAUCHE, $y, self::GAUCHE + self::LARGEUR, $y);
    }

    private function texte(float $x, float $y, float $largeur, string $valeur, int $taille, string $style = '', string $alignement = 'L', bool $gris = false): void
    {
        $this->SetFont('Helvetica', $style, $taille);
        $this->encre($gris);
        $this->SetXY($x, $y);
        $this->Cell($largeur, $taille * 0.45, self::t($valeur), 0, 0, $alignement);
    }

    /** @param array<string, mixed> $facture @param array<string, mixed> $donnees */
    private function construire(array $facture, array $donnees): void
    {
        $avoir = $facture['type'] === 'avoir';
        $vendeur = (array) ($donnees['vendeur'] ?? []);
        $client = (array) ($donnees['client'] ?? []);
        $droite = self::GAUCHE + self::LARGEUR - 80;

        $logo = __DIR__ . '/../../../public/assets/brand/prime-logo-email.png';
        if (is_file($logo)) {
            $this->Image($logo, self::GAUCHE, 15, 40);
        }
        $this->texte($droite, 17, 80, ($avoir ? 'Avoir n° ' : 'Facture n° ') . $facture['numero'], 11, 'B', 'R');
        $this->texte($droite, 23, 80, 'Émis' . ($avoir ? '' : 'e') . ' le ' . self::date((string) $facture['emise_le']), 11, '', 'R', true);

        $moyen = str_starts_with((string) ($donnees['moyen'] ?? ''), 'Carte') ? 'carte bancaire' : 'prélèvement SEPA';
        $phrase = match (true) {
            $avoir => 'TTC, remboursés sur la facture ' . ($donnees['origine'] ?? ''),
            $facture['statut'] === 'payee' => 'TTC, payés le ' . self::date((string) $facture['payee_le']) . ' par ' . $moyen,
            $facture['statut'] === 'echec' => 'TTC, paiement par ' . $moyen . ' en échec',
            default => 'TTC, en cours de prélèvement',
        };
        $this->texte(self::GAUCHE, 40, self::LARGEUR, self::euros((int) $facture['total_ttc']), 46);
        $this->texte(self::GAUCHE, 58, self::LARGEUR, $phrase, 12, '', 'L', true);

        $this->regle(72);
        $siret = trim(chunk_split((string) ($vendeur['siret'] ?? ''), 3, ' '));
        $blocVendeur = array_filter([
            (string) ($vendeur['adresse'] ?? ''),
            $siret !== '' ? 'SIRET ' . preg_replace('/(\d{3}) (\d{3}) (\d{3}) (\d{3}) (\d{2})/', '$1 $2 $3 $4$5', $siret) : '',
            implode(', ', array_filter([
                !empty($vendeur['rcs_ville']) ? 'RCS ' . $vendeur['rcs_ville'] : '',
                !empty($vendeur['capital']) ? 'capital de ' . self::capital((string) $vendeur['capital']) : '',
            ])),
            !empty($vendeur['tva_intra']) ? 'TVA ' . $vendeur['tva_intra'] : '',
            (string) ($vendeur['email'] ?? ''),
        ]);
        $blocClient = array_filter([
            (string) ($client['adresse'] ?? ''),
            !empty($client['siren']) ? 'SIREN ' . trim(chunk_split((string) $client['siren'], 3, ' ')) : '',
            !empty($client['tva']) ? 'TVA ' . $client['tva'] : '',
            (string) ($client['email'] ?? ''),
        ]);
        $bas = 76.0;
        foreach ([
            [self::GAUCHE, implode(', ', array_filter([(string) ($vendeur['raison_sociale'] ?? ''), (string) ($vendeur['forme'] ?? '')])), $blocVendeur],
            [self::GAUCHE + 93, (string) ($client['nom'] ?? ''), $blocClient],
        ] as [$x, $titre, $lignes]) {
            $this->texte($x, 76, 83, $titre, 11, 'B');
            $this->SetXY($x, 82);
            $this->SetFont('Helvetica', '', 11);
            $this->encre();
            foreach ($lignes as $ligne) {
                $this->SetX($x);
                $this->MultiCell(83, 5.6, self::t($ligne));
            }
            $bas = max($bas, $this->GetY());
        }

        $y = $bas + 14;
        $this->texte(self::GAUCHE, $y, 90, 'Désignation', 11, 'B');
        $this->texte(self::GAUCHE + 90, $y, 26, 'Quantité', 11, 'B', 'R');
        $this->texte(self::GAUCHE + 116, $y, 28, 'Prix HT', 11, 'B', 'R');
        $this->texte(self::GAUCHE + 144, $y, 32, 'Total HT', 11, 'B', 'R');
        $y += 8;
        $this->regle($y);
        foreach ((array) ($donnees['lignes'] ?? []) as $ligne) {
            if ($y > 245) {
                $this->AddPage();
                $y = 16;
            }
            $this->SetXY(self::GAUCHE, $y + 3);
            $this->SetFont('Helvetica', 'B', 11);
            $this->encre();
            $this->MultiCell(90, 5.4, self::t((string) $ligne['designation']));
            if (!empty($ligne['debut']) && !empty($ligne['fin'])) {
                $this->SetFont('Helvetica', '', 10);
                $this->encre(true);
                $this->SetX(self::GAUCHE);
                $this->MultiCell(90, 5, self::t('du ' . self::date($ligne['debut']) . ' au ' . self::date($ligne['fin'])));
            }
            $suite = $this->GetY();
            $this->texte(self::GAUCHE + 90, $y + 3.4, 26, (string) $ligne['quantite'], 11, '', 'R');
            $this->texte(self::GAUCHE + 116, $y + 3.4, 28, self::euros((int) $ligne['unitaire']), 11, '', 'R');
            $this->texte(self::GAUCHE + 144, $y + 3.4, 32, self::euros((int) $ligne['total']), 11, '', 'R');
            $y = $suite + 3;
            $this->regle($y, 0.25, true);
        }

        if ($y > 225) {
            $this->AddPage();
            $y = 16;
        }
        $x = self::GAUCHE + self::LARGEUR - 80;
        $taux = (float) $facture['tva_taux'];
        $y += 6;
        foreach ([
            ['Total HT', self::euros((int) $facture['total_ht'])],
            [$taux > 0 ? 'TVA ' . rtrim(rtrim(number_format($taux, 2, ',', ''), '0'), ',') . ' %' : 'TVA', self::euros((int) $facture['total_tva'])],
        ] as [$libelle, $montant]) {
            $this->texte($x, $y, 40, $libelle, 11);
            $this->texte($x + 40, $y, 40, $montant, 11, '', 'R');
            $y += 8;
        }
        $this->SetDrawColor(20, 20, 20);
        $this->SetLineWidth(0.4);
        $this->Line($x, $y, $x + 80, $y);
        $this->texte($x, $y + 3, 40, 'Total TTC', 13, 'B');
        $this->texte($x + 40, $y + 3, 40, self::euros((int) $facture['total_ttc']), 13, 'B', 'R');

        $pied = $avoir ? 'Avoir sur la facture ' . ($donnees['origine'] ?? '') . '.' : ($facture['statut'] === 'payee' ? 'Facture payée.' : 'Paiement ' . ($facture['statut'] === 'echec' ? 'en échec.' : 'en cours.'));
        // Un avoir ne réclame aucun paiement : ni escompte, ni pénalités, ni indemnité.
        if (!$avoir) {
            $pied .= ' Pas d’escompte pour paiement anticipé. En cas de retard : pénalités au taux de '
                . (!empty($vendeur['penalites_taux']) ? $vendeur['penalites_taux'] : 'prévu aux conditions générales')
                . ' et indemnité forfaitaire de 40 € pour frais de recouvrement.';
        }
        if ($taux <= 0) {
            $pied .= ' TVA non applicable, art. 293 B du CGI.';
        }
        if (!empty($donnees['cgv'])) {
            $pied .= "\nConditions générales : " . preg_replace('#^https?://#', '', (string) $donnees['cgv']) . '.';
        }
        $this->SetAutoPageBreak(false);
        $this->regle(262, 0.25, true);
        $this->SetXY(self::GAUCHE, 266);
        $this->SetFont('Helvetica', '', 9);
        $this->encre(true);
        $this->MultiCell(self::LARGEUR, 4.6, self::t($pied));
    }
}
