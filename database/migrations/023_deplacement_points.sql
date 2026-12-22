-- Prime Logistics V1.6 — Migration 023 : déplacement de points entre tournées.
-- Idempotente et relançable (CREATE TABLE IF NOT EXISTS, colonne ajoutée seulement si absente).
-- La tournée type (tournees_types_lieux) n'est JAMAIS modifiée par un déplacement du jour :
-- les écarts d'une journée vivent dans affectations_points.

CREATE TABLE IF NOT EXISTS affectations_points (
  affectation_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  action ENUM('ajoute','retire') NOT NULL,
  position SMALLINT UNSIGNED NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cree_par CHAR(36) NULL,
  PRIMARY KEY (affectation_id, lieu_id),
  CONSTRAINT fk_ap_affectation FOREIGN KEY (affectation_id) REFERENCES affectations (id) ON DELETE CASCADE,
  CONSTRAINT fk_ap_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Journal des déplacements ; id = operation_id du client (appel rejouable sans doublon).
CREATE TABLE IF NOT EXISTS points_deplacements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  affectation_source_id CHAR(36) NULL,
  tournee_source_id CHAR(36) NULL,
  arret_source_id CHAR(36) NULL,
  affectation_cible_id CHAR(36) NULL,
  tournee_cible_id CHAR(36) NULL,
  arret_cible_id CHAR(36) NULL,
  cagettes SMALLINT UNSIGNED NULL,
  statut ENUM('applique','annule_terrain') NOT NULL DEFAULT 'applique',
  cree_par CHAR(36) NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id, lieu_id),
  KEY idx_pd_source (entreprise_id, arret_source_id),
  KEY idx_pd_cible (entreprise_id, arret_cible_id),
  KEY idx_pd_aff (entreprise_id, affectation_source_id, affectation_cible_id),
  CONSTRAINT fk_pd_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Révision des points d'une tournée : +1 à chaque changement fait par le bureau.
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'points_revision') = 0,
    'ALTER TABLE tournees ADD COLUMN points_revision INT UNSIGNED NOT NULL DEFAULT 0',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
