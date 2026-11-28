# Prime Logistics — Feuille de route Phases 8 à 10

> **Note de numérotation (28/11/2026) :** la Phase 8 « Finitions » du plan V0 est déjà livrée (commit `ad530c6`). Dans le dépôt, les phases de ce document sont donc numérotées **Phase 9 = Autocomplétion**, **Phase 10 = Mode tournée**, **Phase 11 = Historique et calendrier**.

> **Mises à jour du 28/11/2026 (validées) :** (1) la section « Choix technique » de l'autocomplétion est remplacée par une recherche à plusieurs moteurs (IGN + Photon), pour trouver aussi les lieux comme « Aéroport Orly Terminal 3 » ou « CDG Terminal 1 », introuvables avec Nominatim seul ; (2) ajout du **carnet de lieux connus** sur le téléphone, consulté en premier à chaque saisie.

*Rédigé le 27/11/2026. Complète « Prime Logistics Contexte.md » (section 7 Décisions). Les contraintes restent les mêmes : PHP natif, JS natif, aucune base de données, aucun framework.*

---

## Vue d'ensemble

| Phase | Contenu | Dépend de |
|---|---|---|
| **8** | Autocomplétion et recherche d'adresses (gratuite) + carnet de lieux connus | — |
| **9** | Mode tournée : démarrer, « Y aller », « Arrivé », « Terminé », progression, clôture | Modèle de données (9.0) |
| **10** | Historique des tournées + calendrier | Phase 9 (format de tournée sauvegardée) |

Ordre recommandé : 8 → 9 → 10. La phase 9 est la plus lourde ; elle fixe le format de données que la phase 10 va lire.

---

## Phase 8 — Autocomplétion et recherche d'adresses

### Diagnostic (28/11/2026)
- « Aéroport Orly Terminal 3 » ou « CDG Terminal 1 » ne sont pas des adresses postales mais des **lieux nommés (POI)**. Nominatim les trouve mal, et ne comprend pas les abréviations comme « CDG ».
- **Pas de base locale de toutes les adresses de France** : la BAN fait des dizaines de millions de lignes (plusieurs Go), demanderait un moteur de recherche / une base de données (exclu en V0), et ne contient **pas** les POI comme les terminaux d'aéroport.

### Ordre de recherche à chaque saisie
1. **Carnet de lieux connus** (téléphone, instantané, hors ligne) — voir 8.1
2. **API Géoplateforme IGN** (France, adresses + POI)
3. **Photon** (POI OSM, hors France)
4. **Nominatim** en dernier recours (saisie libre validée uniquement)

### Choix technique (validé)
1. **Moteur principal France : API Géoplateforme de l'IGN** — `https://data.geopf.fr/geocodage/search?q=...&index=address,poi&limit=5&lat=..&lon=..`. Gratuite, sans clé, successeur officiel de l'API Adresse (BAN), avec recherche d'adresses **et** de points d'intérêt, autocomplétion intégrée. **Ne pas utiliser** `api-adresse.data.gouv.fr` (ancien domaine, fermé depuis janvier 2026).
2. **Moteur complémentaire : Photon (komoot)** — `https://photon.komoot.io/api/?q=...&lat=..&lon=..&limit=5&lang=fr`. Gratuit, sans clé, basé sur OSM, fort sur les POI et utilisable hors de France (Italie).
3. **Fusion dans le proxy PHP** : les deux moteurs sont interrogés, les résultats fusionnés et **dédoublonnés** (même nom + points à moins de ~50 m), IGN en priorité pour les adresses françaises.
4. **Table d'abréviations côté PHP** (fichier de config simple), appliquée avant la recherche. Exemples :
   - « CDG », « Roissy » → « Aéroport Paris-Charles de Gaulle »
   - « Orly T3 » → « Aéroport de Paris-Orly Terminal 3 »
   - « T1 », « T2 »… → « Terminal 1 », « Terminal 2 »…
   Une vingtaine d'entrées au départ, enrichie à l'usage. La même table est réutilisée côté JS pour la recherche dans le carnet local.
5. **Solutions de secours pour les lieux introuvables :**
   - **appui long sur la carte** → pose un point à cet endroit (libellé modifiable) ;
   - **coller un lien Google Maps ou des coordonnées GPS** (ex. `48.7262, 2.3652`) → point ajouté directement.
6. **Lieux favoris** : lieux épinglés par l'utilisateur dans le carnet (voir 8.1), toujours proposés en premier.
7. **Nominatim** reste en **dernier recours** pour la saisie libre validée (pas pour l'autocomplétion, interdite par sa politique d'usage).
8. **Secours optionnel : Geoapify Autocomplete** (offre gratuite avec clé, ~3 000 requêtes/jour), clé stockée côté serveur, seulement si IGN et Photon sont tous deux indisponibles.

### 8.1 Carnet de lieux connus (validé le 28/11/2026)

**Principe :** chaque point ajouté à une tournée (dépôt compris) est enregistré **automatiquement** sur le téléphone. Lors d'une saisie suivante, l'appli détecte qu'il est déjà connu et le propose immédiatement, sans requête réseau.

**Modèle de données** (IndexedDB, module `storage.js`, store `places`) :

```js
Place = {
  id,
  label,              // libellé affiché (« Aéroport Orly Terminal 3 »)
  secondary,          // code postal, ville
  searchKey,          // texte normalisé : minuscules, sans accents, abréviations développées
  lat, lon,           // coordonnées exactes choisies (jamais regéocodées)
  source,             // 'ign' | 'photon' | 'nominatim' | 'pin' | 'paste'
  useCount,           // nombre d'utilisations
  lastUsedAt,         // ISO 8601
  pinned              // true = favori
}
```

**Comportement :**
- Recherche locale **dès 2 caractères**, à chaque frappe, sans debounce (instantanée, fonctionne hors ligne).
- Correspondance tolérante : sans majuscules ni accents, abréviations (« cdg », « av », « bd »), **mots dans n'importe quel ordre**, correspondance par début de mot.
- Classement : favoris d'abord, puis score = correspondance + fréquence (`useCount`) + récence (`lastUsedAt`).
- Affichage : jusqu'à 3 lieux connus **en haut** de la liste, icône « récent » (horloge) ou « favori » (étoile), puis les résultats IGN/Photon en dessous.
- Dédoublonnage : un résultat réseau à moins de **50 m** d'un lieu connu n'est pas affiché une seconde fois.
- Choix d'un lieu connu : coordonnées enregistrées utilisées directement, **pas de nouveau géocodage** ; `useCount + 1`, `lastUsedAt` mis à jour.
- Si l'utilisateur ajoute un point à moins de 50 m d'un lieu connu : mise à jour de ce lieu, pas de doublon.

**Gestion :**
- Glisser sur une suggestion → **Supprimer** ou **Épingler en favori**.
- Limite **~500 lieux** ; au-delà, suppression automatique des moins utilisés et plus anciens. **Les favoris ne sont jamais supprimés automatiquement.**
- Le carnet est inclus dans l'**export / import JSON** des réglages (Phase 10).
- Carnet **propre à chaque téléphone** : pas de partage entre livreurs en V0 (nécessiterait un serveur).

### Tests d'acceptation
- « orly terminal 3 » et « cdg terminal 1 » renvoient le bon terminal dans les 5 premières suggestions.
- « CDG » seul propose l'aéroport Paris-Charles de Gaulle.
- Une adresse classique (« 12 rue de la Paix Paris ») sort en premier via IGN.
- Une adresse à Parme sort via Photon.
- Appui long sur la carte et collage d'un lien Google Maps ajoutent bien un point.
- Après avoir ajouté « Aéroport Orly Terminal 3 » une fois, taper « orl » le propose **en premier**, instantanément, **même en mode avion**, et le point est posé exactement au même endroit.
- Taper « terminal 3 orly » (mots inversés) retrouve le même lieu connu.
- Le même lieu n'apparaît jamais deux fois dans la liste (connu + réseau).
- Un favori épinglé reste en tête et survit au dépassement de la limite de 500 lieux.

### Règles d'implémentation
- Appels via le **proxy PHP** (`api/autocomplete.php`) : User-Agent identifié, cache fichier des requêtes (clé = texte normalisé + zone), limite de débit simple.
- Côté JS : recherche locale immédiate dès 2 caractères ; requête réseau à partir de **3 caractères**, **debounce 300 ms**, annulation de la requête précédente (`AbortController`).
- **Biais géographique** autour du dépôt (paramètres `lat`/`lon`) pour que « rue de la Paix » propose d'abord la bonne ville.
- Suggestions : 8 max au total (3 connus + 5 réseau), libellé court (nom du lieu ou rue + numéro) + ligne secondaire (code postal, ville), icône distincte pour les lieux connus, les favoris et les POI.
- Au choix d'une suggestion : coordonnées récupérées directement → **pas de second géocodage**, marqueur posé sur la carte.
- Saisie libre toujours possible (fallback géocodage + confirmation sur carte, comme aujourd'hui).
- Navigation clavier/accessibilité : rôle `listbox`, flèches, Entrée, Échap.
- États : « Recherche… », « Aucun résultat — posez le point sur la carte », « Service indisponible — saisie libre possible » (les lieux connus restent affichés).

---

## Phase 9 — Mode tournée

### 9.0 Modèle de données (à poser en premier)

```js
Tour = {
  id, createdAt,
  status: 'planned' | 'in_progress' | 'completed',
  depot: { label, lat, lon },
  plan: { distanceM, durationS, geometry },       // estimation OSRM
  startedAt, startPos,                             // « Démarrer la tournée »
  endedAt, endPos,                                 // « Terminer la tournée »
  stops: [{
    id, order, label, lat, lon,
    status: 'pending' | 'en_route' | 'arrived' | 'done' | 'failed',
    navLaunchedAt,                                 // clic « Y aller »
    arrivedAt, arrivedPos,                         // clic « Arrivé »
    doneAt,                                        // clic « Terminé »
    serviceS,                                      // doneAt - arrivedAt
    note
  }],
  totals: { totalS, drivingS, serviceS, doneCount, failedCount }
}
Pos = { lat, lon, accuracyM, at } | null
```

Tous les horodatages en ISO 8601 ; **les durées sont toujours recalculées à partir des horodatages**, jamais d'un compteur `setInterval`.

### 9.1 Démarrer la tournée
- Bouton visible après « Planifier ma tournée ».
- Capture `startedAt` + `startPos` (`navigator.geolocation.getCurrentPosition`, `enableHighAccuracy: true`, `timeout: 10 s`, `maximumAge: 30 s`).
- Si la position est refusée ou échoue : l'heure est enregistrée quand même, `startPos = null`, message discret. **Jamais bloquant.**
- Demander un **Wake Lock** (écran allumé) quand c'est supporté.
- Bascule vers l'écran « Tournée en cours ».

### 9.2 Écran « Tournée en cours »
- En-tête : barre de progression (`x / n livrées`), temps écoulé depuis le départ.
- **Carte « Prochaine livraison »** mise en avant (gros boutons au pouce), liste compacte des suivantes, livrées repliées en bas.
- Dernière étape automatique : **« Retour au dépôt »** avec son propre « Y aller ».

### 9.3 Bouton « Y aller »
Une application web **ne peut pas détecter de façon fiable** si Waze est installé. Décision :
- Réglage « Application de navigation » choisi une fois (Waze / Plans / Google Maps), mémorisé localement.
- Par défaut : **Waze** si l'utilisateur l'a choisi, sinon **Plans sur iPhone**, **Google Maps sur Android**.
- Liens (coordonnées, pas l'adresse texte, pour éviter les erreurs) :
  - Waze : `https://waze.com/ul?ll=LAT,LON&navigate=yes` (ouvre l'app si installée, sinon le web)
  - Plans iPhone : `https://maps.apple.com/?daddr=LAT,LON&dirflg=d`
  - Google Maps : `https://www.google.com/maps/dir/?api=1&destination=LAT,LON&travelmode=driving`
- Au clic : `status = 'en_route'`, `navLaunchedAt` enregistré, **sauvegarde avant** d'ouvrir le lien.

### 9.4 Bouton « Arrivé »
- Capture `arrivedAt` + `arrivedPos` (même règles que 9.1).
- Indicateur optionnel : distance entre la position capturée et le point prévu (signalée si > 300 m, sans bloquer).

### 9.5 Bouton « Terminé »
- Capture `doneAt`, calcule `serviceS = doneAt - arrivedAt`, passe au point suivant.
- **Ajout recommandé : « Échec / Absent »** (`status = 'failed'` + note courte). Indispensable en livraison réelle, coût minime.
- **Annuler** la dernière action (toast 5 s) pour les erreurs de doigt.

### 9.6 Terminer la tournée
- Disponible à tout moment (confirmation si des points restent `pending`).
- Capture `endedAt` + `endPos`, calcule :
  - **Temps total** = `endedAt - startedAt`
  - **Temps sur place** = Σ `serviceS`
  - **Temps de conduite** = total − temps sur place
  - Livrées / échecs, **réel vs estimé** (durée OSRM)
- Écran récapitulatif, puis sauvegarde dans l'historique (`status = 'completed'`).

### 9.7 Résilience (critique sur iPhone)
- En ouvrant Waze/Plans, iOS peut **suspendre ou fermer la PWA**. Donc :
  - **Sauvegarde à chaque action** (pas seulement à la fin).
  - Au lancement : si une tournée `in_progress` existe → reprise directe sur l'écran tournée.
- Pas de suivi GPS permanent (hors périmètre V0) : uniquement des captures ponctuelles aux clics.

---

## Phase 10 — Historique et calendrier

### Stockage
- **IndexedDB** (natif, petit module maison `storage.js`) pour l'historique et le carnet de lieux connus : localStorage plafonne vers 5 Mo et bloque l'interface.
- localStorage conservé pour les réglages et la liste en cours de saisie.
- Appeler `navigator.storage.persist()` pour limiter l'effacement automatique par le navigateur.
- Note : le « cache » ici = stockage local du téléphone, **pas** le Cache API du service worker.
- **Export / import JSON** dans les réglages (historique + carnet de lieux connus + favoris) : seule sauvegarde possible sans serveur (changement de téléphone, nettoyage Safari).

### Calendrier (JS natif, sans bibliothèque)
- Vue **mois**, semaine commençant le lundi, libellés en français.
- Pastille sur les jours ayant au moins une tournée (intensité selon le nombre).
- Tap sur un jour → liste des tournées (heure de départ, nb de points, temps total).
- Tap sur une tournée → détail : carte avec les points dans l'ordre réel, chronologie (départ, arrivées, temps sur place), totaux, réel vs estimé.
- Suppression d'une tournée (avec confirmation).
- État vide : « Aucune tournée ce mois-ci ».

---

## Points de vigilance transverses
- **HTTPS obligatoire** pour la géolocalisation (déjà requis pour la PWA).
- Permission de localisation demandée **au premier clic « Démarrer »**, pas au lancement.
- Le service worker ne doit **jamais** mettre en cache les réponses d'autocomplétion côté client sans limite ; le cache se fait côté PHP.
- Fuseau : afficher en heure locale, stocker en ISO.
- Tester sur iPhone installé en PWA (comportement différent de Safari) et sur Android Chrome.
