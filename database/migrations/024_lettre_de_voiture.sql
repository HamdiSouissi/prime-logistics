-- Prime Logistics V1.6 — Migration 024 : lettre de voiture (transport routier intérieur de marchandises).
-- Idempotente et relançable : CREATE TABLE IF NOT EXISTS ; colonne ajoutée seulement si absente.
-- Conservation : 2 ans (ni purge.php ni la suppression d'une tournée n'effacent une lettre : les liens passent à NULL).

CREATE TABLE IF NOT EXISTS profils_transport (
  utilisateur_id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  conducteur_nom VARCHAR(80) NULL,
  conducteur_prenom VARCHAR(80) NULL,
  conducteur_telephone VARCHAR(30) NULL,
  immatriculation VARCHAR(20) NULL,
  marque_modele VARCHAR(80) NULL,
  type_vehicule VARCHAR(60) NULL,
  remorque_immatriculation VARCHAR(20) NULL,
  ptac_kg INT UNSIGNED NULL,
  charge_utile_kg INT UNSIGNED NULL,
  temperature_consigne VARCHAR(30) NULL,
  societe_nom VARCHAR(120) NULL,
  societe_adresse VARCHAR(200) NULL,
  societe_cp VARCHAR(10) NULL,
  societe_ville VARCHAR(80) NULL,
  societe_siren VARCHAR(9) NULL,
  societe_tva VARCHAR(20) NULL,
  societe_licence VARCHAR(60) NULL,
  societe_telephone VARCHAR(30) NULL,
  societe_email VARCHAR(120) NULL,
  expediteur_nom VARCHAR(120) NULL,
  chargement_adresse VARCHAR(250) NULL,
  marchandise_nature VARCHAR(120) NULL,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (utilisateur_id),
  KEY idx_pt_entreprise (entreprise_id),
  CONSTRAINT fk_pt_utilisateur FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs (id) ON DELETE CASCADE,
  CONSTRAINT fk_pt_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Valeurs communes réglées par le bureau (transporteur, expéditeur, lieu de chargement, nature).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'entreprises' AND COLUMN_NAME = 'transport_defaut') = 0,
    'ALTER TABLE entreprises ADD COLUMN transport_defaut JSON NULL',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Copie figée complète de chaque lettre ; les liens passent à NULL (jamais effacés) si la tournée disparaît.
CREATE TABLE IF NOT EXISTS lettres_voiture (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  numero VARCHAR(20) NOT NULL,
  type ENUM('tournee','point') NOT NULL,
  tournee_id CHAR(36) NULL,
  affectation_id CHAR(36) NULL,
  arret_id CHAR(36) NULL,
  lieu_id CHAR(36) NULL,
  chauffeur_id CHAR(36) NULL,
  date_transport DATE NOT NULL,
  donnees JSON NOT NULL,
  empreinte CHAR(40) NOT NULL,
  statut ENUM('valide','remplacee') NOT NULL DEFAULT 'valide',
  remplacee_par CHAR(36) NULL,
  etabli_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  etabli_par CHAR(36) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lv_numero (entreprise_id, numero),
  KEY idx_lv_tournee (entreprise_id, tournee_id),
  KEY idx_lv_affectation (entreprise_id, affectation_id),
  KEY idx_lv_chauffeur (entreprise_id, chauffeur_id, date_transport),
  CONSTRAINT fk_lv_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_lv_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE SET NULL,
  CONSTRAINT fk_lv_affectation FOREIGN KEY (affectation_id) REFERENCES affectations (id) ON DELETE SET NULL,
  CONSTRAINT fk_lv_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE SET NULL,
  CONSTRAINT fk_lv_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_lv_chauffeur FOREIGN KEY (chauffeur_id) REFERENCES utilisateurs (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
