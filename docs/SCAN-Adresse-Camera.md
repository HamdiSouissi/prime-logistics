# Prime Logistics — Scanner une adresse avec la caméra

*Validé le 28/11/2026. S'appuie sur la recherche d'adresses (`claude/ROADMAP-Phases-8-10.md`, Phase 8 et 8.1) et sur l'IA déjà en place (Gemini). Contraintes inchangées : PHP natif, JS natif, aucune base de données, aucune nouvelle dépendance, services gratuits sans carte bancaire.*

---

## 1. Parcours utilisateur

1. Bouton **« Scanner une adresse »** (icône caméra) à droite du champ de recherche d'adresse.
2. L'appareil photo arrière s'ouvre ; l'utilisateur photographie l'étiquette / le bon de livraison.
3. Indicateur **« Lecture de l'adresse… »**.
4. L'adresse lue et corrigée s'affiche **dans le champ de recherche**, modifiable.
5. La recherche se lance automatiquement (carnet de lieux connus → IGN → Photon).
6. Le meilleur résultat est **présélectionné** avec son point sur la carte.
7. L'utilisateur confirme avec **« Ajouter à la tournée »** (jamais d'ajout automatique).
8. Bouton **« Scanner le suivant »** pour enchaîner les colis.

## 2. Capture photo (front)

- `<input type="file" accept="image/*" capture="environment">` déclenché par le bouton. Choix volontaire : plus fiable qu'un viseur `getUserMedia` dans une PWA installée sur iPhone.
- Réduction côté téléphone via `<canvas>` : côté le plus long **1600 px**, JPEG qualité **0,8** (quelques centaines de Ko). Correction de l'orientation EXIF (`createImageBitmap(file, { imageOrientation: 'from-image' })` quand disponible).
- Envoi en `multipart/form-data` (ou base64 JSON) à l'API interne, avec `AbortController` (bouton « Annuler »).

## 3. Lecture par l'IA (serveur)

- Action API interne : `scan_address`. Fournisseur : **Gemini (modèle Flash, vision)** via le proxy PHP ; modèle défini dans la configuration. (Groq `gpt-oss-120b` n'accepte pas d'image : il n'est pas utilisé ici.)
- Consigne imposée au modèle :
  - extraire l'adresse du **destinataire** (repères : « Destinataire », « Livrer à », « Ship to », bloc principal), **pas** celle de l'expéditeur ;
  - corriger les erreurs évidentes de lecture (lettre mal lue, code postal incohérent avec la ville, abréviations « av », « bd », « crs ») ;
  - **ne jamais inventer** une adresse ou une partie manquante ;
  - **ne pas renvoyer** le nom ni le téléphone du destinataire ;
  - réponse **JSON uniquement** :
    ```json
    {
      "found": true,
      "rawText": "12 rue de la Paiz 75002 Paris",
      "address": "12 Rue de la Paix, 75002 Paris",
      "corrected": true,
      "confidence": 0.86,
      "alternatives": ["…"]
    }
    ```
    ou `{ "found": false, "reason": "unreadable" | "no_address" }`.
- Validation stricte du JSON côté PHP ; texte nettoyé avant renvoi au navigateur (anti-XSS).
- Délai max **15 s**, puis erreur propre.

## 4. Affichage et correction

- L'adresse corrigée remplit le champ de recherche, **entièrement modifiable**.
- Si `corrected = true` : libellé discret **« Corrigé par l'IA »** + texte original lu (`rawText`) consultable.
- Si `alternatives` non vide (plusieurs adresses sur l'étiquette) : liste de choix avant la recherche.
- Si `confidence < 0,6` : message « Vérifiez l'adresse avant d'ajouter ».

## 5. Erreurs (jamais bloquantes)

- Photo floue / `found = false` → **« Adresse illisible, reprenez la photo »** + bouton reprendre.
- IA indisponible, quota atteint, délai dépassé → **« Lecture impossible, saisissez l'adresse »** ; le champ reçoit le focus.
- Photo trop lourde (> ~2 Mo après réduction) → refusée par le serveur avec message clair.

## 6. Sécurité et confidentialité

- La photo n'est **jamais enregistrée ni journalisée** côté serveur : traitée en mémoire, transmise à Gemini, puis oubliée. Aucun cache pour cette action.
- Limite de taille (~2 Mo) et **limite de débit** (ex. 10 scans / minute / IP) via `RateLimiter.php`.
- Vérification du type MIME réel (`image/jpeg`, `image/png`, `image/webp`, `image/heic` si supporté).
- Clé Gemini uniquement côté serveur.
- **À savoir** : sur l'offre gratuite de Gemini, Google peut utiliser les contenus envoyés pour améliorer ses services. Acceptable en V0 ; passer à l'offre payante si l'appli est utilisée par des clients professionnels.

## 7. Architecture

- Front : `ui/scan.js` (capture, réduction, envoi), intégré à l'écran d'ajout d'adresse et au composant de recherche existant.
- Serveur : `src/Services/Ai/GeminiProvider.php` — ajout d'une méthode vision `readAddressFromImage()` ; action `scan_address` dans le routeur API.
- Après ajout à la tournée : le lieu entre dans le **carnet de lieux connus** (8.1), comme toute autre adresse.

## 8. Tests d'acceptation

- Étiquette nette avec expéditeur + destinataire → l'adresse du **destinataire** s'affiche dans le champ, puis le bon point sur la carte.
- Lettre mal lue (« Rue de la Paiz ») → corrigée, libellé « Corrigé par l'IA » affiché avec le texte original.
- Étiquette avec deux adresses de livraison possibles → choix proposé.
- Photo floue → « Adresse illisible, reprenez la photo ».
- Clé Gemini absente ou service coupé → « Lecture impossible, saisissez l'adresse », sans plantage.
- Aucun nom ni numéro de téléphone n'apparaît dans la réponse ni dans les logs.
- Après « Ajouter à la tournée », le lieu est retrouvé dans le carnet de lieux connus.
- Fonctionne sur iPhone en PWA installée et sur Android Chrome.
