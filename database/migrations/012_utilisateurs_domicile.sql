-- Prime Logistics V1.3.x — Migration 012 : adresse de domicile rattachée au compte utilisateur.
-- Idempotente et relançable sans erreur : chaque étape vérifie l'état courant dans information_schema.

-- 1. Colonne domicile_libelle sur utilisateurs
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'domicile_libelle') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN domicile_libelle VARCHAR(200) NULL AFTER doit_changer_mdp',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Colonne domicile_lat sur utilisateurs
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'domicile_lat') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN domicile_lat DECIMAL(9,6) NULL AFTER domicile_libelle',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Colonne domicile_lng sur utilisateurs
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'domicile_lng') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN domicile_lng DECIMAL(9,6) NULL AFTER domicile_lat',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Colonne domicile_modifie_le sur utilisateurs
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'domicile_modifie_le') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN domicile_modifie_le DATETIME NULL AFTER domicile_lng',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
