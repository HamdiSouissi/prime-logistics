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
    private const MARINE = [28, 28, 30];
    private const ACCENT = [176, 141, 87];
    private const FOND = [250, 247, 241];
    private const BORD = [224, 218, 206];
    private const ZEBRE = [250, 247, 241];
    private const GRIS = [120, 116, 108];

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
        $this->SetLineWidth(0.2);
        $this->Line(self::MARGE, 286, 210 - self::MARGE, 286);
        $this->SetY(-9);
        $this->SetFont('Times', 'I', 9);
        $this->encre(self::GRIS);
        $this->Cell(70, 5, self::t($this->numero), 0, 0, 'L');
        $this->Cell(46, 5, self::t('Page ' . $this->PageNo() . '/{nb}'), 0, 0, 'C');
        $this->Cell(70, 5, self::t('Généré avec Prime Logistics'), 0, 0, 'R');
        $this->SetTextColor(30, 30, 30);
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
            $lignes = $this->lignes($lib . ' : ' . $val, $w - 7);
            $contenu[] = $lignes;
            $hauteurs[] = count($lignes) * 4.4;
        }
        $h = 9 + array_sum($hauteurs) + 3;
        $this->remplir(self::FOND);
        $this->Rect($x, $y, $w, $h, 'F');
        $this->titreSection($x + 3, $y + 1.5, $w - 6, $titre);
        $this->SetFont('Helvetica', '', 9);
        $cy = $y + 9.5;
        foreach ($contenu as $k => $lignes) {
            $lib = $champs[$k][0] . ' : ';
            foreach ($lignes as $j => $l) {
                $debut = self::t($lib);
                if ($j === 0 && str_starts_with($l, $debut)) {
                    $this->encre(self::GRIS);
                    $this->Text($x + 3, $cy + 3.6, $debut);
                    $this->SetTextColor(28, 28, 30);
                    $this->Text($x + 3 + $this->GetStringWidth($debut), $cy + 3.6, substr($l, strlen($debut)));
                } else {
                    $this->SetTextColor(28, 28, 30);
                    $this->Text($x + 3, $cy + 3.6, $l);
                }
                $cy += 4.4;
            }
        }

        return $h;
    }

    /** Titre de section : capitales espacées, or champagne, filet fin dessous. */
    private function titreSection(float $x, float $y, float $w, string $titre): void
    {
        $espace = implode(' ', preg_split('//u', mb_strtoupper($titre), -1, PREG_SPLIT_NO_EMPTY) ?: []);
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::ACCENT);
        $this->Text($x, $y + 3.6, self::t($espace));
        $this->trait(self::ACCENT);
        $this->SetLineWidth(0.25);
        $this->Line($x, $y + 5.6, $x + $w, $y + 5.6);
        $this->SetTextColor(30, 30, 30);
    }

    // ------------------------------------------------------------------ Contenu

    private function construire(): void
    {
        $d = $this->lettre['donnees'] ?? [];
        $this->AddPage();
        $largeur = 210 - 2 * self::MARGE;
        $moitie = ($largeur - 4) / 2;
        $y = self::MARGE;

        $this->encre(self::MARINE);
        $this->SetFont('Times', 'B', 28);
        $this->Text(self::MARGE, $y + 11, self::t('Lettre de voiture'));
        $this->trait(self::ACCENT);
        $this->SetLineWidth(0.8);
        $this->Line(self::MARGE, $y + 15.5, self::MARGE + 28, $y + 15.5);
        $this->SetFont('Helvetica', '', 9);
        $this->encre(self::GRIS);
        $this->Text(self::MARGE, $y + 21, self::t('T R A N S P O R T   R O U T I E R   I N T É R I E U R   D E   M A R C H A N D I S E S'));
        $droite = 210 - self::MARGE;
        $this->SetFont('Times', 'B', 13);
        $this->encre(self::MARINE);
        $num = self::t('N° ' . $this->numero);
        $this->Text($droite - $this->GetStringWidth($num), $y + 8, $num);
        $this->SetFont('Helvetica', '', 9);
        $this->encre(self::GRIS);
        $prise = $d['prise_en_charge'] ?? [];
        $etab = self::t('Établie le ' . self::date($d['date_etablissement'] ?? null) . ' à ' . self::heure($d['date_etablissement'] ?? null));
        $pec = self::t('Prise en charge : ' . self::date($prise['at'] ?? null) . ' à ' . self::heure($prise['at'] ?? null) . (!empty($prise['prevue']) ? ' (prévue)' : ''));
        $this->Text($droite - $this->GetStringWidth($etab), $y + 14, $etab);
        $this->Text($droite - $this->GetStringWidth($pec), $y + 19, $pec);
        $this->SetTextColor(28, 28, 30);
        $y += 30;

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

        $this->titreSection(self::MARGE, $y, $largeur, 'Réserves à la livraison');
        $this->trait(self::BORD);
        $this->SetLineWidth(0.2);
        $this->Line(self::MARGE, $y + 14, self::MARGE + $largeur, $y + 14);
        $this->Line(self::MARGE, $y + 22, self::MARGE + $largeur, $y + 22);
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
            $this->SetLineWidth(0.25);
            $this->Rect($x, $y, $w, 32);
            $this->SetFont('Helvetica', 'B', 9);
            $this->encre(self::ACCENT);
            $this->Text($x + 3, $y + 5.5, self::t(implode(' ', preg_split('//u', mb_strtoupper($nom), -1, PREG_SPLIT_NO_EMPTY) ?: [])));
            $this->SetTextColor(28, 28, 30);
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
            $this->SetTextColor(28, 28, 30);
            foreach ($lignesParCellule as $k => $l) {
                $this->SetFont('Helvetica', $k === 1 ? 'B' : '', 9);
                foreach ($l as $j => $texte) {
                    $this->Text($x + 1, $y + 4.2 + $j * 4.4, $texte);
                }
                $x += $largeurs[$k];
            }
            $this->SetFont('Helvetica', '', 9);
            if ($lignesProduits !== []) {
                $this->SetFont('Times', 'I', 9.5);
                $this->encre(self::GRIS);
                foreach ($lignesProduits as $j => $texte) {
                    $this->Text(self::MARGE + 9, $y + $h + 3.2 + $j * 4.4, $texte);
                }
                $this->SetFont('Helvetica', '', 9);
                $this->SetTextColor(28, 28, 30);
            }
            $this->trait(self::BORD);
            $this->SetLineWidth(0.2);
            $this->Line(self::MARGE, $y + $h + $hProduits, self::MARGE + array_sum($largeurs), $y + $h + $hProduits);
            $this->SetY($y + $h + $hProduits);
        }
        // Total
        $y = $this->GetY() + 3;
        if ($y + 10 > 297 - 16) {
            $this->AddPage();
            $y = $this->GetY();
        }
        $poids = $d['total_poids_kg'] ?? null;
        $total = self::t('Total : ' . ($d['total_cagettes'] ?? 0) . ' cagette(s)' . ($poids !== null ? '  -  ' . number_format((float) $poids, 1, ',', ' ') . ' kg' : '  -  poids non renseigné'));
        $this->trait(self::ACCENT);
        $this->SetLineWidth(0.6);
        $this->Line(self::MARGE, $y, self::MARGE + array_sum($this->colonnesRecap()), $y);
        $this->SetFont('Times', 'B', 13);
        $this->encre(self::MARINE);
        $this->Text(self::MARGE + array_sum($this->colonnesRecap()) - $this->GetStringWidth($total), $y + 7, $total);
        $this->SetTextColor(28, 28, 30);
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
        $this->SetFont('Times', 'B', 20);
        $this->encre(self::MARINE);
        $this->Text(self::MARGE, $this->GetY() + 7, self::t('État récapitulatif'));
        $this->SetFont('Helvetica', '', 9);
        $this->encre(self::GRIS);
        $n = self::t($this->numero);
        $this->Text(210 - self::MARGE - $this->GetStringWidth($n), $this->GetY() + 7, $n);
        $this->SetY($this->GetY() + 12);
        $libelles = ['N°', 'Destinataire', 'Adresse', 'Nature', 'Cag.', 'Poids', 'Livré', 'Rés.'];
        $x = self::MARGE;
        $y = $this->GetY();
        $this->SetFont('Helvetica', 'B', 9);
        $this->encre(self::ACCENT);
        foreach ($this->colonnesRecap() as $k => $w) {
            $this->Text($x + 1, $y + 4.2, self::t(mb_strtoupper($libelles[$k])));
            $x += $w;
        }
        $this->trait(self::ACCENT);
        $this->SetLineWidth(0.4);
        $this->Line(self::MARGE, $y + 6, self::MARGE + array_sum($this->colonnesRecap()), $y + 6);
        $this->SetY($y + 7);
        $this->SetTextColor(28, 28, 30);
        $this->SetFont('Helvetica', '', 9);
    }
}
