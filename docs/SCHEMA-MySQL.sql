-- Prime Logistics V1.1 — Schéma MySQL de référence (non branché ; la V1.1 reste sans base).
-- Même structure que le stockage local du téléphone (public/assets/js/v11.js).
-- Encodage : utf8mb4. La V1.1 est mono-entreprise : entreprise_id est posé mais toujours NULL.

CREATE TABLE entreprises (
  id            CHAR(36)     NOT NULL,
  nom           VARCHAR(120) NOT NULL,
  cree_le       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE utilisateurs (
  id             CHAR(36)     NOT NULL,
  entreprise_id  CHAR(36)     NULL,
  nom            VARCHAR(120) NOT NULL,
  email          VARCHAR(190) NULL,
  cree_le        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_utilisateur_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lieu : stable (nom, adresse, coordonnées, type, enseigne, créneau par défaut,
-- durée apprise). Un lieu est réutilisé par plusieurs arrêts.
CREATE TABLE lieux (
  id                CHAR(36)      NOT NULL,
  entreprise_id     CHAR(36)      NULL,
  nom               VARCHAR(60)   NOT NULL,
  telephone         VARCHAR(40)   NULL,
  email             VARCHAR(120) NULL,
  informations      VARCHAR(500)  NULL,
  adresse           VARCHAR(255)  NULL,
  lat               DECIMAL(9,7)  NOT NULL,
  lng               DECIMAL(10,7) NOT NULL,
  type              ENUM('magasin','boutique') NOT NULL DEFAULT 'magasin',
  enseigne          ENUM('carrefour-city','franprix','monoprix','intermarche','g20','auchan','autre') NULL,
  -- Créneau par défaut du lieu (nullable : pas de contrainte horaire).
  creneau_debut     TIME          NULL,
  creneau_fin       TIME          NULL,
  -- Durée d'arrêt apprise, mise à jour après 3 passages.
  duree_apprise_min SMALLINT UNSIGNED NULL,
  nb_passages       SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  favori            TINYINT(1)    NOT NULL DEFAULT 0,
  nb_utilisations   INT UNSIGNED  NOT NULL DEFAULT 0,
  derniere_utilisation DATETIME   NULL,
  cree_le           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_lieu_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE SET NULL,
  CONSTRAINT chk_lieu_coords CHECK (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tournees_types (
  id             CHAR(36)      NOT NULL,
  entreprise_id  CHAR(36)      NULL,
  nom            VARCHAR(120)  NOT NULL,
  dernier_chargement DATETIME  NULL,
  cree_le        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mis_a_jour_le  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_type_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Points d'une tournée type, dans l'ordre voulu ; un point retiré reste archivé.
CREATE TABLE tournees_types_lieux (
  tournee_type_id CHAR(36)     NOT NULL,
  lieu_id         CHAR(36)     NOT NULL,
  position        SMALLINT UNSIGNED NOT NULL,
  archive         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (tournee_type_id, position),
  UNIQUE KEY uq_type_lieu (tournee_type_id, lieu_id),
  CONSTRAINT fk_ttl_type FOREIGN KEY (tournee_type_id)
    REFERENCES tournees_types (id) ON DELETE CASCADE,
  CONSTRAINT fk_ttl_lieu FOREIGN KEY (lieu_id)
    REFERENCES lieux (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tournée réalisée (l'historique garde le nom de la tournée type du jour).
CREATE TABLE tournees (
  id             CHAR(36)     NOT NULL,
  entreprise_id  CHAR(36)     NULL,
  tournee_type_id CHAR(36)    NULL,
  tournee_type_nom VARCHAR(120) NULL,
  depart_prevu   TIME         NULL,
  depart_reel    DATETIME     NULL,
  fin_reelle     DATETIME     NULL,
  distance_m     INT UNSIGNED NULL,
  conduite_s     INT UNSIGNED NULL,
  sur_place_s    INT UNSIGNED NULL,
  pauses_s       INT UNSIGNED NOT NULL DEFAULT 0,
  cree_le        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_tournee_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE SET NULL,
  CONSTRAINT fk_tournee_type FOREIGN KEY (tournee_type_id)
    REFERENCES tournees_types (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Arrêt : un lieu dans une tournée donnée, avec statut et heures.
CREATE TABLE arrets (
  id             CHAR(36)      NOT NULL,
  tournee_id     CHAR(36)      NOT NULL,
  lieu_id        CHAR(36)      NOT NULL,
  position       SMALLINT UNSIGNED NOT NULL,
  statut         ENUM('prevu','fait','echec','saute') NOT NULL DEFAULT 'prevu',
  arrivee_prevue DATETIME      NULL,
  arrivee_reelle DATETIME      NULL,
  fin_sur_place  DATETIME      NULL,
  duree_s        INT UNSIGNED  NULL,
  retard_min     SMALLINT      NULL,
  motif_echec    VARCHAR(120)  NULL,
  note           VARCHAR(500)  NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_arret_tournee FOREIGN KEY (tournee_id)
    REFERENCES tournees (id) ON DELETE CASCADE,
  CONSTRAINT fk_arret_lieu FOREIGN KEY (lieu_id)
    REFERENCES lieux (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pauses pendant une tournée (motif, début, durée) ; exclues de conduite et sur place.
CREATE TABLE pauses (
  id         CHAR(36)     NOT NULL,
  tournee_id CHAR(36)     NOT NULL,
  motif      ENUM('dejeuner','essence','autre') NOT NULL DEFAULT 'autre',
  debut      DATETIME     NOT NULL,
  fin        DATETIME     NULL,
  duree_s    INT UNSIGNED NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_pause_tournee FOREIGN KEY (tournee_id)
    REFERENCES tournees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
