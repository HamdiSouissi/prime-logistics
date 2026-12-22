-- Prime Logistics V1.7 — Migration 025 : inscription, essai, forfaits, paiement, factures, administration.
-- Idempotente et relançable : CREATE TABLE IF NOT EXISTS ; colonnes ajoutées seulement si absentes.
-- Règle : toutes les entreprises déjà présentes reçoivent un abonnement « interne » sans fin (jamais limitées).

-- 1. Données de l'entreprise (inscription, factures).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'siren') = 0,
    'ALTER TABLE entreprises ADD COLUMN siren CHAR(9) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'adresse_siege') = 0,
    'ALTER TABLE entreprises ADD COLUMN adresse_siege VARCHAR(200) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'tva_intra') = 0,
    'ALTER TABLE entreprises ADD COLUMN tva_intra VARCHAR(20) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'telephone') = 0,
    'ALTER TABLE entreprises ADD COLUMN telephone VARCHAR(40) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'email_facturation') = 0,
    'ALTER TABLE entreprises ADD COLUMN email_facturation VARCHAR(190) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'type_livraison') = 0,
    "ALTER TABLE entreprises ADD COLUMN type_livraison ENUM('magasins','boutiques','les_deux') NULL",
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND INDEX_NAME = 'idx_entreprise_siren') = 0,
    'ALTER TABLE entreprises ADD KEY idx_entreprise_siren (siren)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Abonnement de chaque entreprise.
CREATE TABLE IF NOT EXISTS abonnements (
  entreprise_id CHAR(36) NOT NULL,
  forfait ENUM('interne','essai','essentiel','pro','frais') NOT NULL DEFAULT 'interne',
  periodicite ENUM('mensuel','annuel') NULL,
  chauffeurs_max SMALLINT UNSIGNED NULL,
  debut_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fin_le DATETIME NULL,
  prolonge TINYINT(1) NOT NULL DEFAULT 0,
  fondateur TINYINT(1) NOT NULL DEFAULT 0,
  mode ENUM('aucun','stripe','manuel','offert') NOT NULL DEFAULT 'aucun',
  desactive_le DATETIME NULL,
  desactive_motif ENUM('paiement','demande','usage','autre') NULL,
  desactive_message VARCHAR(500) NULL,
  stripe_client VARCHAR(64) NULL,
  stripe_abonnement VARCHAR(64) NULL,
  stripe_statut VARCHAR(30) NULL,
  stripe_maj_le DATETIME NULL,
  stripe_echeancier VARCHAR(64) NULL,
  moyen_paiement VARCHAR(60) NULL,
  impaye_depuis DATETIME NULL,
  resiliation_le DATETIME NULL,
  forfait_prevu ENUM('essentiel','pro','frais') NULL,
  periodicite_prevue ENUM('mensuel','annuel') NULL,
  chauffeurs_prevus SMALLINT UNSIGNED NULL,
  prevu_le DATETIME NULL,
  tournees_creees INT UNSIGNED NOT NULL DEFAULT 0,
  rappel_j10_le DATETIME NULL,
  rappel_j13_le DATETIME NULL,
  rappel_fin_le DATETIME NULL,
  rappel_suppression_le DATETIME NULL,
  rappel_echeance_15_le DATETIME NULL,
  rappel_echeance_3_le DATETIME NULL,
  PRIMARY KEY (entreprise_id),
  UNIQUE KEY uq_abonnement_client (stripe_client),
  UNIQUE KEY uq_abonnement_stripe (stripe_abonnement),
  CONSTRAINT fk_abonnement_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO abonnements (entreprise_id, forfait, mode, fin_le)
SELECT id, 'interne', 'aucun', NULL FROM entreprises;

-- 3. Inscriptions en attente du code.
CREATE TABLE IF NOT EXISTS inscriptions (
  id CHAR(36) NOT NULL,
  siren CHAR(9) NOT NULL,
  nom_entreprise VARCHAR(120) NOT NULL,
  adresse_siege VARCHAR(200) NOT NULL,
  depot_label VARCHAR(200) NULL,
  depot_lat DECIMAL(9,7) NULL,
  depot_lng DECIMAL(10,7) NULL,
  chauffeurs SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  type_livraison ENUM('magasins','boutiques','les_deux') NULL,
  contact_nom VARCHAR(120) NOT NULL,
  telephone VARCHAR(40) NULL,
  email VARCHAR(190) NOT NULL,
  compte_existant TINYINT(1) NOT NULL DEFAULT 0,
  code_hash CHAR(64) NOT NULL,
  essais_code TINYINT UNSIGNED NOT NULL DEFAULT 0,
  envois TINYINT UNSIGNED NOT NULL DEFAULT 1,
  envois_depuis DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dernier_envoi DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  password_hash VARCHAR(255) NOT NULL,
  cgv_version VARCHAR(20) NOT NULL,
  cgv_acceptees_le DATETIME NOT NULL,
  ip_hash CHAR(64) NOT NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expire_le DATETIME NOT NULL,
  utilisee_le DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_inscription_ip (ip_hash, cree_le),
  KEY idx_inscription_email (email, cree_le),
  KEY idx_inscription_expiration (expire_le)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Un seul essai par SIREN : survit à la suppression de l'entreprise.
CREATE TABLE IF NOT EXISTS essais_siren (
  siren CHAR(9) NOT NULL,
  premier_essai_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (siren)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Liens de mot de passe (invitation, oubli, administration).
CREATE TABLE IF NOT EXISTS liens_mdp (
  token_hash CHAR(64) NOT NULL,
  utilisateur_id CHAR(36) NOT NULL,
  origine ENUM('invitation','oubli','administration') NOT NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expire_le DATETIME NOT NULL,
  utilise_le DATETIME NULL,
  PRIMARY KEY (token_hash),
  KEY idx_lien_utilisateur (utilisateur_id, cree_le),
  CONSTRAINT fk_lien_utilisateur FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Événements Stripe déjà reçus (idempotence du webhook).
CREATE TABLE IF NOT EXISTS stripe_evenements (
  id VARCHAR(255) NOT NULL,
  type VARCHAR(80) NOT NULL,
  recu_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  traite_le DATETIME NULL,
  erreur VARCHAR(500) NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Factures : conservées 10 ans, même après la suppression de l'entreprise.
CREATE TABLE IF NOT EXISTS factures (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NULL,
  numero VARCHAR(20) NOT NULL,
  type ENUM('facture','avoir') NOT NULL DEFAULT 'facture',
  facture_origine_id CHAR(36) NULL,
  stripe_facture VARCHAR(100) NULL,
  emise_le DATETIME NOT NULL,
  periode_debut DATE NULL,
  periode_fin DATE NULL,
  total_ht INT NOT NULL,
  tva_taux DECIMAL(5,2) NOT NULL,
  total_tva INT NOT NULL,
  total_ttc INT NOT NULL,
  statut ENUM('en_cours','payee','echec','annulee') NOT NULL DEFAULT 'en_cours',
  payee_le DATETIME NULL,
  donnees JSON NOT NULL,
  envoyee_le DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_facture_numero (numero),
  UNIQUE KEY uq_facture_stripe (stripe_facture),
  KEY idx_facture_entreprise (entreprise_id, emise_le),
  CONSTRAINT fk_facture_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS factures_compteurs (
  type ENUM('facture','avoir') NOT NULL,
  annee SMALLINT UNSIGNED NOT NULL,
  dernier INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (type, annee)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Journal d'administration : sans clé étrangère, il survit aux suppressions.
CREATE TABLE IF NOT EXISTS administration_journal (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  auteur_id CHAR(36) NULL,
  auteur_nom VARCHAR(120) NULL,
  action VARCHAR(60) NOT NULL,
  entreprise_id CHAR(36) NULL,
  utilisateur_id CHAR(36) NULL,
  avant JSON NULL,
  apres JSON NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  email_statut ENUM('sans','envoye','echec') NOT NULL DEFAULT 'sans',
  email_donnees JSON NULL,
  PRIMARY KEY (id),
  KEY idx_journal_entreprise (entreprise_id, cree_le),
  KEY idx_journal_utilisateur (utilisateur_id, cree_le)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Compteur mensuel des requêtes TomTom par entreprise.
CREATE TABLE IF NOT EXISTS trafic_compteurs (
  entreprise_id CHAR(36) NOT NULL,
  mois CHAR(7) NOT NULL,
  requetes INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (entreprise_id, mois),
  CONSTRAINT fk_trafic_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Comptes : droit « propriétaire » (Prime Logistics) et changement d'entreprise.
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'proprietaire') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN proprietaire TINYINT(1) NOT NULL DEFAULT 0',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'deplace_vers') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN deplace_vers CHAR(36) NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- « Bien démarrer » : fermeture mémorisée par compte.
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs' AND COLUMN_NAME = 'demarrage_ferme_le') = 0,
    'ALTER TABLE utilisateurs ADD COLUMN demarrage_ferme_le DATETIME NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
