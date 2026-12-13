-- Prime Logistics V1.3.2 — Migration 010 : archivage réel des points et suppression définitive.
-- Idempotente et relançable sans erreur : chaque étape vérifie l'état courant dans information_schema.

-- 1. Colonne archive sur lieux
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lieux' AND COLUMN_NAME = 'archive') = 0,
    'ALTER TABLE lieux ADD COLUMN archive TINYINT(1) NOT NULL DEFAULT 0 AFTER favori',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Index idx_lieu_entreprise_archive sur lieux
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lieux' AND INDEX_NAME = 'idx_lieu_entreprise_archive') = 0,
    'ALTER TABLE lieux ADD KEY idx_lieu_entreprise_archive (entreprise_id, archive, nom)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Colonne lieu_nom sur arrets
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets' AND COLUMN_NAME = 'lieu_nom') = 0,
    'ALTER TABLE arrets ADD COLUMN lieu_nom VARCHAR(60) NULL AFTER lieu_id',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Colonne lieu_adresse sur arrets
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets' AND COLUMN_NAME = 'lieu_adresse') = 0,
    'ALTER TABLE arrets ADD COLUMN lieu_adresse VARCHAR(255) NULL AFTER lieu_nom',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Backfill des arrêts existants
UPDATE arrets a
JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
SET a.lieu_nom = COALESCE(a.lieu_nom, l.nom),
    a.lieu_adresse = COALESCE(a.lieu_adresse, l.adresse)
WHERE a.lieu_nom IS NULL OR a.lieu_adresse IS NULL;

-- 6. Retrait de fk_arret_lieu uniquement si elle n'est pas déjà en ON DELETE SET NULL
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets'
       AND CONSTRAINT_NAME = 'fk_arret_lieu' AND DELETE_RULE <> 'SET NULL') > 0,
    'ALTER TABLE arrets DROP FOREIGN KEY fk_arret_lieu',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 7. arrets.lieu_id nullable si encore NOT NULL
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets'
       AND COLUMN_NAME = 'lieu_id' AND IS_NULLABLE = 'NO') > 0,
    'ALTER TABLE arrets MODIFY COLUMN lieu_id CHAR(36) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 8. Recréation de fk_arret_lieu en ON DELETE SET NULL si absente
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets'
       AND CONSTRAINT_NAME = 'fk_arret_lieu' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0,
    'ALTER TABLE arrets ADD CONSTRAINT fk_arret_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
