-- Prime Logistics V1.7.0.5 — Migration 031 : collecte & enlèvement (demandes, séries, bordereaux, déchargement au dépôt, écarts, motifs d'échec par activité).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

CREATE TABLE IF NOT EXISTS demandes_series (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  jour_semaine TINYINT UNSIGNED NOT NULL,
  creneau_debut TIME NULL,
  creneau_fin TIME NULL,
  email VARCHAR(160) NULL,
  consigne VARCHAR(200) NULL,
  unites JSON NOT NULL,
  debut DATE NOT NULL,
  arretee_le DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  modifie_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_demande_serie_entreprise (entreprise_id, arretee_le),
  KEY idx_demande_serie_lieu (entreprise_id, lieu_id),
  CONSTRAINT fk_demande_serie_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_demande_serie_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS demandes_enlevement (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  date DATE NOT NULL,
  creneau_debut TIME NULL,
  creneau_fin TIME NULL,
  email VARCHAR(160) NULL,
  consigne VARCHAR(200) NULL,
  serie_id CHAR(36) NULL,
  statut ENUM('active','annulee') NOT NULL DEFAULT 'active',
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  modifie_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_demande_entreprise_lieu_date (entreprise_id, lieu_id, date),
  KEY idx_demande_entreprise_date (entreprise_id, date, statut),
  KEY idx_demande_serie (serie_id, date),
  CONSTRAINT fk_demande_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_demande_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE,
  CONSTRAINT fk_demande_serie FOREIGN KEY (serie_id) REFERENCES demandes_series (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bordereaux (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  livraison_id CHAR(36) NOT NULL,
  numero VARCHAR(40) NOT NULL,
  email VARCHAR(160) NULL,
  envoye_le DATETIME NULL,
  tentatives TINYINT UNSIGNED NOT NULL DEFAULT 0,
  derniere_tentative_le DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bordereau_livraison (livraison_id),
  UNIQUE KEY uq_bordereau_numero (entreprise_id, numero),
  KEY idx_bordereau_envoi (entreprise_id, envoye_le, tentatives),
  CONSTRAINT fk_bordereau_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_bordereau_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'demande_id') = 0,
  'ALTER TABLE unites ADD COLUMN demande_id CHAR(36) NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND INDEX_NAME = 'idx_unite_demande') = 0,
  'ALTER TABLE unites ADD KEY idx_unite_demande (demande_id)', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND CONSTRAINT_NAME = 'fk_unite_demande') = 0,
  'ALTER TABLE unites ADD CONSTRAINT fk_unite_demande FOREIGN KEY (demande_id) REFERENCES demandes_enlevement (id) ON DELETE SET NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'depot_etat') = 0,
  'ALTER TABLE unites ADD COLUMN depot_etat ENUM(''decharge'',''remis_tiers'',''introuvable'') NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'depot_le') = 0,
  'ALTER TABLE unites ADD COLUMN depot_le DATETIME NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites' AND COLUMN_NAME = 'depot_note') = 0,
  'ALTER TABLE unites ADD COLUMN depot_note VARCHAR(200) NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements' AND COLUMN_NAME = 'type' AND COLUMN_TYPE LIKE '%ecart%') = 0,
  'ALTER TABLE signalements MODIFY COLUMN type ENUM(''temperature'',''scelle'',''reserve'',''ecart'') NOT NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements' AND COLUMN_NAME = 'moment' AND COLUMN_TYPE LIKE '%depot%') = 0,
  'ALTER TABLE signalements MODIFY COLUMN moment ENUM(''chargement'',''livraison'',''depot'') NOT NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements_suivi' AND COLUMN_NAME = 'genre' AND COLUMN_TYPE LIKE '%retrouve%') = 0,
  'ALTER TABLE signalements_suivi MODIFY COLUMN genre ENUM(''signale'',''prevenu'',''ouvert'',''corrige'',''clos'',''signe'',''lettre'',''retrouve'') NOT NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'activites_reglages' AND COLUMN_NAME = 'motifs_echec') = 0,
  'ALTER TABLE activites_reglages ADD COLUMN motifs_echec JSON NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
