-- Prime Logistics V1.3.x — Migration 019 : mémoire des tournées et affectations supprimées.
--
-- Une tournée supprimée depuis l'Historique ne doit JAMAIS être recréée par la
-- synchronisation du téléphone du chauffeur (SyncService::assurerTournee recrée la
-- tournée à partir de son UUID). Cette table garde la trace des éléments supprimés :
-- SyncService refuse alors l'événement avec le motif TOUR_NOT_FOUND, sans rien écrire.
--
-- Idempotente et relançable : CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS elements_supprimes (
  entreprise_id CHAR(36) NOT NULL,
  type ENUM('tournee','affectation') NOT NULL,
  element_id CHAR(36) NOT NULL,
  supprime_le DATETIME NOT NULL,
  PRIMARY KEY (entreprise_id, type, element_id),
  CONSTRAINT fk_element_supprime_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
