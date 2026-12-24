<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Ce qu'un bloc peut consulter pour juger une réponse. */
final class Contexte
{
    /**
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee
     * @param array<string, bool>|null $mediasDeclares
     * @param list<array<string, mixed>> $unites
     * @param array<string, array<string, mixed>> $reponses réponses de toutes les étapes
     */
    public function __construct(
        public readonly array $lignes = [],
        public readonly array $arretsTournee = [],
        public readonly ?array $mediasDeclares = null,
        public readonly array $unites = [],
        public readonly array $reponses = [],
    ) {
    }
}
