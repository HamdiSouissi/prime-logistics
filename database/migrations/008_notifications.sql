-- V1.3.2 : notifications in-app du chauffeur (tournée planifiée, modifiée ou retirée).

CREATE TABLE notifications (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  type ENUM('planifiee','modifiee','supprimee') NOT NULL,
  affectation_id CHAR(36) NULL,
  date_tournee DATE NOT NULL,
  message VARCHAR(255) NOT NULL,
  lu_le DATETIME NULL DEFAULT NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user_unread (entreprise_id, user_id, lu_le, cree_le),
  CONSTRAINT fk_notifications_entreprise FOREIGN KEY (entreprise_id)
    REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id)
    REFERENCES utilisateurs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
