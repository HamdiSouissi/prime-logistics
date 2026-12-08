// V1.3.x — Format des durées et niveaux d'écart (public/assets/js/ui/ecart.js).
// Exécution : node tests/ecart.test.mjs
import { formaterDuree, niveauEcart, texteEcart, couleurHaloEcart, estEnRetard } from '../public/assets/js/ui/ecart.js';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) { failures += 1; console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`); return; }
  console.log(`OK ${label}`);
}

const attendus = [[0, '0 min'], [5, '5 min'], [45, '45 min'], [60, '1 h'], [61, '1 h 1 min'], [130, '2 h 10 min'], [285, '4 h 45 min'], [-130, '2 h 10 min']];
for (const [min, texte] of attendus) check(`formaterDuree(${min}) = « ${texte} »`, formaterDuree(min) === texte, formaterDuree(min));

check('à l\'heure (±5)', niveauEcart(5) === 'heure' && niveauEcart(-5) === 'heure' && texteEcart(0) === 'À l’heure');
check('en avance → vert', niveauEcart(-25) === 'avance' && texteEcart(-25) === 'En avance de 25 min' && !estEnRetard(-25));
check('retard 40 min → jaune', niveauEcart(40) === 'retard' && texteEcart(40) === 'En retard de 40 min');
check('retard 90 min → orange', niveauEcart(90) === 'retard_fort' && texteEcart(90) === 'En retard de 1 h 30 min');
check('retard 150 min → rouge', niveauEcart(150) === 'retard_critique' && texteEcart(150) === 'En retard de 2 h 30 min');
check('avance de 285 min jamais « en retard »', texteEcart(-285) === 'En avance de 4 h 45 min');
check('halo : rien sous 1 h, orange 1–2 h, rouge > 2 h', couleurHaloEcart(40) === null && couleurHaloEcart(90) === '#FF9500' && couleurHaloEcart(150) === '#FF3B30');
check('écart inconnu → texte vide', texteEcart(null) === '' && niveauEcart(undefined) === null);

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures > 0 ? 1 : 0);
