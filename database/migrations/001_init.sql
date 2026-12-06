-- Prime Logistics V1.2 — Migration 001 : structure initiale.
-- Dérive de docs/SCHEMA-MySQL.sql (V1.1) complétée : comptes, sessions, réglages
-- d'entreprise, planning, événements de synchronisation. InnoDB, utf8mb4_unicode_ci,
-- identifiants CHAR(36) (UUID fournis par le serveur ou le téléphone).

CREATE TABLE entreprises (
  id CHAR(36) NOT NULL,
  nom VARCHAR(120) NOT NULL,
  -- Réglages de l'entreprise (modifiables par admin et dispatcher).
  depot_label VARCHAR(200) NULL,
  depot_lat DECIMAL(9,7) NULL,
  depot_lng DECIMAL(10,7) NULL,
  retour_depot_defaut TINYINT(1) NOT NULL DEFAULT 0,
  duree_magasin_min SMALLINT UNSIGNED NOT NULL DEFAULT 20,
  duree_boutique_min SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  heure_depart_habituelle TIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE utilisateurs (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  nom VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','dispatcher','chauffeur') NOT NULL DEFAULT 'chauffeur',
  actif TINYINT(1) NOT NULL DEFAULT 1,
  doit_changer_mdp TINYINT(1) NOT NULL DEFAULT 0,
  derniere_connexion DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_utilisateur_email (entreprise_id, email),
  CONSTRAINT fk_utilisateur_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  utilisateur_id CHAR(36) NOT NULL,
  user_agent VARCHAR(180) NULL,
  expire_le DATETIME NOT NULL,
  derniere_activite DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_session_token (token_hash),
  KEY idx_session_utilisateur (utilisateur_id),
  KEY idx_session_expiration (expire_le),
  CONSTRAINT fk_session_utilisateur FOREIGN KEY (utilisateur_id)
    REFERENCES utilisateurs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tentatives_connexion (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  entreprise_id CHAR(36) NULL,
  email VARCHAR(190) NULL,
  ip VARCHAR(45) NOT NULL,
  reussie TINYINT(1) NOT NULL DEFAULT 0,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tentative_email (email, cree_le),
  KEY idx_tentative_ip (ip, cree_le)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE lieux (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  nom VARCHAR(200) NOT NULL,
  adresse VARCHAR(255) NULL,
  lat DECIMAL(9,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  type ENUM('magasin','boutique') NOT NULL DEFAULT 'magasin',
  enseigne ENUM('carrefour-city','franprix','monoprix','intermarche','g20','auchan','autre') NULL,
  creneau_debut TIME NULL,
  creneau_fin TIME NULL,
  duree_apprise_min SMALLINT UNSIGNED NULL,
  nb_passages SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  favori TINYINT(1) NOT NULL DEFAULT 0,
  nb_utilisations INT UNSIGNED NOT NULL DEFAULT 0,
  derniere_utilisation DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lieu_entreprise (entreprise_id),
  KEY idx_lieu_proximite (entreprise_id, lat, lng),
  CONSTRAINT fk_lieu_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tournees_types (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  nom VARCHAR(120) NOT NULL,
  dernier_chargement DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_type_entreprise (entreprise_id),
  CONSTRAINT fk_type_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tournees_types_lieux (
  tournee_type_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  archive TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (tournee_type_id, position),
  UNIQUE KEY uq_type_lieu (tournee_type_id, lieu_id),
  CONSTRAINT fk_ttl_type FOREIGN KEY (tournee_type_id)
    REFERENCES tournees_types (id) ON DELETE CASCADE,
  CONSTRAINT fk_ttl_lieu FOREIGN KEY (lieu_id)
    REFERENCES lieux (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Affectation d'une tournée type à un chauffeur pour une date (le planning).
CREATE TABLE affectations (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  date DATE NOT NULL,
  tournee_type_id CHAR(36) NOT NULL,
  chauffeur_id CHAR(36) NOT NULL,
  depart_prevu TIME NULL,
  statut ENUM('prevue','en_cours','terminee','non_faite') NOT NULL DEFAULT 'prevue',
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  -- Un chauffeur peut avoir plusieurs affectations le même jour : pas de clé
  -- unique, l'interface affiche seulement l'avertissement d'occupation.
  KEY idx_affectation_date (entreprise_id, date),
  KEY idx_affectation_chauffeur (entreprise_id, chauffeur_id, date),
  CONSTRAINT fk_affectation_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_affectation_type FOREIGN KEY (tournee_type_id)
    REFERENCES tournees_types (id) ON DELETE CASCADE,
  CONSTRAINT fk_affectation_chauffeur FOREIGN KEY (chauffeur_id)
    REFERENCES utilisateurs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tournees (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  chauffeur_id CHAR(36) NULL,
  affectation_id CHAR(36) NULL,
  tournee_type_id CHAR(36) NULL,
  tournee_type_nom VARCHAR(120) NULL,
  date DATE NOT NULL,
  depart_prevu TIME NULL,
  depart_reel DATETIME NULL,
  fin_reelle DATETIME NULL,
  retour_depot TINYINT(1) NOT NULL DEFAULT 0,
  distance_m INT UNSIGNED NULL,
  conduite_s INT UNSIGNED NULL,
  sur_place_s INT UNSIGNED NULL,
  pauses_s INT UNSIGNED NOT NULL DEFAULT 0,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tournee_entreprise (entreprise_id, date),
  KEY idx_tournee_chauffeur (chauffeur_id, date),
  CONSTRAINT fk_tournee_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_tournee_chauffeur FOREIGN KEY (chauffeur_id)
    REFERENCES utilisateurs (id) ON DELETE SET NULL,
  CONSTRAINT fk_tournee_affectation FOREIGN KEY (affectation_id)
    REFERENCES affectations (id) ON DELETE SET NULL,
  CONSTRAINT fk_tournee_type FOREIGN KEY (tournee_type_id)
    REFERENCES tournees_types (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE arrets (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  statut ENUM('prevu','fait','echec','saute') NOT NULL DEFAULT 'prevu',
  arrivee_prevue DATETIME NULL,
  arrivee_reelle DATETIME NULL,
  fin_sur_place DATETIME NULL,
  -- Position au moment de « Arrivé » et de « Terminé » ; purgées à NULL
  -- après 12 mois (les heures et statuts restent).
  arrivee_lat DECIMAL(9,7) NULL,
  arrivee_lng DECIMAL(10,7) NULL,
  fin_lat DECIMAL(9,7) NULL,
  fin_lng DECIMAL(10,7) NULL,
  duree_s INT UNSIGNED NULL,
  retard_min SMALLINT NULL,
  motif_echec VARCHAR(120) NULL,
  note VARCHAR(500) NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_arret_tournee (tournee_id, position),
  KEY idx_arret_entreprise (entreprise_id),
  CONSTRAINT fk_arret_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_arret_tournee FOREIGN KEY (tournee_id)
    REFERENCES tournees (id) ON DELETE CASCADE,
  CONSTRAINT fk_arret_lieu FOREIGN KEY (lieu_id)
    REFERENCES lieux (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pauses (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NOT NULL,
  motif ENUM('dejeuner','essence','autre') NOT NULL DEFAULT 'autre',
  debut DATETIME NOT NULL,
  fin DATETIME NULL,
  duree_s INT UNSIGNED NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pause_tournee (tournee_id, debut),
  CONSTRAINT fk_pause_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_pause_tournee FOREIGN KEY (tournee_id)
    REFERENCES tournees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Événements terrain envoyés par le téléphone (tours.sync). L'UUID est fourni par
-- le téléphone et sert de clé primaire : idempotence garantie (déjà reçu = ignoré).
CREATE TABLE evenements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  utilisateur_id CHAR(36) NULL,
  tournee_id CHAR(36) NULL,
  arret_id CHAR(36) NULL,
  type VARCHAR(40) NOT NULL,
  contenu JSON NULL,
  heure_telephone DATETIME NULL,
  recu_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_evenement_entreprise (entreprise_id, recu_le),
  KEY idx_evenement_tournee (tournee_id),
  CONSTRAINT fk_evenement_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_evenement_tournee FOREIGN KEY (tournee_id)
    REFERENCES tournees (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- schema_migrations est créée par scripts/migrate.php (appliquée avant la 001).
