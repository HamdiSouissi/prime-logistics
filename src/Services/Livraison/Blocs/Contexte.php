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

    /**
     * Réponse d'un bac : par identifiant, puis par code (un bac ajouté par le téléphone garde
     * là-bas un identifiant local, différent de celui du serveur).
     *
     * @param array<string, mixed> $unite
     */
    public static function bacSaisi(mixed $bacs, array $unite): mixed
    {
        if (!is_array($bacs)) {
            return null;
        }
        $parId = $bacs[(string) ($unite['id'] ?? '')] ?? null;
        if ($parId !== null) {
            return $parId;
        }
        $code = (string) ($unite['code'] ?? '');
        foreach ($bacs as $bac) {
            if ($code !== '' && is_array($bac) && ($bac['code'] ?? null) === $code) {
                return $bac;
            }
        }

        return null;
    }

    /** Au moins un bac (non manquant) de cette zone, surveillé compris. */
    public function aZone(string $zone): bool
    {
        foreach ($this->unites as $unite) {
            if (($unite['zone'] ?? null) === $zone && ($unite['statut'] ?? null) !== 'manquant') {
                return true;
            }
        }

        return false;
    }

    /** @return list<array<string, mixed>> bacs surveillés (non manquants) */
    public function surveilles(): array
    {
        return array_values(array_filter($this->unites, static fn (array $u): bool => !empty($u['surveille']) && ($u['statut'] ?? null) !== 'manquant'));
    }
}
