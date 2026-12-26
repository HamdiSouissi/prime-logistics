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

---

# V1.3 — Suivi en direct (bureau) : la dernière position seulement

Depuis la V1.3, l'administrateur et le dispatcher peuvent suivre les tournées
du jour sur leur téléphone (écran « En direct »). Le traitement de la position
respecte les règles suivantes.

## Règles
- **Partagée seulement pendant la tournée** : la position est envoyée uniquement
  pendant une tournée démarrée et non terminée. Avant le départ et après la fin
  ou l'abandon, aucune position n'est envoyée : le téléphone arrête immédiatement
  l'envoi et le serveur refuse toute nouvelle position (403/409).
- **La dernière position seulement** : le serveur ne conserve UNIQUEMENT la
  dernière position connue (`tournees.derniere_lat`, `derniere_lng`,
  `derniere_position_le`). **Aucun historique de positions** n'est conservé, ni
  en base ni ailleurs. Une position plus ancienne qu'une position déjà reçue est
  ignorée (pas de rejeu).
- **Effacement en fin de tournée** : la fin de tournée (`fin_tournee`) et
  l'abandon effacent la dernière position de la base. Une tournée terminée ne
  conserve donc aucune trace de sa progression de position.
- **Transparence** : l'écran « Tournée prête » l'indique au chauffeur :
  « Votre position est partagée avec le bureau pendant la tournée, et seulement
  pendant la tournée. »
- **Affichage limité** : l'écran « En direct » ne montre que les positions datées
  de moins de 10 minutes ; au-delà, la position est « Position inconnue ».
- **Usage limité** : la position sert uniquement à afficher les tournées en cours
  (camion, progression, retards). Aucun classement, aucune sanction, aucune
  automatisation, aucun profilage.

## Données concernées
- `tournees.derniere_lat`, `derniere_lng`, `derniere_position_le` : la dernière
  position uniquement, effacée en fin de tournée.
- `tournees.fin_prevue` : prédiction d'arrivée (pas une donnée de géolocalisation).
- `utilisateurs.telephone` : facultatif, saisi par l'administrateur, sert
  uniquement à appeler un chauffeur depuis l'écran de détail.

## Droits
- L'administrateur peut retirer le téléphone d'un compte à tout moment (feuille
  du compte, champ « Téléphone » vidé, « Enregistrer »).
- La désactivation d'un utilisateur supprime son accès immédiatement.
## Lettres de voiture (V1.6)

- Les lettres générées (données figées + numéro) sont conservées 2 ans ; elles contiennent le nom, le téléphone du conducteur et l'immatriculation du véhicule.
- Le numéro de permis n'est jamais demandé ni conservé.
- Les lettres ne sont pas effacées avec une tournée supprimée : le lien est simplement mis à NULL.

---

# V1.7 — Inscription, paiement et administration

**Inscription.** Sont enregistrés : SIREN, nom et adresse de l'entreprise, dépôt,
nombre de chauffeurs, type de livraison, nom, téléphone, e-mail et mot de passe
(haché) du premier administrateur, version des CGV acceptées et sa date, et une
empreinte de l'adresse IP (contre les abus). Le SIREN est recherché dans l'annuaire
public `recherche-entreprises.api.gouv.fr`. Une inscription non validée est effacée
7 jours après son expiration.

**Paiement.** Le paiement se fait sur les pages de Stripe. Aucun numéro de carte ni
IBAN ne passe par notre serveur. Stripe reçoit le nom, l'adresse et l'e-mail de
facturation de l'entreprise. Nous gardons le type de moyen de paiement et ses quatre
derniers chiffres.

**Durées.** Les factures et avoirs sont conservés 10 ans, même après la suppression
de l'entreprise. Un essai sans suite est supprimé après un rappel, environ 45 jours
après l'inscription (tournées, points, comptes, photos). Le SIREN reste enregistré
pour qu'un essai ne soit pas ouvert deux fois.

**Accès de Prime Logistics.** Un seul compte, désigné par un script sur le serveur,
voit la liste des entreprises, leurs comptes (nom, e-mail, rôle, dernière visite) et
leur forfait. Il ne voit ni les tournées, ni les points, ni les preuves. Chacune de
ses actions est journalisée et signalée par e-mail aux personnes concernées.

## Colis (V1.7.0.1)

- Données des destinataires : nom, adresse, téléphone et informations du point ; code, contenu et poids des colis ; statut, motif, note et heure de remise ; précision de remise (voisin, relais, endroit) ; nom, signature et photo de dépôt quand le mode de remise les demande.
- Conservation : les colis de plus de 12 mois sont supprimés par `php scripts/purge.php` (option `--mois`). Les photos et signatures suivent la durée de conservation des photos.
- Les points de livraison ne sont pas effacés automatiquement : un destinataire qui le demande est traité à la main (archivage puis suppression du point).

## Restauration / CHR et consignes (V1.7.0.2)

- Données : températures relevées, décision du client et note ; quantités livrées et motifs d'écart ; nom et fonction de la personne qui signe, signature ou photos de dépose ; pour chaque client, les contenants livrés et repris (tournée, nom du chauffeur ou de la personne qui corrige, note de correction).
- Conservation : les photos et signatures suivent la durée de conservation des photos. Les mouvements de consignes sont gardés tant que l'entreprise existe, pour que le solde reste juste ; ils sont supprimés avec l'entreprise. Si un point ou une livraison est supprimé, le mouvement perd son rattachement.
- Accès : soldes et mouvements réservés à l'administrateur et au dispatcher ; le chauffeur ne reçoit que les soldes des clients de sa tournée.

## Pharmacie & santé (V1.7.0.3)

- Données : bacs (code, zone, surveillé ou non, scellés, statut) ; températures relevées et photos du thermomètre ; nom, qualité et signature du réceptionnaire, et seconde signature pour un bac surveillé ; signalements (point, tournée, chauffeur, valeur, décision, note, suite donnée, nom de la personne qui clôt).
- Aucun nom de médicament ni de patient n'est demandé.
- Conservation : les fiches (bacs, noms, signatures de réception) et les signalements sont gardés 5 ans (réglable : 5, 6, 8 ou 10 ans), à fixer avec le pharmacien responsable ; les photos suivent la durée de conservation des photos. `php scripts/purge.php` et `php scripts/purge-medias.php` appliquent ces durées.
- Accès : signalements réservés à l'administrateur et au dispatcher ; le chauffeur voit ceux de ses livraisons sur la fiche.

## Messagerie palettes (V1.7.0.4)

- Données : palettes (code, poids, statut) ; heures d’arrivée, de mise à quai et de début du déchargement ; numéro de quai ; réserves (type, description, photo de la marchandise, chauffeur, suite donnée, nom de la personne qui clôt) ; supports livrés et repris par client ; nom et fonction de la personne qui signe, signature.
- Les photos de réserves montrent la marchandise : ne pas y cadrer de personne. Une photo liée à une réserve non close n’est pas purgée ; les autres suivent la durée de conservation des photos.
- Accès : réserves et soldes réservés à l’administrateur et au dispatcher ; le chauffeur voit les réserves de ses livraisons sur la fiche.


## Collecte & enlèvement (V1.7.0.5)

- Données : demandes d'enlèvement (expéditeur, créneau, consigne, adresse e-mail de l'expéditeur, contenu et poids) ; unités collectées (code, état à l'enlèvement et au déchargement au dépôt, note) ; état de l'emballage, défauts et photos ; nom et signature de l'expéditeur ; bordereaux de prise en charge (numéro, instantané des unités, adresse e-mail destinataire, état d'envoi) ; écarts au dépôt (type, note, suite donnée, nom de la personne qui clôt).
- Conservation : un bordereau est lié à sa livraison (`ON DELETE CASCADE`) et est supprimé automatiquement avec elle (suppression d'historique ou suppression de l'entreprise). Les unités suivent la durée de purge des unités (12 mois par défaut via `php scripts/purge.php`), les écarts clos suivent la durée de conservation des fiches (un écart ouvert n'est jamais purgé), et les photos/signatures suivent `photos_conservation_j`.
- Accès : demandes, bordereaux et écarts réservés à l'administrateur et au dispatcher (strictement cloisonnés par entreprise) ; le chauffeur ne voit que les enlèvements et bordereaux de ses tournées.


---

# V1.7.0.6 — Activité « Personnalisé »

- **Responsabilité des questions** : l'administrateur choisit librement les questions et preuves demandées à ses chauffeurs dans son déroulé ; il répond des données personnelles qu'il décide d'y collecter.
- **Suppression avec l'entreprise** : les tables `deroules_brouillons` et `deroules_versions` sont liées à `entreprises (id)` avec `ON DELETE CASCADE` et disparaissent automatiquement lors de la suppression de l'entreprise.
