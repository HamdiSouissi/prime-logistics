<?php
declare(strict_types=1);

/**
 * V1.2 M3 — API métier : lieux, tournées types, planning, tournées,
 * synchronisation, historique, comptes, réglages d’entreprise, répartition.
 * Audit ARC-02 / SEC-15 : ce code vit sous src/ (plus appelable directement
 * depuis le web) et est découpé par domaine. Inclus par public/api/index.php ;
 * attend $router, $buildAuth, $buildRouting et $request. Le contrôle des rôles
 * est la table Roles::ACTIONS, appliquée par la garde.
 */

require __DIR__ . '/Metier/Commun.php';
require __DIR__ . '/Metier/Lieux.php';
require __DIR__ . '/Metier/ImportPoints.php';
require __DIR__ . '/Metier/Migration.php';
require __DIR__ . '/Metier/TourneesTypes.php';
require __DIR__ . '/Metier/StatistiquesV15.php';
require __DIR__ . '/Metier/Planning.php';
require __DIR__ . '/Metier/Tournees.php';
require __DIR__ . '/Metier/Suivi.php';
require __DIR__ . '/Metier/Historique.php';
require __DIR__ . '/Metier/HistoriqueEncadrement.php';
require __DIR__ . '/Metier/Comptes.php';
require __DIR__ . '/Metier/Reglages.php';
require __DIR__ . '/Metier/Repartition.php';
require __DIR__ . '/Metier/TourneeLibre.php';
require __DIR__ . '/Metier/Notifications.php';
require __DIR__ . '/Metier/ClientErreurs.php';
require __DIR__ . '/Metier/Push.php';
require __DIR__ . '/Metier/Forfait.php';
require __DIR__ . '/Metier/Facture.php';
require __DIR__ . '/Metier/Proprietaire.php';
require __DIR__ . '/Metier/Meteo.php';
require __DIR__ . '/Metier/TraficTuiles.php';
require __DIR__ . '/Metier/Livraison.php';
require __DIR__ . '/Metier/Deroule.php';
require __DIR__ . '/Metier/Unites.php';
require __DIR__ . '/Metier/Demandes.php';
require __DIR__ . '/Metier/Consignes.php';
require __DIR__ . '/Metier/Signalements.php';
require __DIR__ . '/Metier/Produits.php';
require __DIR__ . '/Metier/Preparation.php';
require __DIR__ . '/Metier/Medias.php';
require __DIR__ . '/Metier/DeplacementPoints.php';
require __DIR__ . '/Metier/LettreVoiture.php';
