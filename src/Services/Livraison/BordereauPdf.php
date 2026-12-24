<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

require_once __DIR__ . '/../../Vendor/fpdf/fpdf.php';

/**
 * V1.7.0.5 — Bordereau de collecte PDF (FPDF 1.86), sur le modèle de `LettreVoiturePdf`.
 * A4 portrait, marges 14 mm, multi-pages sans coupure de ligne.
 */
final class BordereauPdf extends \FPDF
{
    private const MARGE = 14.0;
    private const BAS = 276.0;
    private const BLEU = [0, 82, 160];
    private const PALE = [235, 242, 250];
    private const NOIR = [24, 28, 36];
    private const GRIS = [100, 110, 125];
    private const AMBRE = [180, 95, 0];

    /** @var array<string, mixed> */
    private array $donnees = [];

    /** @param array<string, mixed> $donnees résultat de BordereauService::donnees() */
    public static function generer(array $donnees): string
    {
        $pdf = new self('P', 'mm', 'A4');
        $pdf->donnees = $donnees;
        $pdf->SetMargins(self::MARGE, self::MARGE, self::MARGE);
        $pdf->SetAutoPageBreak(false);
        $pdf->AliasNbPages('{nb}');
        $pdf->SetTitle(self::t('Bordereau de collecte ' . ($donnees['numero'] ?? '')));
        $pdf->SetAuthor('Prime Logistics');
        $pdf->construire();

        return $pdf->Output('S');
    }

    public static function t(?string $texte): string
    {
        $texte = (string) $texte;
        $texte = strtr($texte, [
            "\u{2019}" => "'", "\u{2018}" => "'", "\u{202F}" => ' ', "\u{00A0}" => ' ',
            "\u{2192}" => '->', "\u{2022}" => '-', "\u{00B7}" => '-', "\u{2013}" => '-', "\u{2014}" => '-',
        ]);
        $converti = function_exists('iconv') ? @iconv('UTF-8', 'Windows-1252//TRANSLIT//IGNORE', $texte) : false;
        if ($converti === false || $converti === '') {
            return (string) preg_replace('/[^\x20-\x7E]/', '?', $texte);
        }

        return $converti;
    }

    public function Footer(): void
    {
        $this->SetY(-12);
        $this->SetFont('Helvetica', '', 8);
        $this->SetTextColor(...self::GRIS);
        $num = (string) ($this->donnees['numero'] ?? '');
        $this->Cell(120, 5, self::t('Bordereau de collecte ' . $num . ' - Document généré par Prime Logistics'), 0, 0, 'L');
        $this->Cell(0, 5, self::t('Page ' . $this->PageNo() . ' / {nb}'), 0, 0, 'R');
    }

    private function construire(): void
    {
        $this->AddPage();
        $w = 210.0 - 2 * self::MARGE;
        $d = $this->donnees;

        // En-tête : titre + numéro + date
        $this->SetFillColor(...self::BLEU);
        $this->Rect(self::MARGE, self::MARGE, $w, 16, 'F');
        $this->SetXY(self::MARGE + 4, self::MARGE + 3);
        $this->SetFont('Helvetica', 'B', 13);
        $this->SetTextColor(255, 255, 255);
        $this->Cell(110, 6, self::t('BORDEREAU DE COLLECTE'), 0, 0, 'L');
        $this->SetFont('Helvetica', 'B', 11);
        $this->Cell($w - 118, 6, self::t((string) ($d['numero'] ?? '')), 0, 1, 'R');
        $this->SetX(self::MARGE + 4);
        $this->SetFont('Helvetica', '', 9);
        $this->Cell($w - 8, 5, self::t((string) ($d['date_affichage'] ?? '') . ' - ' . (string) ($d['heures'] ?? '')), 0, 1, 'L');

        $y = self::MARGE + 20;

        // Deux colonnes : Expéditeur / Transporteur
        $colW = ($w - 4) / 2;
        $this->cadreInfo(self::MARGE, $y, $colW, 'EXPÉDITEUR', [
            (string) ($d['expediteur']['nom'] ?? '—'),
            (string) ($d['expediteur']['adresse'] ?? ''),
            !empty($d['expediteur']['contact']) ? 'Signataire : ' . $d['expediteur']['contact'] : '',
        ]);
        $this->cadreInfo(self::MARGE + $colW + 4, $y, $colW, 'TRANSPORTEUR', [
            (string) ($d['transporteur']['nom'] ?? '—'),
            (string) ($d['transporteur']['adresse'] ?? ''),
            !empty($d['chauffeur']) ? 'Chauffeur : ' . $d['chauffeur'] : '',
        ]);

        $y += 30;

        // Tableau des unités enlevées (imprévues groupées)
        $this->SetY($y);
        $this->enteteTableau($w);

        $lignes = is_array($d['lignes'] ?? null) ? $d['lignes'] : [];
        foreach ($lignes as $idx => $ligne) {
            $codes = (string) ($ligne['codes'] ?? '');
            $contenu = (string) ($ligne['contenu'] ?? '—');
            $qte = (string) ($ligne['nombre'] ?? 1);
            $poids = (string) ($ligne['poids'] ?? '—');
            $reserve = (string) ($ligne['reserve'] ?? '');

            $h = $reserve !== '' ? 11.0 : 7.5;
            if ($this->GetY() + $h > self::BAS) {
                $this->AddPage();
                $this->SetY(self::MARGE);
                $this->enteteTableau($w);
            }

            $fill = $idx % 2 === 1;
            $this->SetFillColor(248, 250, 252);
            $this->SetDrawColor(215, 222, 232);
            $this->SetTextColor(...self::NOIR);
            $yLigne = $this->GetY();

            $this->SetFont('Helvetica', 'B', 9);
            $this->Cell(42, $h, self::t(mb_substr($codes, 0, 26)), 'LRB', 0, 'L', $fill);
            $this->SetFont('Helvetica', '', 9);
            $this->Cell($w - 42 - 16 - 24, $h, self::t(mb_substr($contenu, 0, 58)), 'RB', 0, 'L', $fill);
            $this->Cell(16, $h, self::t($qte), 'RB', 0, 'C', $fill);
            $this->Cell(24, $h, self::t($poids), 'RB', 1, 'R', $fill);

            if ($reserve !== '') {
                $this->SetXY(self::MARGE + 43, $yLigne + 6.2);
                $this->SetFont('Helvetica', 'I', 8);
                $this->SetTextColor(...self::AMBRE);
                $this->Cell($w - 86, 4, self::t('Réserve : ' . mb_substr($reserve, 0, 80)), 0, 0, 'L');
                $this->SetY($yLigne + $h);
            }
        }

        // Ligne Total
        if ($this->GetY() + 10 > self::BAS) {
            $this->AddPage();
            $this->SetY(self::MARGE);
        }
        $this->SetFillColor(...self::PALE);
        $this->SetFont('Helvetica', 'B', 9.5);
        $this->SetTextColor(...self::NOIR);
        $this->Cell($w - 40, 8, self::t('TOTAL ENLEVÉ'), 1, 0, 'R', true);
        $this->Cell(16, 8, self::t((string) ($d['total_unites'] ?? 0)), 1, 0, 'C', true);
        $this->Cell(24, 8, self::t((string) ($d['total_poids'] ?? '—')), 1, 1, 'R', true);

        // État de l'emballage et réserves générales
        $this->Ln(4);
        if ($this->GetY() + 22 > self::BAS) {
            $this->AddPage();
            $this->SetY(self::MARGE);
        }
        $this->SetFont('Helvetica', 'B', 9);
        $this->SetTextColor(...self::BLEU);
        $this->Cell($w, 5, self::t('ÉTAT DE L’EMBALLAGE ET RÉSERVES'), 0, 1, 'L');
        $this->SetFont('Helvetica', '', 9);
        $this->SetTextColor(...self::NOIR);
        $emballage = (string) ($d['emballage_libelle'] ?? 'Non renseigné');
        $this->MultiCell($w, 5, self::t('Emballage : ' . $emballage));
        if (!empty($d['reserve_globale'])) {
            $this->SetTextColor(...self::AMBRE);
            $this->MultiCell($w, 5, self::t('Réserve : ' . (string) $d['reserve_globale']));
        }
        if (!empty($d['commentaire'])) {
            $this->SetTextColor(...self::GRIS);
            $this->MultiCell($w, 5, self::t('Commentaire : ' . (string) $d['commentaire']));
        }

        // Signature
        $this->Ln(4);
        if ($this->GetY() + 40 > self::BAS) {
            $this->AddPage();
            $this->SetY(self::MARGE);
        }
        $ySig = $this->GetY();
        $this->SetDrawColor(200, 210, 224);
        $this->Rect(self::MARGE, $ySig, $w, 34);
        $this->SetXY(self::MARGE + 4, $ySig + 3);
        $this->SetFont('Helvetica', 'B', 9);
        $this->SetTextColor(...self::BLEU);
        $this->Cell($w - 8, 5, self::t('SIGNATURE DE L’EXPÉDITEUR'), 0, 1, 'L');
        $this->SetX(self::MARGE + 4);
        $this->SetFont('Helvetica', '', 8.5);
        $this->SetTextColor(...self::NOIR);
        $signInfo = trim(((string) ($d['expediteur']['contact'] ?? '')) . (!empty($d['signe_le']) ? ' - Signé le ' . $d['signe_le'] : ''));
        $this->Cell($w - 8, 5, self::t($signInfo !== '' ? $signInfo : '—'), 0, 1, 'L');

        $sigPath = $d['signature_fichier'] ?? null;
        if (is_string($sigPath) && is_file($sigPath)) {
            $type = $this->typeImage($sigPath);
            if ($type !== null) {
                try {
                    $this->Image($sigPath, self::MARGE + 4, $ySig + 13, 0, 18, $type);
                } catch (\Throwable) {
                    // Image illisible : ne bloque jamais le PDF.
                }
            }
        }
        $this->SetY($ySig + 38);

        // Photos jointes si activé dans le protocole
        $photos = is_array($d['photos'] ?? null) ? $d['photos'] : [];
        if ($photos !== []) {
            if ($this->GetY() + 55 > self::BAS) {
                $this->AddPage();
                $this->SetY(self::MARGE);
            }
            $this->SetFont('Helvetica', 'B', 9);
            $this->SetTextColor(...self::BLEU);
            $this->Cell($w, 6, self::t('PHOTOS DE LA COLLECTE'), 0, 1, 'L');
            $x = self::MARGE;
            $yPhoto = $this->GetY() + 2;
            foreach ($photos as $p) {
                $chemin = $p['fichier'] ?? null;
                if (!is_string($chemin) || !is_file($chemin)) {
                    continue;
                }
                $type = $this->typeImage($chemin);
                if ($type === null) {
                    continue;
                }
                if ($x + 56 > self::MARGE + $w) {
                    $x = self::MARGE;
                    $yPhoto += 48;
                }
                if ($yPhoto + 46 > self::BAS) {
                    $this->AddPage();
                    $x = self::MARGE;
                    $yPhoto = self::MARGE + 4;
                }
                try {
                    $this->Image($chemin, $x, $yPhoto, 54, 38, $type);
                    $this->SetXY($x, $yPhoto + 39);
                    $this->SetFont('Helvetica', '', 8);
                    $this->SetTextColor(...self::GRIS);
                    $this->Cell(54, 4, self::t((string) ($p['libelle'] ?? '')), 0, 0, 'L');
                } catch (\Throwable) {
                }
                $x += 60;
            }
        }
    }

    /** @param list<string> $lignes */
    private function cadreInfo(float $x, float $y, float $w, string $titre, array $lignes): void
    {
        $this->SetDrawColor(205, 214, 226);
        $this->SetFillColor(250, 252, 255);
        $this->Rect($x, $y, $w, 25, 'DF');
        $this->SetXY($x + 3, $y + 2.5);
        $this->SetFont('Helvetica', 'B', 8);
        $this->SetTextColor(...self::BLEU);
        $this->Cell($w - 6, 4, self::t($titre), 0, 1, 'L');
        $this->SetTextColor(...self::NOIR);
        foreach ($lignes as $idx => $l) {
            if (trim($l) === '') {
                continue;
            }
            $this->SetX($x + 3);
            $this->SetFont('Helvetica', $idx === 0 ? 'B' : '', $idx === 0 ? 9.5 : 8.5);
            $this->Cell($w - 6, 4.8, self::t(mb_substr($l, 0, 52)), 0, 1, 'L');
        }
    }

    private function enteteTableau(float $w): void
    {
        $this->SetFillColor(...self::PALE);
        $this->SetDrawColor(195, 208, 224);
        $this->SetTextColor(...self::BLEU);
        $this->SetFont('Helvetica', 'B', 8.5);
        $this->Cell(42, 7, self::t('CODE'), 1, 0, 'L', true);
        $this->Cell($w - 42 - 16 - 24, 7, self::t('CONTENU'), 1, 0, 'L', true);
        $this->Cell(16, 7, self::t('QTÉ'), 1, 0, 'C', true);
        $this->Cell(24, 7, self::t('POIDS'), 1, 1, 'R', true);
    }

    private function typeImage(string $chemin): ?string
    {
        $info = @getimagesize($chemin);
        if ($info === false) {
            return null;
        }

        return match ($info[2]) {
            IMAGETYPE_PNG => 'PNG',
            IMAGETYPE_JPEG => 'JPG',
            default => null,
        };
    }
}
