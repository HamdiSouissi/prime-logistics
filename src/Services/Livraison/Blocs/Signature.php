<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « signature » : un média déclaré. */
final class Signature implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        $mediaId = is_string($reponse['media_id'] ?? null) ? trim($reponse['media_id']) : '';
        if ($mediaId === '') {
            return false;
        }

        return $contexte->mediasDeclares === null || isset($contexte->mediasDeclares[$mediaId]);
    }
}
