<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Levée quand une écriture vise une livraison verrouillée ou un chargement validé
 * (verrou atomique : la condition est dans l'UPDATE, pas seulement dans une lecture préalable).
 */
final class ElementVerrouilleException extends \RuntimeException
{
}
