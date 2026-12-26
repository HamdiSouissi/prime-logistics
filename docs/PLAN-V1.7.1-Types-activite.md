# Prime Logistics — Plan V1.7.0.1 → V1.7.1 : tous les types d'activité

Rédigé le 23/12/2026 après lecture du code (assets `v259`, dernière migration `025`).
But : rendre utilisables les six activités encore marquées « Bientôt », sans rien changer pour « Produits frais en magasin ».

## 1. Versions et branche

Une seule branche, `v1.7.1`. Une version par type ; on passe à la suivante quand Hamdi a validé la précédente sur téléphone.

| Version | Type | Ce que la version ajoute au moteur |
|---|---|---|
| 1.7.0.1 | Colis · dernier kilomètre | Registre des activités, scan d'unités, choix, conditions, fin sans signature |
| 1.7.0.2 | Restauration / CHR | Mesure avec seuil, consignes livrées et reprises |
| 1.7.0.3 | Pharmacie & santé | Bacs scellés, zones de température, code DataMatrix, case à cocher |
| 1.7.0.4 | Messagerie palettes | Réserves, supports échangés, attente à quai |
| 1.7.0.5 | Collecte & enlèvement | Sens « collecte », déchargement au dépôt en fin de tournée |
| 1.7.0.6 | Personnalisé | Éditeur de déroulé avec les blocs existants |
| 1.7.1 | Tous validés | Phase de tests complète, documentation, fusion |

- Après chaque validation : commit final, étiquette Git `v1.7.0.x`, puis nouvelle consigne pour le type suivant.
- Aucun test écrit ni lancé avant 1.7.1 (règle du projet). Chaque version est vérifiée par `php -l`, `node --check` et la recette de Hamdi.
- **Fusionner dans `master` déclenche un déploiement.** On fusionne à 1.7.1 seulement.
- `CHANGELOG.md` contient déjà une entrée `[1.7.1]` (icône F2, `v259`), alors que l'application affiche 1.7.0. Cette entrée devient `[1.7.0 · v259]` pour libérer le numéro.

## 2. Ce que montre le code

Le moteur de protocole existe et il est bien séparé : étapes, règles d'ordre, versions, photos, hors ligne, verrouillage. Mais tout ce qui l'entoure suppose une seule activité.

| Constat | Où | Conséquence |
|---|---|---|
| Une seule activité acceptée | `activite.choisir`, `Protocoles::ACTIVITE_PRODUITS_FRAIS`, `activite.js` | Il faut un registre |
| Les protocoles ne sont créés que si l'entreprise n'en a aucun | `LivraisonsRepository::initialiserProtocolesDefaut()` | Une entreprise existante ne recevrait jamais ceux d'une nouvelle activité |
| La feuille utilise le protocole **de la configuration**, pas celui de la livraison ouverte | `ouvrirFeuilleLivraison()`, `ouvrirFeuilleChargement()` | Changer d'activité en pleine tournée casserait une livraison commencée |
| Fin de livraison impossible sans signature | `validerEtTerminer()` | Bloque un dépôt en boîte aux lettres |
| Chargement = cagettes + photos | `chargement.js`, contrôle du code `chargement_depot` côté serveur | À construire selon les blocs |
| Trois codes de protocole en dur | `protocoles.parametres`, `parametres-livraison.js` | À rendre dynamique |
| « Magasin » / « Boutique » écrits dans une dizaine d'écrans | `points.js`, `addpoint.js`, `lg-edit-place.js`, `live.js`, `fiche.js`… | Un seul utilitaire de libellés |
| Motifs d'échec en dur, à deux endroits | `failure.js`, `live-actions.js` | À lire dans l'activité |
| Aucune notion de colis attendu | base de données | Nouvelle table `unites` |
| Choisir une activité exige le forfait Frais & Magasins | `CatalogueForfaits::ACTIONS` | À revoir par activité |

## 3. Décisions de conception

1. **Registre unique** `src/Services/Livraison/Activites.php` : nom, disponibilité, fonction de forfait exigée, libellés des deux types de points, durées, protocoles, motifs, modules utilisés. Le serveur l'envoie dans `livraison.config` ; aucun écran ne teste un code d'activité.
2. **Les deux types de points restent `magasin` et `boutique` en base.** Seuls les libellés changent. Pas de migration risquée sur les points existants.

   | Activité | Type `magasin` | Type `boutique` |
   |---|---|---|
   | Produits frais | Magasin | Boutique |
   | Colis | Professionnel | Particulier |
   | CHR | Établissement ouvert | Dépose sans présence |
   | Pharmacie | Officine | Établissement de soins |
   | Palettes | Quai | Sans quai (hayon) |
   | Collecte | Professionnel | Particulier |
   | Personnalisé | Libellé libre | Libellé libre |

3. **Une table `unites`** pour tout ce qui se scanne une fois : colis, bac, palette, contenant. Une unité attendue est liée à un point et à une date, pas à une tournée : déplacer un point entre deux tournées du jour déplace ses colis sans code en plus.
4. **Conditions simples (`si`)** sur une action : la photo est demandée si le colis est laissé, la signature s'il est remis à quelqu'un. Même calcul en PHP et en JavaScript.
5. **Une livraison garde sa définition d'origine** du début à la fin, même si l'activité change.
6. **Changer d'activité est refusé tant qu'une tournée est en cours.** L'historique reste lisible dans son ancien format.
7. **Preuves de terrain jamais refusées** pour un colis inconnu ou déplacé : le téléphone abandonne un envoi qui reçoit une réponse 4xx.

## 4. Les six déroulés

### 1.7.0.1 — Colis · dernier kilomètre
Détail complet : `docs/PROMPT-V1.7.0.1-Colis.md`.
- Bureau : écran « Colis » du jour, import Excel (une ligne par colis), ajout manuel, « Créer les tournées » vers la Répartition, colis à ramener à replanifier.
- Chargement : scan de chaque colis ; les absents sont marqués manquants.
- Livraison : A · Colis (scan, statut par colis) → B · Remise (main propre, voisin, gardien, boîte aux lettres, lieu sûr, point relais) → C · Fin (résumé, puis nom et signature seulement si quelqu'un reçoit).
- Un colis destiné à un autre arrêt est signalé en rouge avec le bon numéro d'arrêt.

### 1.7.0.2 — Restauration / CHR
- Nouveaux blocs : `mesure` (température saisie, seuil, photo du thermomètre) et `compteur_liste` (articles configurables, colonnes Livré et Repris).
- Chargement : cagettes par point, température du camion.
- Établissement ouvert : A · Contrôle (température froid et surgelé) → B · Dépose (BL modifiable avec motifs) → C · Consignes (fûts, casiers, bacs : livrés et repris) → D · Signature.
- Dépose sans présence : mêmes étapes, photo de la marchandise rangée et du local refermé à la place de la signature.
- Seuils de départ : 4 °C en froid positif, −18 °C en surgelé, modifiables. Au-delà : alerte, puis choix « Refusé par le client » ou « Accepté avec réserve » avec note obligatoire. Les températures légales varient selon le produit (arrêté du 21/12/2009) : le seuil appartient au client, l'application n'affirme pas la conformité.
- Motifs : manquant, abîmé, DLC trop courte, température, refusé, autre. Solde de consignes par client visible dans la fiche du point.

### 1.7.0.3 — Pharmacie & santé
- Unités de nature `bac` avec zone : 2–8 °C, 15–25 °C, surveillé. Lecture DataMatrix en plus des codes déjà lus.
- Nouveau bloc `case` (à cocher). Bloc `mesure` réutilisé.
- Chargement : scan des bacs, scellé intact, température par zone.
- Livraison : A · Contrôle (température par zone, scellés) → B · Bacs (scan ; retours et bacs vides repris) → C · Remise (nom, qualité du réceptionnaire, signature obligatoire). Aucun dépôt sans personne : les bonnes pratiques de distribution excluent les locaux de substitution.
- Écart de température : signalement obligatoire (valeur, heure, note, photo), notification au bureau, mention dans la fiche et le PDF.
- Bac « surveillé » : deuxième confirmation et signature propre. Le nom des médicaments et des patients n'est jamais demandé.
- Avant de vendre cette activité : la faire relire par un pharmacien ou un client du secteur. L'application aide à tracer, elle ne certifie rien. Durée de conservation des preuves à fixer avec lui (les bonnes pratiques demandent au moins cinq ans pour les documents, contre 365 jours au maximum pour les photos aujourd'hui).

### 1.7.0.4 — Messagerie palettes
- Unités de nature `palette` (code SSCC ou numéro, poids). Bloc `reserves` : type (manquant, abîmé, mouillé, film ouvert, autre), palette concernée, note précise, photo obligatoire.
- Chargement : scan des palettes, photo de l'arrimage.
- Quai : A · Mise à quai (numéro de quai, heure ; l'attente se calcule jusqu'au début du déchargement) → B · Déchargement (scan) → C · Supports (Europe, perdues, autres : livrés, rendus, dus) → D · Réserves et signature.
- Sans quai : étape A remplacée par « Hayon ou transpalette », photo de l'emplacement.
- La réserve s'écrit avant la signature et apparaît dans la lettre de voiture. Une formule vague (« sous réserve de déballage ») est refusée : une réserve doit être précise pour servir.
- Solde de palettes par client, export Excel.

### 1.7.0.5 — Collecte & enlèvement
- Unités avec `sens = collecte`. Pas de chargement au départ : la tournée démarre directement.
- Point : A · Enlèvement (unités attendues scannées ; unités imprévues ajoutées avec libellé, nombre, poids) → B · État (photo, emballage, réserve) → C · Remise au chauffeur (nom, signature). Le client reçoit le bordereau en PDF.
- Fin de tournée : « Déchargement au dépôt », chaque unité est scannée ou marquée manquante. `chargements` reçoit une colonne `type` (`depart`, `retour`) et sa clé unique devient (tournée, type).
- Motifs d'échec : rien à enlever, pas prêt, fermé, emballage non conforme, absent, autre.
- Une même tournée qui livre et collecte n'est pas prévue avant 1.7.1.

### 1.7.0.6 — Personnalisé
- Écran « Mon déroulé » : partir d'un modèle (une activité existante) ou de zéro.
- Actions : ajouter, renommer, ordonner, supprimer une étape ; ajouter un bloc de la bibliothèque ; libellé, obligatoire, condition ; libellés et durées des deux types de points ; aperçu téléphone.
- Bornes : 1 à 6 étapes, 1 à 8 actions par étape, première étape « ouverture », une seule étape de fin, en dernier. Le serveur valide tout avec `Protocoles::valider()`.
- « Publier » crée une nouvelle version ; un brouillon n'est jamais envoyé aux chauffeurs.

### 1.7.1 — Clôture
1. Relecture de non-régression sur « Produits frais », activité par activité.
2. Phase de tests : nouvelles suites (registre, moteur PHP et JavaScript sur les mêmes cas, unités, hors ligne, chaque activité), puis `node scripts/tests-complets.mjs`.
3. `docs/GUIDE-UTILISATION.md`, `RGPD.md`, `FORFAITS.md`, `CHANGELOG.md` ; pages du site qui citent les activités.
4. Migration sur une copie de la base de production, puis fusion et déploiement.

## 5. Points à surveiller à chaque version

1. Entreprise « Produits frais » existante : mêmes écrans, mêmes protocoles personnalisés, mêmes versions.
2. Téléphone hors ligne avec une ancienne configuration en cache : valeurs par défaut « Produits frais », jamais d'écran vide.
3. Même envoi reçu deux fois ou dans le désordre (chargement après livraison) : un statut final ne recule pas.
4. Deux protocoles ouverts pendant un changement d'activité ou de paramètres : chacun garde sa définition.
5. Accès croisés : un chauffeur ne lit que les unités de ses tournées, une entreprise que les siennes.

## 6. Décisions qui reviennent à Hamdi

| Sujet | Choix appliqué par défaut |
|---|---|
| Forfait des nouvelles activités | À partir de **Pro** ; Produits frais reste réservé à Frais & Magasins |
| Personnalisé | À partir de Pro également |
| Destinataires particuliers | Conservés comme les autres points. À décider avant 1.7.1 : effacement automatique après un délai (données personnelles, et limite de 2 000 points en Pro) |
| SMS, lien de suivi et code PIN au destinataire | Hors de cette série : ils demandent un service d'envoi payant |

## Sources
- Réserves et délai de trois jours, code de commerce L133-3 : https://cms.law/fr/fra/news-information/quelles-precautions-prendre-a-l-egard-du-transporteur-a-reception-de-marchandises-endommagees
- Bonnes pratiques de distribution en gros des médicaments, ANSM : https://ansm.sante.fr/uploads/2020/11/23/sts-20140009-0001-p000.pdf
- Températures des denrées, arrêté du 21/12/2009 : https://www.calvados.gouv.fr/contenu/telechargement/6526/82018/file/Arrete_21dec2009.pdf
