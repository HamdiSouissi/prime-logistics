<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * Perf : miniature JPEG (360 px de côté maximal, qualité 0,75) stockée à côté de l'original,
 * suffixe `-mini.jpg`, dans le même dossier protégé. L'orientation déjà appliquée côté téléphone
 * est respectée (GD ne lit pas l'EXIF). Une signature PNG devient un JPEG sur fond blanc.
 */
final class MiniatureMedia
{
    public const COTE_MAX = 360;
    public const QUALITE = 75;

    /** Chemin du dossier racine des médias (`storage/medias`). */
    public static function racineMedias(): string
    {
        return dirname(__DIR__, 3) . '/storage/medias';
    }

    /**
     * Résout un chemin relatif dans le dossier des médias en interdisant toute sortie
     * (caractères nuls, `..`, lien symbolique ou chemin absolu hors racine).
     */
    public static function resoudreChemin(string $relatif, ?string $racine = null): ?string
    {
        $propre = str_replace('\\', '/', trim($relatif));
        if ($propre === '' || str_contains($propre, "\0") || str_contains($propre, '..') || str_starts_with($propre, '/')) {
            return null;
        }
        $racineReelle = realpath($racine ?? self::racineMedias());
        if ($racineReelle === false) {
            return null;
        }
        $prefixe = rtrim($racineReelle, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        $cible = $prefixe . str_replace('/', DIRECTORY_SEPARATOR, $propre);

        $cibleReelle = realpath($cible);
        if ($cibleReelle !== false) {
            return str_starts_with($cibleReelle, $prefixe) ? $cibleReelle : null;
        }
        $dossierReel = realpath(dirname($cible));
        if ($dossierReel === false) {
            return null;
        }
        if ($dossierReel !== $racineReelle && !str_starts_with($dossierReel, $prefixe)) {
            return null;
        }

        return $dossierReel . DIRECTORY_SEPARATOR . basename($cible);
    }

    /**
     * Supprime une liste de médias (original + miniature `-mini.jpg`) strictement
     * à l'intérieur du dossier des médias. Un fichier déjà absent n'est pas une erreur.
     *
     * @param list<string> $cheminsRelatifs
     */
    public static function supprimerFichiers(array $cheminsRelatifs, ?string $racine = null): void
    {
        $racineReelle = realpath($racine ?? self::racineMedias());
        if ($racineReelle === false) {
            return;
        }
        $prefixe = rtrim($racineReelle, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        foreach (array_unique($cheminsRelatifs) as $relatif) {
            if (!is_string($relatif) || $relatif === '') {
                continue;
            }
            $chemin = self::resoudreChemin($relatif, $racineReelle);
            if ($chemin === null) {
                continue;
            }
            foreach ([$chemin, self::cheminMiniature($chemin)] as $fichier) {
                $reel = realpath($fichier);
                if ($reel !== false && str_starts_with($reel, $prefixe) && is_file($reel)) {
                    @unlink($reel);
                }
            }
        }
    }

    /** Chemin de la miniature d'un original (`…/<id>.jpg` → `…/<id>-mini.jpg`). */
    public static function cheminMiniature(string $original): string
    {
        return (string) preg_replace('/\.(jpe?g|png)$/i', '', $original) . '-mini.jpg';
    }

    /**
     * Crée la miniature si elle n'existe pas. Retourne son chemin, ou null si GD ou l'image est inutilisable
     * (l'appelant sert alors l'original : aucun écran cassé).
     */
    public static function assurer(string $original): ?string
    {
        $mini = self::cheminMiniature($original);
        if (is_file($mini)) {
            return $mini;
        }
        if (!is_file($original) || !function_exists('imagecreatetruecolor')) {
            return null;
        }

        $infos = @getimagesize($original);
        if ($infos === false || $infos[0] < 1 || $infos[1] < 1) {
            return null;
        }
        $source = match ($infos[2]) {
            IMAGETYPE_JPEG => @imagecreatefromjpeg($original),
            IMAGETYPE_PNG => @imagecreatefrompng($original),
            default => false,
        };
        if ($source === false) {
            return null;
        }

        [$largeur, $hauteur] = [$infos[0], $infos[1]];
        $echelle = min(1.0, self::COTE_MAX / max($largeur, $hauteur));
        $nl = max(1, (int) round($largeur * $echelle));
        $nh = max(1, (int) round($hauteur * $echelle));

        $cible = imagecreatetruecolor($nl, $nh);
        if ($cible === false) {
            return null;
        }
        // Fond blanc : couvre la transparence d'une signature PNG.
        imagefilledrectangle($cible, 0, 0, $nl, $nh, (int) imagecolorallocate($cible, 255, 255, 255));
        imagecopyresampled($cible, $source, 0, 0, 0, 0, $nl, $nh, $largeur, $hauteur);

        $temporaire = $mini . '.tmp' . getmypid();
        $ok = @imagejpeg($cible, $temporaire, self::QUALITE);
        if (!$ok) {
            @unlink($temporaire);
            return null;
        }
        if (!@rename($temporaire, $mini)) {
            @unlink($temporaire);
            return null;
        }
        @chmod($mini, 0640);
        return $mini;
    }
}
