-- Prime Logistics V1.7.0.1 — Migration 026 : unités scannées (colis, bacs, palettes, contenants).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

CREATE TABLE IF NOT EXISTS unites (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NULL,
  tournee_id CHAR(36) NULL,
  arret_id CHAR(36) NULL,
  date DATE NOT NULL,
  sens ENUM('livraison','collecte') NOT NULL DEFAULT 'livraison',
  nature ENUM('colis','bac','palette','contenant') NOT NULL DEFAULT 'colis',
  code VARCHAR(64) NOT NULL,
  libelle VARCHAR(160) NULL,
  poids_g INT UNSIGNED NULL,
  statut ENUM('attendu','charge','manquant','livre','refuse','avarie','retour','collecte') NOT NULL DEFAULT 'attendu',
  motif VARCHAR(60) NULL,
  note VARCHAR(200) NULL,
  source ENUM('import','saisie','scan') NOT NULL,
  statut_le DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_unite_jour (entreprise_id, date, code),
  KEY idx_unite_lieu (entreprise_id, date, lieu_id),
  KEY idx_unite_tournee (entreprise_id, tournee_id),
  CONSTRAINT fk_unite_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_unite_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_unite_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE SET NULL,
  CONSTRAINT fk_unite_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
