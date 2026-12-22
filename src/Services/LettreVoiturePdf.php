<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

require_once __DIR__ . '/../Vendor/fpdf/fpdf.php';

/**
 * V1.6 — PDF de la lettre de voiture, fait par le serveur (FPDF 1.86, src/Vendor/fpdf).
 * A4 portrait, noir et blanc lisible, marges 12 mm, texte 9 pt minimum.
 * Page 1 : lettre. Tournée : pages suivantes = état récapitulatif (une ligne n'est jamais coupée).
 * Les textes sont convertis en Windows-1252 avec translittération : aucun caractère ne fait échouer le PDF.
 */
final class LettreVoiturePdf extends \FPDF
{
    private const MARGE = 12.0;
    // Palette : bleu nuit, bleu vif (accent), gris très clair pour les fonds.
    private const MARINE = [22, 50, 92];
    private const ACCENT = [10, 132, 255];
    private const FOND = [238, 244, 252];
    private const BORD = [200, 210, 224];
    private const ZEBRE = [247, 250, 254];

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

        return str_replace('?', '?', (string) $converti);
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
        if ($this->remplacee) {
            $this->SetFont('Helvetica', 'B', 60);
            $this->SetTextColor(215, 215, 215);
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

    public function Footer(): void
    {
        $this->trait(self::BORD);
        $this->SetLineWidth(0.3);
        $this->Line(self::MARGE, 285, 210 - self::MARGE, 285);
        $this->SetY(-10);
        $this->SetFont('Helvetica', '', 9);
        $this->SetTextColor(100, 110, 125);
        $this->Cell(70, 5, self::t($this->numero), 0, 0, 'L');
        $this->Cell(46, 5, self::t('Page ' . $this->PageNo() . '/{nb}'), 0, 0, 'C');
        $this->Cell(70, 5, self::t('Généré avec Prime Logistics'), 0, 0, 'R');
        $this->SetTextColor(0, 0, 0);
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

        return $ts === false ? '—' : date('d/m/Y', $ts);
    }

    private static function heure(?string $iso): string
    {
        $ts = $iso !== null && $iso !== '' ? strtotime($iso) : false;

        return $ts === false ? '—' : date('H:i', $ts);
    }

    private static function valeur(mixed $v, string $defaut = '—'): string
    {
        $s = is_scalar($v) ? trim((string) $v) : '';

        return $s === '' ? $defaut : $s;
    }

    /** Cadre avec titre et lignes « libellé : valeur ». @param list<array{0: string, 1: string}> $champs */
    private function cadre(float $x, float $y, float $w, string $titre, array $champs): float
    {
        $this->SetFont('Helvetica', 'B', 9);
        $hauteurs = [];
        $contenu = [];
        $this->SetFont('Helvetica', '', 9);
        foreach ($champs as [$lib, $val]) {
            $lignes = $this->lignes($lib . ' : ' . $val, $w - 4);
            $contenu[] = $lignes;
            $hauteurs[] = count($lignes) * 4.4;
        }
        $h = 7 + array_sum($hauteurs) + 2;
        $this->trait(self::BORD);
        $this->SetLineWidth(0.3);
        $this->Rect($x, $y, $w, $h);
        $this->remplir(self::FOND);
        $this->Rect($x, $y, $w, 6.5, 'DF');
        $this->remplir(self::ACCENT);
        $this->Rect($x, $y, 1.4, 6.5, 'F');
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::MARINE);
        $this->Text($x + 3.5, $y + 4.5, self::t(mb_strtoupper($titre)));
        $this->SetTextColor(30, 30, 30);
        $this->SetFont('Helvetica', '', 9);
        $cy = $y + 8;
        foreach ($contenu as $lignes) {
            foreach ($lignes as $l) {
                $this->Text($x + 3.5, $cy + 3.8, $l);
                $cy += 4.4;
            }
        }

        return $h;
    }

    // ------------------------------------------------------------------ Contenu

    private function construire(): void
    {
        $d = $this->lettre['donnees'] ?? [];
        $this->AddPage();
        $largeur = 210 - 2 * self::MARGE;
        $moitie = ($largeur - 4) / 2;
        $y = self::MARGE;

        $this->remplir(self::MARINE);
        $this->Rect(0, 0, 210, 30, 'F');
        $this->remplir(self::ACCENT);
        $this->Rect(0, 30, 210, 1.6, 'F');
        $this->SetTextColor(255, 255, 255);
        $this->SetFont('Helvetica', 'B', 20);
        $this->Text(self::MARGE, 14, self::t('LETTRE DE VOITURE'));
        $this->SetFont('Helvetica', '', 10);
        $this->Text(self::MARGE, 21, self::t('Transport routier intérieur de marchandises'));
        $this->SetFont('Helvetica', 'B', 12);
        $this->Text(210 - self::MARGE - $this->GetStringWidth(self::t('N° ' . $this->numero)), 13, self::t('N° ' . $this->numero));
        $this->SetFont('Helvetica', '', 9);
        $prise = $d['prise_en_charge'] ?? [];
        $etab = self::t('Établie le ' . self::date($d['date_etablissement'] ?? null) . ' à ' . self::heure($d['date_etablissement'] ?? null));
        $pec = self::t('Prise en charge : ' . self::date($prise['at'] ?? null) . ' à ' . self::heure($prise['at'] ?? null) . (!empty($prise['prevue']) ? ' (prévue)' : ''));
        $this->Text(210 - self::MARGE - $this->GetStringWidth($etab), 19.5, $etab);
        $this->Text(210 - self::MARGE - $this->GetStringWidth($pec), 24.5, $pec);
        $this->SetTextColor(30, 30, 30);
        $y += 38;

        $t = $d['transporteur'] ?? [];
        $adresseT = trim(self::valeur($t['adresse'] ?? null, '') . ' ' . self::valeur($t['cp'] ?? null, '') . ' ' . self::valeur($t['ville'] ?? null, ''));
        $ident = !empty($t['siren']) ? 'SIREN ' . $t['siren'] : (!empty($t['tva']) ? 'TVA ' . $t['tva'] : '—');
        $h1 = $this->cadre(self::MARGE, $y, $moitie, 'Transporteur', [
            ['Nom', self::valeur($t['nom'] ?? null)], ['Adresse', $adresseT !== '' ? $adresseT : '—'],
            ['Identifiant', $ident], ['Licence', self::valeur($t['licence'] ?? null)], ['Téléphone', self::valeur($t['telephone'] ?? null)],
        ]);
        $e = $d['expediteur'] ?? [];
        $h2 = $this->cadre(self::MARGE + $moitie + 4, $y, $moitie, 'Expéditeur', [
            ['Nom', self::valeur($e['nom'] ?? null)], ['Chargement', self::valeur($e['adresse_chargement'] ?? null)],
        ]);
        $y += max($h1, $h2) + 4;

        $c = $d['conducteur'] ?? [];
        $v = $d['vehicule'] ?? [];
        $nomC = trim(self::valeur($c['prenom'] ?? null, '') . ' ' . self::valeur($c['nom'] ?? null, ''));
        $h1 = $this->cadre(self::MARGE, $y, $moitie, 'Conducteur', [['Nom', $nomC !== '' ? $nomC : '—'], ['Téléphone', self::valeur($c['telephone'] ?? null)]]);
        $champsV = [
            ['Immatriculation', self::valeur($v['immatriculation'] ?? null)], ['Modèle', self::valeur($v['modele'] ?? null)],
            ['Type', self::valeur($v['type'] ?? null, '')], ['Remorque', self::valeur($v['remorque'] ?? null, '')],
            ['PTAC', !empty($v['ptac_kg']) ? $v['ptac_kg'] . ' kg' : ''], ['Charge utile', !empty($v['charge_utile_kg']) ? $v['charge_utile_kg'] . ' kg' : ''],
            ['Température', self::valeur($v['temperature'] ?? null, '') !== '' && is_numeric($v['temperature']) ? $v['temperature'] . ' °C' : self::valeur($v['temperature'] ?? null, '')],
        ];
        $champsV = array_values(array_filter($champsV, static fn (array $c): bool => $c[1] !== ''));
        $h2 = $this->cadre(self::MARGE + $moitie + 4, $y, $moitie, 'Véhicule', $champsV);
        $y += max($h1, $h2) + 4;

        $dest = $d['destinataires'] ?? [];
        if (($d['type'] ?? 'tournee') === 'point' && isset($dest[0])) {
            $p = $dest[0];
            $titreNom = self::valeur($p['nom'] ?? null) . (!empty($p['numero']) ? ' (n° ' . $p['numero'] . ')' : '');
            $h = $this->cadre(self::MARGE, $y, $largeur, 'Destinataire et lieu de déchargement', [['Destinataire', $titreNom], ['Adresse', self::valeur($p['adresse'] ?? null)]]);
        } else {
            $n = count($dest);
            $h = $this->cadre(self::MARGE, $y, $largeur, 'Destinataires', [['Détail', "Voir l'état récapitulatif : $n destinataire" . ($n > 1 ? 's' : '')]]);
        }
        $y += $h + 4;

        $poids = $d['total_poids_kg'] ?? null;
        $h = $this->cadre(self::MARGE, $y, $largeur, 'Marchandise', [
            ['Nature', self::valeur($d['nature'] ?? null)],
            ['Nombre de cagettes', (string) ($d['total_cagettes'] ?? 0)],
            ['Poids', $poids !== null ? number_format((float) $poids, 1, ',', ' ') . ' kg' : 'non renseigné'],
        ]);
        $y += $h + 4;

        $this->trait(self::BORD);
        $this->Rect(self::MARGE, $y, $largeur, 24);
        $this->remplir(self::FOND);
        $this->Rect(self::MARGE, $y, $largeur, 6.5, 'DF');
        $this->remplir(self::ACCENT);
        $this->Rect(self::MARGE, $y, 1.4, 6.5, 'F');
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::MARINE);
        $this->Text(self::MARGE + 3.5, $y + 4.5, self::t('RÉSERVES À LA LIVRAISON'));
        $this->SetTextColor(30, 30, 30);
        $y += 28;

        $this->signatures($y, $largeur, $dest, ($d['type'] ?? 'tournee') === 'point');

        if (($d['type'] ?? 'tournee') !== 'point') {
            $this->recap = true;
            $this->AddPage();
            $this->recapitulatif($dest, $d);
        }
    }

    /** @param list<array<string, mixed>> $dest */
    private function signatures(float $y, float $largeur, array $dest, bool $point): void
    {
        $w = ($largeur - 8) / 3;
        $x = self::MARGE;
        $livraison = null;
        if ($point && isset($dest[0]['lieu_id'])) {
            $livraison = ($this->lettre['livraisons'] ?? [])[(string) $dest[0]['lieu_id']] ?? null;
        }
        foreach (['Expéditeur', 'Transporteur', 'Destinataire'] as $i => $nom) {
            $this->trait(self::BORD);
            $this->Rect($x, $y, $w, 32);
            $this->remplir(self::ACCENT);
            $this->Rect($x, $y, $w, 1.2, 'F');
            $this->SetFont('Helvetica', 'B', 9);
            $this->encre(self::MARINE);
            $this->Text($x + 2, $y + 6, self::t($nom));
            $this->SetTextColor(30, 30, 30);
            $this->SetFont('Helvetica', '', 9);
            if ($nom === 'Destinataire' && is_array($livraison) && !empty($livraison['livree'])) {
                $this->Text($x + 2, $y + 9.5, self::t('Livré à ' . self::heure($livraison['heure'] ?? null)));
                if (!empty($livraison['responsable'])) {
                    $this->Text($x + 2, $y + 14, self::t(mb_substr((string) $livraison['responsable'], 0, 30)));
                }
                $fichier = $livraison['signature_fichier'] ?? null;
                $affichee = false;
                if (is_string($fichier) && is_file($fichier)) {
                    try {
                        $this->Image($fichier, $x + 2, $y + 16, 30, 14);
                        $affichee = true;
                    } catch (\Throwable) {
                        $affichee = false; // PNG à canal alpha non pris en charge : on garde la mention
                    }
                }
                if (!$affichee) {
                    $this->Text($x + 2, $y + 20, self::t('Signature électronique enregistrée'));
                }
            }
            $x += $w + 4;
        }
    }

    /** @param list<array<string, mixed>> $dest */
    private function recapitulatif(array $dest, array $d): void
    {
        $this->SetY(self::MARGE);
        $this->enteteRecap();
        $largeurs = $this->colonnesRecap();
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
                isset($p['cagettes']) ? (string) $p['cagettes'] : '—',
                isset($p['poids_kg']) ? number_format((float) $p['poids_kg'], 1, ',', ' ') : '—',
                is_array($liv) && !empty($liv['livree']) ? self::heure($liv['heure'] ?? null) : '—',
                '',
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
            $lignesProduits = $texteProduits === [] ? [] : $this->lignes('Produits : ' . implode(' ; ', $texteProduits), array_sum($largeurs) - 4);
            $hProduits = $lignesProduits === [] ? 0.0 : count($lignesProduits) * 4.4 + 2;
            if ($this->GetY() + $h + $hProduits > 297 - 16) {
                $this->AddPage(); // l'en-tête du tableau est répété par Header() ; une ligne n'est jamais coupée
                $this->SetFont('Helvetica', '', 9);
            }
            $x = self::MARGE;
            $y = $this->GetY();
            $this->trait(self::BORD);
            foreach ($lignesParCellule as $k => $l) {
                if ($i % 2 === 1) {
                    $this->remplir(self::ZEBRE);
                    $this->Rect($x, $y, $largeurs[$k], $h, 'DF');
                } else {
                    $this->Rect($x, $y, $largeurs[$k], $h);
                }
                foreach ($l as $j => $texte) {
                    $this->Text($x + 1, $y + 4 + $j * 4.4, $texte);
                }
                $x += $largeurs[$k];
            }
            if ($lignesProduits !== []) {
                $this->SetFont('Helvetica', 'I', 9);
                $this->encre(self::MARINE);
                $this->Rect(self::MARGE, $y + $h, array_sum($largeurs), $hProduits);
                foreach ($lignesProduits as $j => $texte) {
                    $this->Text(self::MARGE + 10, $y + $h + 4 + $j * 4.4, $texte);
                }
                $this->SetFont('Helvetica', '', 9);
                $this->SetTextColor(30, 30, 30);
            }
            $this->SetY($y + $h + $hProduits);
        }
        // Total
        $this->SetFont('Helvetica', 'B', 9);
        $y = $this->GetY() + 2;
        if ($y + 8 > 297 - 16) {
            $this->AddPage();
            $y = $this->GetY();
        }
        $poids = $d['total_poids_kg'] ?? null;
        $this->remplir(self::FOND);
        $this->trait(self::ACCENT);
        $this->Rect(self::MARGE, $y, array_sum($this->colonnesRecap()), 8, 'DF');
        $this->encre(self::MARINE);
        $this->Text(self::MARGE + 3, $y + 5.4, self::t('TOTAL : ' . ($d['total_cagettes'] ?? 0) . ' cagette(s)' . ($poids !== null ? ' - ' . number_format((float) $poids, 1, ',', ' ') . ' kg' : ' - poids non renseigné')));
    }

    /** @return list<float> */
    private function colonnesRecap(): array
    {
        return [8.0, 44.0, 52.0, 22.0, 14.0, 14.0, 18.0, 14.0];
    }

    private function enteteRecap(): void
    {
        if ($this->GetY() < self::MARGE) {
            $this->SetY(self::MARGE);
        }
        $this->SetFont('Helvetica', 'B', 11);
        $this->encre(self::MARINE);
        $this->Text(self::MARGE, $this->GetY() + 4, self::t('ÉTAT RÉCAPITULATIF - ' . $this->numero));
        $this->SetTextColor(255, 255, 255);
        $this->SetY($this->GetY() + 7);
        $this->SetFont('Helvetica', 'B', 9);
        $this->remplir(self::MARINE);
        $this->trait(self::MARINE);
        $libelles = ['N°', 'Destinataire', 'Adresse', 'Nature', 'Cag.', 'Poids', 'Livré', 'Rés.'];
        $x = self::MARGE;
        $y = $this->GetY();
        foreach ($this->colonnesRecap() as $k => $w) {
            $this->Rect($x, $y, $w, 6.5, 'DF');
            $this->Text($x + 1, $y + 4.5, self::t($libelles[$k]));
            $x += $w;
        }
        $this->SetY($y + 6.5);
        $this->SetTextColor(30, 30, 30);
        $this->SetFont('Helvetica', '', 9);
    }
}
