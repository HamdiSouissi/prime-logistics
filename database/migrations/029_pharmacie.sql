-- Prime Logistics V1.7.0.3 — Migration 029 : pharmacie (zones et scellés des bacs, signalements, conservation).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'zone') = 0,
  'ALTER TABLE unites ADD COLUMN zone VARCHAR(40) NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'surveille') = 0,
  'ALTER TABLE unites ADD COLUMN surveille TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'scelle_depart') = 0,
  'ALTER TABLE unites ADD COLUMN scelle_depart ENUM(''intact'',''rompu'',''absent'') NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'scelle_arrivee') = 0,
  'ALTER TABLE unites ADD COLUMN scelle_arrivee ENUM(''intact'',''rompu'',''absent'') NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'rendu_le') = 0,
  'ALTER TABLE unites ADD COLUMN rendu_le DATETIME NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'fiches_conservation_ans') = 0,
  'ALTER TABLE entreprises ADD COLUMN fiches_conservation_ans TINYINT UNSIGNED NOT NULL DEFAULT 5', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- « livraison_id », « chargement_id » et « media_id » sans clé étrangère : le signalement peut arriver avant.
CREATE TABLE IF NOT EXISTS signalements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  type ENUM('temperature','scelle') NOT NULL,
  moment ENUM('chargement','livraison') NOT NULL,
  tournee_id CHAR(36) NULL,
  arret_id CHAR(36) NULL,
  lieu_id CHAR(36) NULL,
  chauffeur_id CHAR(36) NULL,
  livraison_id CHAR(36) NULL,
  chargement_id CHAR(36) NULL,
  media_id CHAR(36) NULL,
  lieu_nom VARCHAR(160) NULL,
  tournee_nom VARCHAR(120) NULL,
  chauffeur_nom VARCHAR(120) NULL,
  arret_position SMALLINT UNSIGNED NULL,
  zone VARCHAR(40) NULL,
  zone_libelle VARCHAR(40) NULL,
  seuil_min DECIMAL(4,1) NULL,
  seuil_max DECIMAL(4,1) NULL,
  valeur DECIMAL(4,1) NULL,
  bacs JSON NULL,
  decision ENUM('refuse','accepte','laisse') NULL,
  note VARCHAR(200) NULL,
  releve_le DATETIME NOT NULL,
  statut ENUM('nouveau','en_cours','clos') NOT NULL DEFAULT 'nouveau',
  suite VARCHAR(500) NULL,
  clos_le DATETIME NULL,
  clos_par_nom VARCHAR(120) NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_signalement_statut (entreprise_id, statut, releve_le),
  KEY idx_signalement_tournee (entreprise_id, tournee_id),
  CONSTRAINT fk_signal_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_signal_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE SET NULL,
  CONSTRAINT fk_signal_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE SET NULL,
  CONSTRAINT fk_signal_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_signal_chauffeur FOREIGN KEY (chauffeur_id) REFERENCES utilisateurs (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Suivi : on ajoute des lignes, on n'en modifie et n'en supprime aucune.
CREATE TABLE IF NOT EXISTS signalements_suivi (
  id CHAR(36) NOT NULL,
  signalement_id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  genre ENUM('signale','prevenu','ouvert','corrige','clos') NOT NULL,
  auteur_nom VARCHAR(120) NULL,
  detail VARCHAR(200) NULL,
  fait_le DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_suivi_signalement (signalement_id, fait_le),
  CONSTRAINT fk_suivi_signalement FOREIGN KEY (signalement_id) REFERENCES signalements (id) ON DELETE CASCADE,
  CONSTRAINT fk_suivi_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
