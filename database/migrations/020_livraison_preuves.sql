-- Prime Logistics V1.4 — Migration 020 : livraison & preuves (protocoles, chargement, livraisons, photos, produits, préparation).
-- Idempotente et relançable sans erreur : chaque ALTER vérifie l'état courant dans information_schema.

-- 1. Colonne numero sur lieux
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lieux' AND COLUMN_NAME = 'numero') = 0,
    'ALTER TABLE lieux ADD COLUMN numero VARCHAR(30) NULL AFTER nom',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Rôle preparateur sur utilisateurs
SET @sql := IF(
    (SELECT COALESCE(COLUMN_TYPE, '') FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'role') NOT LIKE '%preparateur%',
    "ALTER TABLE utilisateurs MODIFY role ENUM('admin','dispatcher','chauffeur','preparateur') NOT NULL DEFAULT 'chauffeur'",
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Colonne activite sur entreprises
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'activite') = 0,
    'ALTER TABLE entreprises ADD COLUMN activite VARCHAR(40) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Colonne motifs_bl sur entreprises
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'motifs_bl') = 0,
    'ALTER TABLE entreprises ADD COLUMN motifs_bl JSON NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Colonne photos_conservation_j sur entreprises
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'photos_conservation_j') = 0,
    'ALTER TABLE entreprises ADD COLUMN photos_conservation_j SMALLINT UNSIGNED NOT NULL DEFAULT 90',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 6. Tables V1.4
CREATE TABLE IF NOT EXISTS protocoles (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  nom VARCHAR(120) NOT NULL,
  version SMALLINT UNSIGNED NOT NULL,
  definition JSON NOT NULL,
  actif TINYINT(1) NOT NULL DEFAULT 1,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_protocole_version (entreprise_id, code, version),
  KEY idx_protocole_actif (entreprise_id, code, actif),
  CONSTRAINT fk_protocole_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS protocoles_types_points (
  entreprise_id CHAR(36) NOT NULL,
  type_point ENUM('magasin','boutique') NOT NULL,
  protocole_code VARCHAR(40) NOT NULL,
  PRIMARY KEY (entreprise_id, type_point),
  CONSTRAINT fk_ptp_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chargements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NOT NULL,
  protocole_id CHAR(36) NOT NULL,
  debut DATETIME NOT NULL,
  fin DATETIME NULL,
  statut ENUM('en_cours','valide') NOT NULL DEFAULT 'en_cours',
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_chargement_tournee (tournee_id),
  CONSTRAINT fk_chargement_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_chargement_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chargement_cagettes (
  chargement_id CHAR(36) NOT NULL,
  arret_id CHAR(36) NOT NULL,
  nombre SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (chargement_id, arret_id),
  CONSTRAINT fk_cc_chargement FOREIGN KEY (chargement_id) REFERENCES chargements (id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS livraisons (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  arret_id CHAR(36) NOT NULL,
  protocole_id CHAR(36) NOT NULL,
  protocole_version SMALLINT UNSIGNED NOT NULL,
  statut ENUM('en_cours','verrouillee','echec') NOT NULL DEFAULT 'en_cours',
  etape_courante VARCHAR(10) NOT NULL,
  etapes_validees JSON NOT NULL,
  ouverte_le DATETIME NOT NULL,
  verrouille_le DATETIME NULL,
  responsable_nom VARCHAR(120) NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_livraison_arret (arret_id),
  KEY idx_livraison_entreprise (entreprise_id, statut),
  CONSTRAINT fk_livraison_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_livraison_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE CASCADE,
  CONSTRAINT fk_livraison_protocole FOREIGN KEY (protocole_id) REFERENCES protocoles (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS livraison_reponses (
  livraison_id CHAR(36) NOT NULL,
  etape VARCHAR(10) NOT NULL,
  action VARCHAR(40) NOT NULL,
  valeur JSON NOT NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (livraison_id, etape, action),
  CONSTRAINT fk_lr_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS livraison_lignes (
  id CHAR(36) NOT NULL,
  livraison_id CHAR(36) NOT NULL,
  type ENUM('perime','bl') NOT NULL,
  produit_id CHAR(36) NULL,
  code_barres VARCHAR(32) NULL,
  libelle VARCHAR(160) NOT NULL,
  qte_initiale SMALLINT UNSIGNED NULL,
  qte_finale SMALLINT UNSIGNED NOT NULL,
  motif VARCHAR(60) NULL,
  note VARCHAR(200) NULL,
  source ENUM('scan','recherche','preparation','ajout') NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_ll_livraison (livraison_id, type, position),
  CONSTRAINT fk_ll_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS medias (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  livraison_id CHAR(36) NULL,
  chargement_id CHAR(36) NULL,
  etape VARCHAR(10) NOT NULL,
  action VARCHAR(40) NOT NULL,
  type ENUM('photo','signature') NOT NULL,
  chemin VARCHAR(255) NULL,
  temperature DECIMAL(4,1) NULL,
  pris_le DATETIME NOT NULL,
  lat DECIMAL(9,7) NULL,
  lng DECIMAL(10,7) NULL,
  octets INT UNSIGNED NULL,
  recu_le DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_media_livraison (livraison_id),
  KEY idx_media_chargement (chargement_id),
  KEY idx_media_purge (entreprise_id, pris_le),
  CONSTRAINT fk_media_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS produits (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  code_barres VARCHAR(32) NOT NULL,
  libelle VARCHAR(160) NOT NULL,
  categorie VARCHAR(60) NULL,
  actif TINYINT(1) NOT NULL DEFAULT 1,
  cree_par_scan TINYINT(1) NOT NULL DEFAULT 0,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_produit_code (entreprise_id, code_barres),
  KEY idx_produit_maj (entreprise_id, maj_le),
  CONSTRAINT fk_produit_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS produits_imports (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  fichier VARCHAR(160) NOT NULL,
  nouveaux INT UNSIGNED NOT NULL,
  mis_a_jour INT UNSIGNED NOT NULL,
  erreurs JSON NOT NULL,
  importe_le DATETIME NOT NULL,
  importe_par CHAR(36) NULL,
  PRIMARY KEY (id),
  KEY idx_pi_entreprise (entreprise_id, importe_le),
  CONSTRAINT fk_pi_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS preparations (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NULL,
  affectation_id CHAR(36) NULL,
  lieu_id CHAR(36) NOT NULL,
  date DATE NOT NULL,
  statut ENUM('a_preparer','prepare') NOT NULL DEFAULT 'a_preparer',
  cagettes SMALLINT UNSIGNED NULL,
  prepare_par CHAR(36) NULL,
  prepare_le DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_preparation (entreprise_id, date, affectation_id, lieu_id),
  KEY idx_preparation_lieu (entreprise_id, lieu_id, date),
  CONSTRAINT fk_prep_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_prep_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS preparation_lignes (
  id CHAR(36) NOT NULL,
  preparation_id CHAR(36) NOT NULL,
  produit_id CHAR(36) NULL,
  code_barres VARCHAR(32) NULL,
  libelle VARCHAR(160) NOT NULL,
  quantite SMALLINT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_pl_preparation (preparation_id, position),
  CONSTRAINT fk_pl_preparation FOREIGN KEY (preparation_id) REFERENCES preparations (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
