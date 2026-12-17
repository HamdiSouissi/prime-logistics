// Perf (lot 4) : feuilles de style propres à un rôle, ajoutées au document à la demande.
// Elles gardent leur place d'origine dans la cascade (même ordre qu'avant dans index.php) et
// l'écran n'est affiché qu'une fois la feuille chargée : aucun flash sans style.
const ORDRE = ['menubar', 'ile-bureau', 'chauffeur-lg', 'livraison', 'statistiques'];
const chargements = new Map();

function lienExistant(nom) {
  return document.head.querySelector(`link[data-feuille-role="${nom}"]`);
}

export function feuilleChargee(nom) {
  return lienExistant(nom)?.dataset.etat === 'prete';
}

function inserer(lien, nom) {
  const rang = ORDRE.indexOf(nom);
  const presents = ORDRE.map((n, i) => [n, i, lienExistant(n)]).filter(([, , l]) => l);
  const suivant = presents.find(([, i]) => i > rang)?.[2] ?? null;
  if (suivant) {
    suivant.before(lien);
    return;
  }
  const dernier = presents.length > 0 ? presents[presents.length - 1][2] : document.head.querySelector('link[href*="assets/css/liquid-glass.css"]');
  if (dernier) dernier.after(lien);
  else document.head.append(lien);
}

function charger(nom) {
  if (chargements.has(nom)) return chargements.get(nom);
  const promesse = new Promise((fini) => {
    const lien = document.createElement('link');
    lien.rel = 'stylesheet';
    lien.href = `assets/css/${nom}.css?v=${document.body.dataset.assetVersion || ''}`;
    lien.dataset.feuilleRole = nom;
    lien.addEventListener('load', () => { lien.dataset.etat = 'prete'; fini(true); });
    lien.addEventListener('error', () => { chargements.delete(nom); lien.remove(); fini(false); });
    inserer(lien, nom);
  });
  chargements.set(nom, promesse);
  return promesse;
}

/** Charge les feuilles demandées (celles déjà présentes sont ignorées). Ne rejette jamais. */
export function assurerFeuilles(noms) {
  return Promise.all(noms.filter((nom) => ORDRE.includes(nom)).map(charger));
}

/** Feuilles du rôle : le bureau (admin, dispatcher) n'a pas le style chauffeur, et inversement. */
export function feuillesDuRole(role, { chauffeur = false } = {}) {
  if (role === 'admin' || role === 'dispatcher') {
    const bureau = ['menubar', 'ile-bureau', 'statistiques', 'livraison'];
    return chauffeur ? [...bureau, 'chauffeur-lg'] : bureau;
  }
  return ['chauffeur-lg', 'livraison'];
}
