<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

require_once __DIR__ . '/../Vendor/fpdf/fpdf.php';

/**
 * V1.6 — PDF de la lettre de voiture, fait par le serveur (FPDF 1.86, src/Vendor/fpdf).
 * Présentation « liasse de transport » : formulaire à cases numérotées, imprimé en bleu,
 * comme les lettres de voiture papier. A4 portrait, marges 12 mm, texte 9 pt minimum.
 * Page 1 : la lettre. Tournée : pages suivantes = état récapitulatif (une ligne n'est jamais coupée).
 * Les textes sont convertis en Windows-1252 avec translittération : aucun caractère ne fait échouer le PDF.
 */
final class LettreVoiturePdf extends \FPDF
{
    private const MARGE = 12.0;
    private const BAS = 282.0;
    // Encre bleue de la liasse, bleu pâle des bandeaux, noir pour les valeurs saisies.
    private const BLEU = [0, 82, 160];
    private const PALE = [226, 236, 248];
    private const TRAIT = [0, 82, 160];
    private const NOIR = [20, 24, 32];
    private const GRIS = [95, 110, 130];

    /** @param array{0: int, 1: int, 2: int} $c */
    private function remplir(array $c): void { $this->SetFillColor($c[0], $c[1], $c[2]); }

    /** @param array{0: int, 1: int, 2: int} $c */
    private function trait(array $c): void { $this->SetDrawColor($c[0], $c[1], $c[2]); }

    /** @param array{0: int, 1: int, 2: int} $c */
    private function encre(array $c): void { $this->SetTextColor($c[0], $c[1], $c[2]); }

    /** @var array<string, mixed> */
    private array $lettre = [];
    private bool $recap = false;
    private string $numero = '';
    private bool $remplacee = false;
    private float $angle = 0.0;

    /** @param array<string, mixed> $lettre résultat de LettreVoitureService::lettre() */
    public static function generer(array $lettre): string
    {
        $pdf = new self('P', 'mm', 'A4');
        $pdf->lettre = $lettre;
        $pdf->numero = (string) ($lettre['numero'] ?? '');
        $pdf->remplacee = ($lettre['statut'] ?? '') === 'remplacee';
        $pdf->SetMargins(self::MARGE, self::MARGE, self::MARGE);
        $pdf->SetAutoPageBreak(false);
        $pdf->AliasNbPages('{nb}');
        $pdf->SetTitle(self::t('Lettre de voiture ' . $pdf->numero));
        $pdf->SetAuthor('Prime Logistics');
        $pdf->construire();

        return $pdf->Output('S');
    }

    /** Texte UTF-8 → Windows-1252, sans jamais échouer. */
    public static function t(?string $texte): string
    {
        $texte = (string) $texte;
        $texte = strtr($texte, ["\u{2019}" => "'", "\u{2018}" => "'", "\u{202F}" => ' ', "\u{00A0}" => ' ', "\u{2192}" => '->', "\u{2022}" => '-']);
        $converti = function_exists('iconv') ? @iconv('UTF-8', 'Windows-1252//TRANSLIT//IGNORE', $texte) : false;
        if ($converti === false || $converti === '') {
            $converti = function_exists('mb_convert_encoding')
                ? (string) @mb_convert_encoding($texte, 'Windows-1252', 'UTF-8')
                : preg_replace('/[^\x20-\x7E]/', '?', $texte);
        }

        return (string) $converti;
    }

    // ------------------------------------------------------------------ Rotation (filigrane)

    private function rotation(float $angle, float $x, float $y): void
    {
        if ($this->angle !== 0.0) {
            $this->_out('Q');
        }
        $this->angle = $angle;
        if ($angle !== 0.0) {
            $a = $angle * M_PI / 180;
            $c = cos($a);
            $s = sin($a);
            $cx = $x * $this->k;
            $cy = ($this->h - $y) * $this->k;
            $this->_out(sprintf('q %.5F %.5F %.5F %.5F %.2F %.2F cm 1 0 0 1 %.2F %.2F cm', $c, $s, -$s, $c, $cx, $cy, -$cx, -$cy));
        }
    }

    public function Header(): void
    {
        // Trous d'entraînement de la liasse, très discrets.
        $this->remplir([236, 240, 246]);
        for ($y = 20.0; $y < 285; $y += 25.4) {
            $this->Circle(5.5, $y, 1.6);
            $this->Circle(204.5, $y, 1.6);
        }
        if ($this->remplacee) {
            $this->SetFont('Helvetica', 'B', 60);
            $this->SetTextColor(205, 215, 230);
            $this->rotation(45, 105, 150);
            $this->Text(45, 160, self::t('REMPLACÉE'));
            $this->rotation(0, 0, 0);
            $this->SetTextColor(0, 0, 0);
        }
        if ($this->recap && $this->PageNo() > 1) {
            $this->SetY(self::MARGE);
            $this->enteteRecap();
        }
    }

    /** Petit disque plein (trou de la liasse). */
    private function Circle(float $x, float $y, float $r): void
    {
        $k = $this->k;
        $h = $this->h;
        $kappa = 0.5523 * $r;
        $pts = [
            [$x + $r, $y], [$x + $r, $y + $kappa, $x + $kappa, $y + $r, $x, $y + $r],
            [$x - $kappa, $y + $r, $x - $r, $y + $kappa, $x - $r, $y],
            [$x - $r, $y - $kappa, $x - $kappa, $y - $r, $x, $y - $r],
            [$x + $kappa, $y - $r, $x + $r, $y - $kappa, $x + $r, $y],
        ];
        $op = sprintf('%.2F %.2F m ', $pts[0][0] * $k, ($h - $pts[0][1]) * $k);
        for ($i = 1; $i < 5; $i++) {
            $p = $pts[$i];
            $op .= sprintf('%.2F %.2F %.2F %.2F %.2F %.2F c ', $p[0] * $k, ($h - $p[1]) * $k, $p[2] * $k, ($h - $p[3]) * $k, $p[4] * $k, ($h - $p[5]) * $k);
        }
        $this->_out($op . 'f');
    }

    public function Footer(): void
    {
        $this->SetY(-9);
        $this->SetFont('Helvetica', '', 9);
        $this->encre(self::BLEU);
        $this->Cell(70, 5, self::t($this->numero), 0, 0, 'L');
        $this->Cell(46, 5, self::t('Page ' . $this->PageNo() . '/{nb}'), 0, 0, 'C');
        $this->Cell(70, 5, self::t('Généré avec Prime Logistics'), 0, 0, 'R');
        $this->SetTextColor(20, 24, 32);
    }

    // ------------------------------------------------------------------ Outils de mise en page

    /** @return list<string> lignes issues d'un retour à la ligne par mots, selon la largeur utile. */
    private function lignes(string $texte, float $largeur): array
    {
        $texte = self::t($texte);
        $sortie = [];
        foreach (preg_split('/\R/', $texte) ?: [''] as $paragraphe) {
            $ligne = '';
            foreach (preg_split('/\s+/', trim($paragraphe)) ?: [] as $mot) {
                $essai = $ligne === '' ? $mot : $ligne . ' ' . $mot;
                if ($this->GetStringWidth($essai) <= $largeur) {
                    $ligne = $essai;
                    continue;
                }
                if ($ligne !== '') {
                    $sortie[] = $ligne;
                }
                // Mot plus long que la cellule : découpé caractère par caractère.
                while ($this->GetStringWidth($mot) > $largeur && strlen($mot) > 1) {
                    $n = strlen($mot);
                    while ($n > 1 && $this->GetStringWidth(substr($mot, 0, $n)) > $largeur) {
                        $n--;
                    }
                    $sortie[] = substr($mot, 0, $n);
                    $mot = substr($mot, $n);
                }
                $ligne = $mot;
            }
            $sortie[] = $ligne;
        }

        return $sortie === [] ? [''] : $sortie;
    }

    private static function date(?string $iso): string
    {
        $ts = $iso !== null && $iso !== '' ? strtotime($iso) : false;

        return $ts === false ? '-' : date('d/m/Y', $ts);
    }

    private static function heure(?string $iso): string
    {
        $ts = $iso !== null && $iso !== '' ? strtotime($iso) : false;

        return $ts === false ? '-' : date('H:i', $ts);
    }

    private static function valeur(mixed $v, string $defaut = '-'): string
    {
        $s = is_scalar($v) ? trim((string) $v) : '';

        return $s === '' ? $defaut : $s;
    }

    /**
     * Hauteur d'une case : bandeau 6,5 mm + lignes « libellé : valeur » + marge.
     *
     * @param list<array{0: string, 1: string}> $champs
     */
    private function hauteurCase(float $w, array $champs): float
    {
        $this->SetFont('Helvetica', '', 9);
        $n = 0;
        foreach ($champs as [$lib, $val]) {
            $n += count($this->lignes($lib . ' : ' . $val, $w - 5));
        }

        return 6.5 + $n * 4.4 + 3;
    }

    /**
     * Case de formulaire : cadre bleu, bandeau pâle avec pastille numérotée, lignes libellé / valeur.
     *
     * @param list<array{0: string, 1: string}> $champs
     */
    private function caseForm(float $x, float $y, float $w, float $h, string $num, string $titre, array $champs): void
    {
        $this->trait(self::TRAIT);
        $this->SetLineWidth(0.3);
        $this->Rect($x, $y, $w, $h);
        $this->remplir(self::PALE);
        $this->Rect($x, $y, $w, 6.5, 'DF');
        $this->bandeau($x, $y, $num, $titre);
        $this->SetFont('Helvetica', '', 9);
        $cy = $y + 7.5;
        foreach ($champs as [$lib, $val]) {
            $debut = self::t($lib . ' : ');
            $lignes = $this->lignes($lib . ' : ' . $val, $w - 5);
            foreach ($lignes as $j => $l) {
                if ($j === 0 && str_starts_with($l, $debut)) {
                    $this->encre(self::GRIS);
                    $this->Text($x + 2.5, $cy + 3.4, $debut);
                    $this->encre(self::NOIR);
                    $this->Text($x + 2.5 + $this->GetStringWidth($debut), $cy + 3.4, substr($l, strlen($debut)));
                } else {
                    $this->encre(self::NOIR);
                    $this->Text($x + 2.5, $cy + 3.4, $l);
                }
                $cy += 4.4;
            }
        }
    }

    /** Pastille numérotée + titre en capitales bleues. */
    private function bandeau(float $x, float $y, string $num, string $titre): void
    {
        $this->remplir(self::BLEU);
        $this->Rect($x, $y, 6.5, 6.5, 'F');
        $this->SetFont('Helvetica', 'B', 9);
        $this->SetTextColor(255, 255, 255);
        $this->Text($x + 3.25 - $this->GetStringWidth($num) / 2, $y + 4.6, $num);
        $this->encre(self::BLEU);
        $this->Text($x + 8.5, $y + 4.6, self::t(mb_strtoupper($titre)));
        $this->encre(self::NOIR);
    }

    // ------------------------------------------------------------------ Contenu

    private function construire(): void
    {
        $d = $this->lettre['donnees'] ?? [];
        $this->AddPage();
        $largeur = 210 - 2 * self::MARGE;
        $demi = ($largeur - 3) / 2;
        $x2 = self::MARGE + $demi + 3;
        $y = self::MARGE;
        $dest = $d['destinataires'] ?? [];
        $point = ($d['type'] ?? 'tournee') === 'point';

        // En-tête : titre à gauche, numéro et dates dans une case à droite.
        $hEnt = 24.0;
        $wTitre = 108.0;
        $this->remplir(self::BLEU);
        $this->Rect(self::MARGE, $y, $wTitre, $hEnt, 'F');
        $this->SetTextColor(255, 255, 255);
        $this->SetFont('Helvetica', 'B', 19);
        $this->Text(self::MARGE + 4, $y + 10.5, self::t('LETTRE DE VOITURE'));
        $this->SetFont('Helvetica', '', 9);
        $this->Text(self::MARGE + 4, $y + 17.5, self::t('Transport routier intérieur de marchandises'));
        $this->encre(self::NOIR);
        $prise = $d['prise_en_charge'] ?? [];
        $wNum = $largeur - $wTitre - 3;
        $this->trait(self::TRAIT);
        $this->SetLineWidth(0.3);
        $this->Rect(self::MARGE + $wTitre + 3, $y, $wNum, $hEnt);
        $this->remplir(self::PALE);
        $this->Rect(self::MARGE + $wTitre + 3, $y, $wNum, 6.5, 'DF');
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::BLEU);
        $this->Text(self::MARGE + $wTitre + 5.5, $y + 4.6, self::t('N° DE LETTRE'));
        $this->SetFont('Helvetica', 'B', 11);
        $this->encre(self::NOIR);
        $this->Text(self::MARGE + $wTitre + 5.5, $y + 12.5, self::t($this->numero));
        $this->SetFont('Helvetica', '', 9);
        $this->Text(self::MARGE + $wTitre + 5.5, $y + 17.2, self::t('Établie le ' . self::date($d['date_etablissement'] ?? null) . ' à ' . self::heure($d['date_etablissement'] ?? null)));
        $this->Text(self::MARGE + $wTitre + 5.5, $y + 21.4, self::t('Prise en charge ' . self::date($prise['at'] ?? null) . ' ' . self::heure($prise['at'] ?? null) . (!empty($prise['prevue']) ? ' (prévue)' : '')));
        $y += $hEnt + 3;

        // 1 Transporteur | 2 Expéditeur
        $t = $d['transporteur'] ?? [];
        $adresseT = trim(self::valeur($t['adresse'] ?? null, '') . ' ' . self::valeur($t['cp'] ?? null, '') . ' ' . self::valeur($t['ville'] ?? null, ''));
        $ident = !empty($t['siren']) ? 'SIREN ' . $t['siren'] : (!empty($t['tva']) ? 'TVA ' . $t['tva'] : '-');
        $champsT = [
            ['Nom', self::valeur($t['nom'] ?? null)], ['Adresse', $adresseT !== '' ? $adresseT : '-'],
            ['Identifiant', $ident], ['Licence', self::valeur($t['licence'] ?? null)], ['Téléphone', self::valeur($t['telephone'] ?? null)],
        ];
        $e = $d['expediteur'] ?? [];
        $champsE = [['Nom', self::valeur($e['nom'] ?? null)], ['Chargement', self::valeur($e['adresse_chargement'] ?? null)]];
        $h = max($this->hauteurCase($demi, $champsT), $this->hauteurCase($demi, $champsE));
        $this->caseForm(self::MARGE, $y, $demi, $h, '1', 'Transporteur', $champsT);
        $this->caseForm($x2, $y, $demi, $h, '2', 'Expéditeur', $champsE);
        $y += $h + 3;

        // 3 Conducteur | 4 Véhicule
        $c = $d['conducteur'] ?? [];
        $v = $d['vehicule'] ?? [];
        $nomC = trim(self::valeur($c['prenom'] ?? null, '') . ' ' . self::valeur($c['nom'] ?? null, ''));
        $champsC = [['Nom', $nomC !== '' ? $nomC : '-'], ['Téléphone', self::valeur($c['telephone'] ?? null)]];
        $temp = self::valeur($v['temperature'] ?? null, '');
        $champsV = [
            ['Immatriculation', self::valeur($v['immatriculation'] ?? null)], ['Modèle', self::valeur($v['modele'] ?? null)],
            ['Type', self::valeur($v['type'] ?? null, '')], ['Remorque', self::valeur($v['remorque'] ?? null, '')],
            ['PTAC', !empty($v['ptac_kg']) ? $v['ptac_kg'] . ' kg' : ''], ['Charge utile', !empty($v['charge_utile_kg']) ? $v['charge_utile_kg'] . ' kg' : ''],
            ['Température', $temp !== '' && is_numeric($temp) ? $temp . ' °C' : $temp],
        ];
        $champsV = array_values(array_filter($champsV, static fn (array $c): bool => $c[1] !== ''));
        $h = max($this->hauteurCase($demi, $champsC), $this->hauteurCase($demi, $champsV));
        $this->caseForm(self::MARGE, $y, $demi, $h, '3', 'Conducteur', $champsC);
        $this->caseForm($x2, $y, $demi, $h, '4', 'Véhicule', $champsV);
        $y += $h + 3;

        // 5 Destinataire
        if ($point && isset($dest[0])) {
            $p = $dest[0];
            $nomD = self::valeur($p['nom'] ?? null) . (!empty($p['numero']) ? ' (n° ' . $p['numero'] . ')' : '');
            $champsD = [['Destinataire', $nomD], ['Adresse de déchargement', self::valeur($p['adresse'] ?? null)]];
            $titreD = 'Destinataire et lieu de déchargement';
        } else {
            $n = count($dest);
            $champsD = [['Destinataires', "Voir l'état récapitulatif : $n destinataire" . ($n > 1 ? 's' : '')]];
            $titreD = 'Destinataires';
        }
        $h = $this->hauteurCase($largeur, $champsD);
        $this->caseForm(self::MARGE, $y, $largeur, $h, '5', $titreD, $champsD);
        $y += $h + 3;

        $y = $this->tableauMarchandise($y, $largeur, $d, $dest, $point) + 3;

        // 7 Réserves : chaque réserve signée, entière ; la suite va sur une page à part.
        $textes = $this->textesReserves($dest, $point);
        $this->SetFont('Helvetica', '', 9);
        $blocs = array_map(fn (string $texte): array => $this->lignes($texte, $largeur - 6), $textes);
        // Place restante au-dessus des signatures (34 mm) et de leur marge.
        $hMax = max(24.0, self::BAS - $y - 3 - 34);
        $ici = [];
        $hauteur = 8.0;
        foreach ($blocs as $i => $lignes) {
            $reserveSuite = $i < count($blocs) - 1 ? 4.4 : 0.0;
            if ($hauteur + count($lignes) * 4.4 + $reserveSuite > $hMax) {
                break;
            }
            $ici[] = $lignes;
            $hauteur += count($lignes) * 4.4;
        }
        $suite = array_slice($blocs, count($ici));
        if ($suite !== []) {
            $ici[] = [self::t('Suite : page « Réserves (suite) »')];
            $hauteur += 4.4;
        }
        $h7 = $blocs === [] ? 24.0 : max(24.0, $hauteur + 1.5);
        $this->trait(self::TRAIT);
        $this->SetLineWidth(0.3);
        $this->Rect(self::MARGE, $y, $largeur, $h7);
        $this->remplir(self::PALE);
        $this->Rect(self::MARGE, $y, $largeur, 6.5, 'DF');
        $this->bandeau(self::MARGE, $y, '7', 'Réserves à la livraison');
        if ($blocs === []) {
            $this->SetLineWidth(0.15);
            $this->trait([150, 175, 210]);
            $this->Line(self::MARGE + 3, $y + 14, self::MARGE + $largeur - 3, $y + 14);
            $this->Line(self::MARGE + 3, $y + 20.5, self::MARGE + $largeur - 3, $y + 20.5);
        } else {
            $this->SetFont('Helvetica', '', 9);
            $cy = $y + 8;
            foreach ($ici as $lignes) {
                foreach ($lignes as $ligne) {
                    $this->Text(self::MARGE + 3, $cy + 3.4, $ligne);
                    $cy += 4.4;
                }
            }
        }
        $y += $h7 + 3;

        $this->signatures($y, $largeur, $dest, $point);

        if ($suite !== []) {
            $this->pageReserves($suite, $largeur);
        }

        if (!$point) {
            $this->recap = true;
            $this->AddPage();
            $this->recapitulatif($dest, $d);
        }
    }

    /** @param list<array<string, mixed>> $dest @return list<string> « Mouillée · code : description » */
    private function textesReserves(array $dest, bool $point): array
    {
        $textes = [];
        foreach ($dest as $p) {
            $liv = ($this->lettre['livraisons'] ?? [])[(string) ($p['lieu_id'] ?? '')] ?? null;
            foreach ($liv['reserves'] ?? [] as $r) {
                $textes[] = ($point ? '' : self::valeur($p['nom'] ?? null) . ' - ') . $r['libelle'] . ' · ' . $r['code'] . ' : ' . $r['description'];
            }
        }

        return $textes;
    }

    /** @param list<list<string>> $blocs lignes déjà converties, une liste par réserve */
    private function pageReserves(array $blocs, float $largeur): void
    {
        $entete = function (): float {
            $this->AddPage();
            $this->remplir(self::PALE);
            $this->Rect(self::MARGE, self::MARGE, 210 - 2 * self::MARGE, 6.5, 'F');
            $this->bandeau(self::MARGE, self::MARGE, '7', 'Réserves (suite)');
            $this->SetFont('Helvetica', '', 9);

            return self::MARGE + 9.0;
        };
        $y = $entete();
        foreach ($blocs as $lignes) {
            // Une réserve n'est jamais coupée entre deux pages.
            if ($y + count($lignes) * 4.4 > self::BAS) {
                $y = $entete();
            }
            foreach ($lignes as $ligne) {
                $this->Text(self::MARGE + 3, $y + 3.4, $ligne);
                $y += 4.4;
            }
            $y += 1.5;
        }
    }

    /**
     * 6 Marchandise : colonnes marques / nombre de colis / nature / poids brut.
     *
     * @param list<array<string, mixed>> $dest
     */
    private function tableauMarchandise(float $y, float $largeur, array $d, array $dest, bool $point): float
    {
        $cols = [34.0, 30.0, 84.0, 38.0];
        $libs = ['Marques et numéros', 'Nombre de colis', 'Nature de la marchandise', 'Poids brut (kg)'];
        $hCorps = 66.0;
        $this->trait(self::TRAIT);
        $this->SetLineWidth(0.3);
        $this->Rect(self::MARGE, $y, $largeur, 6.5 + 6.5 + $hCorps);
        $this->remplir(self::PALE);
        $this->Rect(self::MARGE, $y, $largeur, 6.5, 'DF');
        $this->bandeau(self::MARGE, $y, '6', 'Marchandise');
        // Ligne des intitulés de colonnes
        $x = self::MARGE;
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::BLEU);
        foreach ($cols as $k => $w) {
            $this->Text($x + 2, $y + 6.5 + 4.6, self::t($libs[$k]));
            $x += $w;
        }
        $this->SetLineWidth(0.2);
        $this->Line(self::MARGE, $y + 13, self::MARGE + $largeur, $y + 13);
        $x = self::MARGE;
        foreach ($cols as $k => $w) {
            if ($k > 0) {
                $this->Line($x, $y + 6.5, $x, $y + 13 + $hCorps);
            }
            $x += $w;
        }
        $this->encre(self::NOIR);
        $this->SetFont('Helvetica', '', 9);

        $poids = $d['total_poids_kg'] ?? null;
        $poidsTexte = $poids !== null ? number_format((float) $poids, 1, ',', ' ') : 'non renseigné';
        $cy = $y + 13 + 1.5;
        $xn = self::MARGE + $cols[0] + $cols[1] + 2;
        $marques = $point && isset($dest[0]['numero']) && $dest[0]['numero'] ? ($d['numero_libelle'] ?? 'Magasin') . ' ' . $dest[0]['numero'] : '';
        $this->Text(self::MARGE + 2, $cy + 3.4, self::t($marques));
        $this->Text(self::MARGE + $cols[0] + 2, $cy + 3.4, self::t(self::quantite($d)));
        $this->Text($xn, $cy + 3.4, self::t(self::valeur($d['nature'] ?? null)));
        $this->Text(self::MARGE + $cols[0] + $cols[1] + $cols[2] + 2, $cy + 3.4, self::t($poidsTexte));
        $cy += 6.4;
        if ($point && isset($dest[0]['produits']) && is_array($dest[0]['produits'])) {
            $this->SetFont('Helvetica', '', 9);
            $max = 6;
            foreach (array_slice($dest[0]['produits'], 0, $max) as $prod) {
                $this->encre(self::GRIS);
                $ligne = $this->lignes(($prod['quantite'] ?? 1) . ' x ' . ($prod['libelle'] ?? ''), $cols[2] - 4)[0];
                $this->Text($xn, $cy + 3.4, $ligne);
                $cy += 4.4;
            }
            if (count($dest[0]['produits']) > $max) {
                $this->Text($xn, $cy + 3.4, self::t('+ ' . (count($dest[0]['produits']) - $max) . (count($dest[0]['produits']) - $max > 1 ? ' autres produits' : ' autre produit')));
            }
            $this->encre(self::NOIR);
        } elseif (!$point) {
            $this->encre(self::GRIS);
            $this->Text($xn, $cy + 3.4, self::t('Détail par destinataire : voir état récapitulatif'));
            $this->encre(self::NOIR);
        }

        return $y + 13 + $hCorps;
    }

    /** @param list<array<string, mixed>> $dest */
    private function signatures(float $y, float $largeur, array $dest, bool $point): void
    {
        $w = ($largeur - 6) / 3;
        $x = self::MARGE;
        $livraison = null;
        if ($point && isset($dest[0]['lieu_id'])) {
            $livraison = ($this->lettre['livraisons'] ?? [])[(string) $dest[0]['lieu_id']] ?? null;
        }
        foreach (['Expéditeur', 'Transporteur', 'Destinataire'] as $i => $nom) {
            $this->trait(self::TRAIT);
            $this->SetLineWidth(0.3);
            $this->Rect($x, $y, $w, 34);
            $this->remplir(self::PALE);
            $this->Rect($x, $y, $w, 6.5, 'DF');
            $this->bandeau($x, $y, (string) (8 + $i), 'Signature ' . ($i === 0 ? 'exp.' : ($i === 1 ? 'transp.' : 'dest.')));
            $this->SetFont('Helvetica', '', 9);
            if ($nom === 'Destinataire' && is_array($livraison) && !empty($livraison['livree'])) {
                $this->Text($x + 2.5, $y + 11.5, self::t('Livré à ' . self::heure($livraison['heure'] ?? null)));
                if (!empty($livraison['responsable'])) {
                    $this->Text($x + 2.5, $y + 16, self::t(mb_substr((string) $livraison['responsable'], 0, 28)));
                }
                $fichier = $livraison['signature_fichier'] ?? null;
                $affichee = false;
                if (is_string($fichier) && is_file($fichier)) {
                    try {
                        $this->Image($fichier, $x + 2.5, $y + 18, 30, 14);
                        $affichee = true;
                    } catch (\Throwable) {
                        $affichee = false; // PNG à canal alpha non pris en charge : on garde la mention
                    }
                }
                if (!$affichee) {
                    $this->Text($x + 2.5, $y + 22, self::t('Signature électronique enregistrée'));
                }
            }
            $x += $w + 3;
        }
    }

    /** @param list<array<string, mixed>> $dest */
    private function recapitulatif(array $dest, array $d): void
    {
        $this->SetY(self::MARGE);
        $this->enteteRecap();
        $largeurs = $this->colonnesRecap();
        $total = array_sum($largeurs);
        $livraisons = $this->lettre['livraisons'] ?? [];
        $this->SetFont('Helvetica', '', 9);
        foreach ($dest as $i => $p) {
            $liv = $livraisons[(string) ($p['lieu_id'] ?? '')] ?? null;
            $nom = self::valeur($p['nom'] ?? null) . (!empty($p['numero']) ? ' (n° ' . $p['numero'] . ')' : '');
            $cellules = [
                (string) ($i + 1),
                $nom,
                self::valeur($p['adresse'] ?? null),
                self::valeur($d['nature'] ?? null),
                isset($p['cagettes']) ? (string) $p['cagettes'] : '-',
                isset($p['poids_kg']) ? number_format((float) $p['poids_kg'], 1, ',', ' ') : '-',
                is_array($liv) && !empty($liv['livree']) ? self::heure($liv['heure'] ?? null) : '-',
                !empty($liv['reserves']) ? (string) count($liv['reserves']) : '',
            ];
            $lignesParCellule = [];
            $max = 1;
            foreach ($cellules as $k => $txt) {
                $l = $this->lignes($txt, $largeurs[$k] - 2);
                $lignesParCellule[$k] = $l;
                $max = max($max, count($l));
            }
            $h = $max * 4.4 + 2;
            // Produits de la commande du point : une ligne pleine largeur sous le destinataire.
            $texteProduits = [];
            foreach (is_array($p['produits'] ?? null) ? $p['produits'] : [] as $prod) {
                $texteProduits[] = ($prod['quantite'] ?? 1) . ' x ' . ($prod['libelle'] ?? '');
            }
            $lignesProduits = $texteProduits === [] ? [] : $this->lignes('Produits : ' . implode(' ; ', $texteProduits), $total - 12);
            $hProduits = $lignesProduits === [] ? 0.0 : count($lignesProduits) * 4.4 + 1.5;
            if ($this->GetY() + $h + $hProduits > self::BAS) {
                $this->AddPage(); // l'en-tête du tableau est répété par Header() ; une ligne n'est jamais coupée
                $this->SetFont('Helvetica', '', 9);
            }
            $x = self::MARGE;
            $y = $this->GetY();
            $this->trait(self::TRAIT);
            $this->SetLineWidth(0.2);
            if ($i % 2 === 1) {
                $this->remplir([244, 248, 253]);
                $this->Rect(self::MARGE, $y, $total, $h + $hProduits, 'F');
            }
            $this->Rect(self::MARGE, $y, $total, $h + $hProduits);
            foreach ($lignesParCellule as $k => $l) {
                if ($k > 0) {
                    $this->Line($x, $y, $x, $y + $h);
                }
                $this->SetFont('Helvetica', $k === 1 ? 'B' : '', 9);
                $this->encre(self::NOIR);
                foreach ($l as $j => $texte) {
                    $this->Text($x + 1, $y + 4.2 + $j * 4.4, $texte);
                }
                $x += $largeurs[$k];
            }
            $this->SetFont('Helvetica', '', 9);
            if ($lignesProduits !== []) {
                $this->Line(self::MARGE + 8, $y + $h, self::MARGE + $total, $y + $h);
                $this->encre(self::GRIS);
                foreach ($lignesProduits as $j => $texte) {
                    $this->Text(self::MARGE + 10, $y + $h + 3.5 + $j * 4.4, $texte);
                }
                $this->encre(self::NOIR);
            }
            $this->SetY($y + $h + $hProduits);
        }
        // Total
        $y = $this->GetY() + 3;
        if ($y + 9 > self::BAS) {
            $this->AddPage();
            $y = $this->GetY();
        }
        $poids = $d['total_poids_kg'] ?? null;
        $texte = self::t('TOTAL : ' . self::quantite($d) . ($poids !== null ? '  -  ' . number_format((float) $poids, 1, ',', ' ') . ' kg' : '  -  poids non renseigné'));
        $this->remplir(self::BLEU);
        $this->Rect(self::MARGE, $y, $total, 8, 'F');
        $this->SetFont('Helvetica', 'B', 10);
        $this->SetTextColor(255, 255, 255);
        $this->Text(self::MARGE + $total - 3 - $this->GetStringWidth($texte), $y + 5.5, $texte);
        $this->encre(self::NOIR);
    }

    /** @return list<float> */
    /** « 12 cagettes », ou « 12 colis » pour une lettre établie avec des colis. */
    private static function quantite(array $d): string
    {
        $n = (int) ($d['total_cagettes'] ?? 0);

        return $n . match ($d['unite'] ?? '') {
            'colis' => ' colis',
            'palettes' => $n > 1 ? ' palettes' : ' palette',
            default => $n > 1 ? ' cagettes' : ' cagette',
        };
    }

    private function colonnesRecap(): array
    {
        return [8.0, 44.0, 52.0, 22.0, 14.0, 14.0, 18.0, 14.0];
    }

    private function enteteRecap(): void
    {
        if ($this->GetY() < self::MARGE) {
            $this->SetY(self::MARGE);
        }
        $y = $this->GetY();
        $total = array_sum($this->colonnesRecap());
        $this->remplir(self::BLEU);
        $this->Rect(self::MARGE, $y, $total, 9, 'F');
        $this->SetFont('Helvetica', 'B', 12);
        $this->SetTextColor(255, 255, 255);
        $this->Text(self::MARGE + 3, $y + 6.2, self::t('ÉTAT RÉCAPITULATIF'));
        $this->SetFont('Helvetica', '', 9);
        $n = self::t($this->numero);
        $this->Text(self::MARGE + $total - 3 - $this->GetStringWidth($n), $y + 6, $n);
        $y += 9;
        $this->remplir(self::PALE);
        $this->Rect(self::MARGE, $y, $total, 6.5, 'F');
        $this->trait(self::TRAIT);
        $this->SetLineWidth(0.2);
        $this->Rect(self::MARGE, $y, $total, 6.5);
        $libelles = ['N°', 'Destinataire', 'Adresse', 'Nature', ['colis' => 'Colis', 'palettes' => 'Pal.'][$this->lettre['donnees']['unite'] ?? ''] ?? 'Cag.', 'Poids', 'Livré', 'Rés.'];
        $x = self::MARGE;
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::BLEU);
        foreach ($this->colonnesRecap() as $k => $w) {
            if ($k > 0) {
                $this->Line($x, $y, $x, $y + 6.5);
            }
            $this->Text($x + 1, $y + 4.6, self::t($libelles[$k]));
            $x += $w;
        }
        $this->SetY($y + 6.5);
        $this->encre(self::NOIR);
        $this->SetFont('Helvetica', '', 9);
    }
}
