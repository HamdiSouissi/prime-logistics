# Données et géolocalisation — texte proposé

Écran « Données et géolocalisation » (tous les comptes), texte du groupe blanc
(15 px, interligne 1,4). Texte en attente de validation ; ce fichier
sert de source au texte affiché dans l'application.

Les moments listés reprennent exactement les événements que le serveur
enregistre (`src/Services/SyncService.php`) : chaque action de terrain
(départ, arrivé, terminé, échec, pause, reprise, point ajouté, réorganiser,
fin de tournée) est stockée avec la position du téléphone au moment de
l'action ; les colonnes `arrets.arrivee_lat/lng` et `fin_lat/lng` aussi.
La purge des positions de plus de 12 mois est réalisée par
`php scripts/purge.php` (testée dans `tests/PurgeTest.php`).

---

Ce qui est enregistré : vos heures d'arrivée et de fin à chaque arrêt, le
statut de chaque arrêt et la position du téléphone au moment de chaque action
de la tournée (départ, arrivé, terminé, échec, pause, reprise, point ajouté,
réorganiser, fin de tournée).

Qui le voit : votre responsable et l'administrateur de l'entreprise.

Combien de temps : les positions sont effacées après 12 mois. Les heures et
les statuts restent.

Ce qui n'est jamais conservé : votre domicile (transmis seulement pour
calculer le trajet de fin) et les photos prises par le scan d'adresse.
En dehors de la tournée, la position n'est jamais envoyée.

Les lieux : le nom, le téléphone, l’e-mail et les informations saisis pour un point sont enregistrés sur le serveur de votre entreprise et visibles par les comptes de cette entreprise. Ils restent tant que l’entreprise ne les supprime pas ; votre domicile n’est jamais enregistré.

Pour toute question sur vos données, contactez l'administrateur de votre
entreprise.
