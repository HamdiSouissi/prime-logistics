# Prime Logistics — Option « Domicile » et retour à la maison

*Validé le 28/11/2026. Complète `claude/ROADMAP-Phases-8-10.md` (section 9.6 « Terminer la tournée ») et `claude/TRAFIC-Temps-reel-TomTom.md`. Contraintes inchangées : PHP natif, JS natif, aucune base de données, services gratuits sans carte bancaire.*

---

## 1. Renseigner le domicile (optionnel, une seule fois)

- **Réglages → « Domicile »** : même champ de recherche que pour les livraisons (carnet de lieux connus → IGN → Photon, appui long sur la carte, collage de coordonnées / lien Google Maps).
- Stocké **uniquement sur le téléphone** (`localStorage`, clé `settings.home = { label, lat, lon }`).
- Ajouté au carnet de lieux connus avec une **icône maison**, `pinned = true` : **jamais supprimé automatiquement**.
- Modifiable et supprimable à tout moment (suppression avec confirmation).
- Inclus dans l'export / import JSON des réglages.

## 2. Écran récapitulatif après « Terminer la tournée »

Sous les totaux de la tournée, une carte **« Rentrer à la maison »** :
- **tracé** du trajet sur la carte ;
- **distance**, **durée** et **heure d'arrivée estimée** ;
- bouton **« Y aller »** → ouvre l'application de navigation choisie dans les réglages (Waze / Plans / Google Maps), mêmes liens par coordonnées que la section 9.3 de la feuille de route ;
- bouton **« Plus tard »** → masque la carte.

**Sans domicile renseigné** : l'écran récapitulatif reste identique, avec seulement un lien discret **« Ajouter mon domicile »** qui ouvre le réglage.

## 3. Règles

- **Point de départ** : le **dépôt**. Exception : si la position capturée à « Terminer la tournée » (`endPos`) est à **plus de 1 km du dépôt** (tournée arrêtée en route), le trajet part de **la position actuelle**. Si `endPos` est indisponible : départ du dépôt.
- **Calcul de la durée** : TomTom avec trafic (1 requête, `traffic=true`, `departAt=now`), mêmes sécurités que le document trafic (cache 5 min, compteur, bascule). **OSRM en secours**, avec la mention « Durée estimée sans trafic ».
- Le trajet retour **n'entre jamais dans l'optimisation** : la tournée commence et finit toujours au dépôt.
- Le trajet retour **n'entre pas dans les totaux** de la tournée (temps total, conduite, sur place) ni dans l'historique.
- **Confidentialité** : le domicile est envoyé au serveur **uniquement pour le calcul d'itinéraire** (coordonnées seules, sans libellé). Ni enregistré, ni journalisé côté serveur ; clé de cache basée sur des coordonnées arrondies.

## 4. Architecture

- Front : `screens/settings.js` (réglage Domicile), `screens/tour.js` (carte « Rentrer à la maison » dans le récapitulatif), réutilisation du composant de recherche d'adresse et du module de liens de navigation.
- API interne : action de calcul d'itinéraire simple `route` (2 points), qui passe par TomTom puis OSRM en secours. Réponse :
  ```json
  { "distanceM": 18400, "durationS": 1560, "etaAt": "2026-11-28T18:42:00+01:00",
    "geometry": "...", "traffic": { "used": true, "delayS": 240 } }
  ```

## 5. Tests d'acceptation

- Sans domicile : l'écran de fin est identique à avant, plus le lien « Ajouter mon domicile ».
- Avec domicile : après « Terminer la tournée », la carte « Rentrer à la maison » s'affiche avec distance, durée et heure d'arrivée ; « Y aller » ouvre l'application de navigation vers le domicile.
- Tournée arrêtée à plus de 1 km du dépôt : le trajet part de la position actuelle.
- TomTom indisponible : la durée s'affiche via OSRM avec « Durée estimée sans trafic ».
- Les totaux de la tournée et l'historique ne changent pas, que le domicile soit renseigné ou non.
- Le domicile n'apparaît dans aucun fichier de log côté serveur.
