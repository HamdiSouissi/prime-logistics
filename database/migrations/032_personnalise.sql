-- Prime Logistics V1.7.0.6 — Migration 032 : activité « Personnalisé » (brouillon et versions publiées).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

CREATE TABLE IF NOT EXISTS deroules_brouillons (
  entreprise_id CHAR(36) NOT NULL,
  contenu JSON NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  base_version SMALLINT UNSIGNED NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  maj_par CHAR(36) NULL,
  PRIMARY KEY (entreprise_id),
  CONSTRAINT fk_deroule_brouillon_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deroules_versions (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  numero SMALLINT UNSIGNED NOT NULL,
  contenu JSON NOT NULL,
  note VARCHAR(120) NULL,
  publie_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  publie_par CHAR(36) NULL,
  publie_par_nom VARCHAR(120) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deroule_version_entreprise_numero (entreprise_id, numero),
  KEY idx_deroule_version_entreprise (entreprise_id, publie_le),
  CONSTRAINT fk_deroule_version_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
