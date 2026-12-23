<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use PrimeLogistics\Config;

/** Aide des pages publiques (hors application) : version des fichiers, échappement, liens légaux. */
final class PagePublique
{
    /** Même version que la coquille : lue dans public/index.php, seule source côté PHP. */
    public static function version(): string
    {
        $coquille = (string) file_get_contents(dirname(__DIR__, 2) . '/public/index.php');

        return preg_match("/\\\$assetVersion = '([a-z0-9]+)'/", $coquille, $trouve) === 1 ? $trouve[1] : '0';
    }

    public static function e(string $valeur): string
    {
        return htmlspecialchars($valeur, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /** Aperçu du lien partagé (WhatsApp, Messenger, SMS…) : image, titre et description. */
    public static function partage(string $chemin, string $titre, string $description): string
    {
        // Les messageries exigent des adresses complètes : on reprend l'hôte demandé.
        $hote = (string) preg_replace('/[^a-z0-9.\-:]/i', '', (string) ($_SERVER['HTTP_HOST'] ?? ''));
        $local = preg_match('/^(localhost|127\.0\.0\.1)(:\d+)?$/', $hote) === 1;
        $base = ($local ? 'http://' : 'https://') . $hote . '/';
        $balises = [
            'og:type' => 'website',
            'og:locale' => 'fr_FR',
            'og:site_name' => 'Prime Logistics',
            'og:title' => $titre,
            'og:description' => $description,
            'og:url' => $base . $chemin,
            // Nouvelle image : changer le numéro, car les messageries gardent l'ancienne.
            'og:image' => $base . 'assets/brand/partage.jpg?v=1',
            'og:image:type' => 'image/jpeg',
            'og:image:width' => '1200',
            'og:image:height' => '630',
            'og:image:alt' => 'Prime Logistics, optimisation de tournées de livraison',
        ];
        $html = '';
        foreach ($balises as $nom => $valeur) {
            $html .= '<meta property="' . $nom . '" content="' . self::e($valeur) . '">' . "\n    ";
        }

        return $html . '<meta name="twitter:card" content="summary_large_image">' . "\n";
    }

    /** @return array{cgv: string, confidentialite: string, mentions: string, contact: string} */
    public static function legal(): array
    {
        return [
            'cgv' => (string) Config::get('legal.cgv', 'https://prime-logistics.fr/conditions-de-vente'),
            'confidentialite' => (string) Config::get('legal.confidentialite', 'https://prime-logistics.fr/donnees-personnelles'),
            'mentions' => (string) Config::get('legal.mentions', 'https://prime-logistics.fr/mentions-legales'),
            'contact' => (string) Config::get('legal.contact', 'contact@primevisionsolutions.fr'),
        ];
    }

    public static function liensLegaux(): string
    {
        $l = self::legal();
        $lien = static fn (string $url, string $texte): string => '<a href="' . self::e($url) . '" target="_blank" rel="noopener">' . $texte . '</a>';

        return '<nav class="in-legal" aria-label="Informations légales">'
            . $lien($l['cgv'], 'CGV') . $lien($l['confidentialite'], 'Confidentialité') . $lien($l['mentions'], 'Mentions légales')
            . '</nav>';
    }
}
