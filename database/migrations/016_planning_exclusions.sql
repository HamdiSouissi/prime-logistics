-- Prime Logistics V1.3.x — Migration 016 : exclusions de tournées types au planning (jour précis ou hebdomadaire).
-- Idempotente et relançable sans erreur.

CREATE TABLE IF NOT EXISTS planning_exclusions (
    id CHAR(36) NOT NULL,
    entreprise_id CHAR(36) NOT NULL,
    tournee_type_id CHAR(36) NOT NULL,
    date DATE NULL,
    jour_semaine TINYINT NULL,
    cree_par CHAR(36) NULL,
    cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_planning_exclusions_date (entreprise_id, tournee_type_id, date),
    UNIQUE KEY uq_planning_exclusions_hebdo (entreprise_id, tournee_type_id, jour_semaine),
    KEY idx_planning_exclusions_entreprise_date (entreprise_id, date),
    CONSTRAINT fk_planning_exclusions_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
    CONSTRAINT fk_planning_exclusions_tournee_type FOREIGN KEY (tournee_type_id) REFERENCES tournees_types (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
