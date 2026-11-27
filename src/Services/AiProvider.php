<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Fournisseur d'IA facultatif : retourne un objet JSON ou null en cas d'échec. */
interface AiProvider
{
    /** Nom court affiché dans le journal, jamais une clé. */
    public function name(): string;

    /**
     * @return array<string, mixed>|null Objet JSON décodé, ou null si la réponse est inutilisable.
     */
    public function complete(string $systemPrompt, string $userPrompt): ?array;
}
