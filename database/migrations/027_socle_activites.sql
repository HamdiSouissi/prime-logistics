-- Prime Logistics V1.7.0.1 — Migration 027 : activité et forfait séparés, réglages rangés par activité.
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

-- 1. Activité de la tournée : écrite à sa création, jamais modifiée ensuite.
SET @neuf := (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'activite');
SET @sql := IF(@neuf, 'ALTER TABLE tournees ADD COLUMN activite VARCHAR(40) NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Reprise de l'existant d'après les protocoles suivis (colis, puis produits frais, puis dépose).
UPDATE tournees t SET t.activite = 'colis' WHERE t.activite IS NULL AND EXISTS (
  SELECT 1 FROM arrets a JOIN livraisons l ON l.arret_id = a.id JOIN protocoles p ON p.id = l.protocole_id
  WHERE a.tournee_id = t.id AND p.code LIKE 'colis\_%');
UPDATE tournees t SET t.activite = 'produits_frais' WHERE t.activite IS NULL AND (EXISTS (
  SELECT 1 FROM arrets a JOIN livraisons l ON l.arret_id = a.id JOIN protocoles p ON p.id = l.protocole_id
  WHERE a.tournee_id = t.id AND p.code = 'produits_frais_magasin')
  OR EXISTS (SELECT 1 FROM chargements c JOIN protocoles p ON p.id = c.protocole_id WHERE c.tournee_id = t.id AND p.code = 'chargement_depot'));
-- Une dépose seule est aussi le déroulé « boutique » des produits frais.
UPDATE tournees t JOIN entreprises e ON e.id = t.entreprise_id
  SET t.activite = IF(e.activite = 'produits_frais', 'produits_frais', 'depose')
  WHERE t.activite IS NULL AND EXISTS (
    SELECT 1 FROM arrets a JOIN livraisons l ON l.arret_id = a.id JOIN protocoles p ON p.id = l.protocole_id
    WHERE a.tournee_id = t.id AND p.code = 'depose_boutique');

-- 2. Réglages rangés par activité (les colonnes de « entreprises » restent les valeurs actives).
CREATE TABLE IF NOT EXISTS activites_reglages (
  entreprise_id CHAR(36) NOT NULL,
  activite VARCHAR(40) NOT NULL,
  duree_magasin_min SMALLINT UNSIGNED NULL,
  duree_boutique_min SMALLINT UNSIGNED NULL,
  motifs_bl JSON NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (entreprise_id, activite),
  CONSTRAINT fk_reglage_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Type de chaque point, rangé par activité (« lieux.type » reste la valeur active).
CREATE TABLE IF NOT EXISTS lieux_types_activite (
  lieu_id CHAR(36) NOT NULL,
  activite VARCHAR(40) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  type ENUM('magasin','boutique') NOT NULL,
  PRIMARY KEY (lieu_id, activite),
  KEY idx_lieu_type_entreprise (entreprise_id, activite),
  CONSTRAINT fk_lta_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE,
  CONSTRAINT fk_lta_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Chargements : un par tournée et par sens. La nouvelle clé existe avant de retirer l'ancienne
--    (la clé étrangère sur la tournée s'appuie dessus).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chargements' AND COLUMN_NAME = 'reponses') = 0,
    'ALTER TABLE chargements ADD COLUMN reponses JSON NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chargements' AND COLUMN_NAME = 'type') = 0,
    "ALTER TABLE chargements ADD COLUMN type ENUM('depart','retour') NOT NULL DEFAULT 'depart'",
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chargements' AND INDEX_NAME = 'uq_chargement_tournee_type') = 0,
    'ALTER TABLE chargements ADD UNIQUE KEY uq_chargement_tournee_type (tournee_id, type)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chargements' AND INDEX_NAME = 'uq_chargement_tournee') > 0,
    'ALTER TABLE chargements DROP INDEX uq_chargement_tournee',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Protocoles : personnalisation et empreinte du modèle. Les reprises ne tournent qu'à la création
--    des colonnes (ensuite, une version 2 peut venir d'un modèle mis à jour).
SET @neuf := (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'protocoles' AND COLUMN_NAME = 'personnalise');

-- 6. « Dépose » devient une activité : c'est le déroulé actuel des forfaits Pro sans activité.
UPDATE entreprises e JOIN abonnements a ON a.entreprise_id = e.id
  SET e.activite = 'depose' WHERE @neuf AND e.activite IS NULL AND a.forfait = 'pro';

-- Les motifs enregistrés chez une entreprise « Colis » venaient des produits frais : ils y retournent.
INSERT IGNORE INTO activites_reglages (entreprise_id, activite, motifs_bl)
  SELECT id, 'produits_frais', motifs_bl FROM entreprises WHERE @neuf AND activite = 'colis' AND motifs_bl IS NOT NULL;
UPDATE entreprises SET motifs_bl = NULL WHERE @neuf AND activite = 'colis';

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'protocoles' AND COLUMN_NAME = 'modele_empreinte') = 0,
    'ALTER TABLE protocoles ADD COLUMN modele_empreinte CHAR(40) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(@neuf, 'ALTER TABLE protocoles ADD COLUMN personnalise TINYINT(1) NOT NULL DEFAULT 0', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(@neuf,
    'UPDATE protocoles p JOIN (SELECT DISTINCT entreprise_id, code FROM protocoles WHERE version > 1) v
       ON v.entreprise_id = p.entreprise_id AND v.code = p.code SET p.personnalise = 1',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
