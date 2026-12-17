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
