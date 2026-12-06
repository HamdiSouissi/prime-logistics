<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Audit SEC-13 : un identifiant fourni par le téléphone existe déjà dans une
 * autre entreprise. L'événement est refusé sans révéler à qui il appartient.
 */
final class IdentifiantPrisException extends \DomainException
{
}
