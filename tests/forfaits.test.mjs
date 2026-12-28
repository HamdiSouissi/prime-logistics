// V1.7 (lot 4) — écrans des forfaits : pastille, cadenas, « Mon forfait », « Bien démarrer »,
// écran désactivé, retour de paiement ; aucun prix pour le dispatcher, aucun cadenas pour le chauffeur.
// Base de TEST et serveur dédiés. Exécution : node tests/forfaits.test.mjs
import { chromium } from 'playwright';
import { demarrerFixture, ouvrir } from './support/forfaits-serveur.mjs';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const { donnees, arreter } = await demarrerFixture();
const navigateur = await chromium.launch();
const { url } = donnees;
const erreurs = [];
const corps = (page) => page.locator('body').innerText();
const pastille = (page) => page.locator('#pf-pastille-barre, #pf-pastille-mobile').filter({ visible: true }).first();
const cadenas = (page) => page.locator('#lg-dock .di:not([hidden]) .pf-marque').count();

async function cas(titre, email, options, travail) {
  console.log(`--- ${titre}`);
  let ouvert;
  try {
    ouvert = await ouvrir(navigateur, url, email, options);
    await travail(ouvert.page);
    erreurs.push(...ouvert.page.erreurs.map((e) => `${titre} : ${e}`));
  } catch (e) {
    check(`${titre} : exécution`, false, e.message.split('\n')[0]);
  } finally {
    await ouvert?.contexte.close();
  }
}

try {
  await cas('Essai, administrateur', donnees.essai.comptes.chef.email, {}, async (page) => {
    const demarrage = page.locator('.pf-win--demarrage');
    await demarrage.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check('« Bien démarrer » s’ouvre à la première connexion', await demarrage.isVisible());
    check('4 lignes à cocher', await demarrage.locator('.pf-tache').count() === 4);
    await demarrage.locator('.pf-fermer').click();
    check('pastille « Essai, N jours »', /Essai, \d+ jours?/.test(await pastille(page).innerText()));
    check('cadenas sur deux icônes du Dock', await cadenas(page) === 2, String(await cadenas(page)));
    await pastille(page).click();
    const fen = page.locator('.pf-win--forfait');
    await fen.waitFor();
    const texte = await fen.innerText();
    check('« Mon forfait » : trois cartes avec leurs prix', await fen.locator('.pf-plan').count() === 3 && texte.includes('39') && texte.includes('€'));
    check('« Recommandé » sur Pro', texte.includes('Recommandé'));
    await fen.locator('.pf-fermer').click();
    await page.locator('#lg-dock .di[data-cle="stats"]').click();
    const verrou = page.locator('.pf-win--verrou');
    await verrou.waitFor();
    check('cadenas : prix et « Passer à Pro »', /55/.test(await verrou.innerText()) && /Passer à Pro/.test(await verrou.innerText()));
  });

  await cas('Essai, « Bien démarrer » fermé', donnees.essai.comptes.chef.email, {}, async (page) => {
    check('ne revient plus seul', await page.locator('.pf-win--demarrage').count() === 0);
  });

  await cas('Essai, dispatcher', donnees.essai.comptes.bureau.email, {}, async (page) => {
    check('cadenas visibles', await cadenas(page) === 2);
    await pastille(page).click();
    const fen = page.locator('.pf-win--forfait');
    await fen.waitFor();
    check('aucun prix', !(await fen.innerText()).includes('€'));
    check('« Demandez à votre administrateur »', (await fen.innerText()).includes('Demandez à votre administrateur'));
    await fen.locator('.pf-fermer').click();
    await page.locator('#lg-dock .di[data-cle="stats"]').click();
    const verrou = page.locator('.pf-win--verrou');
    await verrou.waitFor();
    check('cadenas sans prix ni achat', !(await verrou.innerText()).includes('€') && !(await verrou.innerText()).includes('Passer à'));
  });

  await cas('Essai, chauffeur', donnees.essai.comptes.route.email, { mobile: true }, async (page) => {
    check('ni cadenas, ni pastille, ni fenêtre de forfait', await page.locator('.pf-marque, .pf-pill, .pf-win').count() === 0);
  });

  await cas('Essai terminé, administrateur sur téléphone', donnees.fini.comptes.chef.email, { mobile: true }, async (page) => {
    await page.locator('.pf-win--demarrage .pf-fermer').click({ timeout: 2000 }).catch(() => {});
    check('pastille « Essai terminé »', (await pastille(page).innerText()).includes('Essai terminé'));
    check('bandeau de lecture seule', (await page.locator('.pf-bandeau').innerText()).includes('consultation et export seulement'));
    await pastille(page).click({ timeout: 4000 }).catch(() => {});
    await page.locator('.pf-win--forfait').waitFor({ timeout: 5000 }).catch(() => {});
    check('toucher la pastille ouvre « Mon forfait »', await page.locator('.pf-win--forfait').count() === 1);
  });

  await cas('Désactivée, administrateur', donnees.coupee.comptes.chef.email, {}, async (page) => {
    const ecran = page.locator('.pf-bloque');
    check('écran « désactivé »', await ecran.isVisible());
    const texte = await ecran.innerText();
    check('motif et message', texte.includes('paiement non reçu') && texte.includes('Le prélèvement de ce mois a été refusé.'), texte);
    check('« Régler le paiement » et « Voir les factures »', texte.includes('Régler le paiement') && texte.includes('Voir les factures'));
  });

  await cas('Désactivée, chauffeur', donnees.coupee.comptes.route.email, { mobile: true }, async (page) => {
    const texte = await page.locator('.pf-bloque').innerText();
    check('« L’application est en pause. »', texte.includes('L’application est en pause.') && texte.includes('Contactez votre responsable'));
    check('aucun paiement proposé', !texte.includes('Régler') && !texte.includes('€'));
  });

  await cas('Interne', donnees.interne.comptes.chef.email, {}, async (page) => {
    check('aucun changement : ni pastille, ni cadenas, ni fenêtre', await page.locator('.pf-pill, .pf-marque, .pf-win, .pf-bandeau').count() === 0);
  });

  await cas('Propriétaire', donnees.hamdi.comptes.patron.email, {}, async (page) => {
    check('pastille « Accès illimité »', (await pastille(page).innerText()).includes('Accès illimité'));
    check('icône « Administration » dans le Dock', await page.locator('#lg-dock .di[data-cle="administration"]').isVisible());
  });

  await cas('Administration sur téléphone', donnees.hamdi.comptes.patron.email, { mobile: true }, async (page) => {
    await page.evaluate(async () => (await import('/assets/js/administration.js')).ouvrirAdministration());
    await page.locator('.pa-rangee').first().waitFor();
    const boite = await page.locator('.pf-win--administration').boundingBox();
    check('la fenêtre tient dans 390 px', boite.x >= 0 && boite.x + boite.width <= 390, `${boite.x} + ${boite.width}`);
  });

  await cas('Payante sur téléphone : aucun « null » à l’écran', donnees.payante.comptes.chef.email, { mobile: true }, async (page) => {
    const sansNull = async (nom, selecteur) => {
      const texte = await page.locator(selecteur).innerText();
      check(`${nom} sans « null »`, !/(^|\n)null(\n|$)/.test(texte), texte.slice(0, 120));
    };
    await pastille(page).click();
    await page.locator('.pf-win--forfait').waitFor();
    await sansNull('« Mon forfait »', '.pf-win--forfait');
    await page.locator('.pf-win--forfait').getByText('Factures et paiement').click();
    await page.locator('.pf-win--factures').waitFor();
    await sansNull('« Factures et paiement »', '.pf-win--factures');
    await page.waitForTimeout(800);
    const largeurs = await page.locator('.pf-win--factures .pf-corps').evaluate((corps) => {
      const s = getComputedStyle(corps);
      const utile = corps.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      return [...corps.children].map((c) => Math.round(utile - c.getBoundingClientRect().width));
    });
    check('« Factures et paiement » : cartes en pleine largeur', largeurs.length > 0 && largeurs.every((e) => Math.abs(e) <= 2), largeurs.join(', '));
    await page.evaluate(async () => (await import('/assets/js/forfait.js')).ouvrirBienDemarrer());
    await page.locator('.pf-win--demarrage').waitFor();
    await sansNull('« Bien démarrer »', '.pf-win--demarrage');
  });

  await cas('Retour de paiement', donnees.fini.comptes.chef.email, { chemin: '?paiement=retour' }, async (page) => {
    await page.locator('.pf-win--commande').waitFor().catch(() => {});
    check('« Nous vérifions votre paiement… »', (await corps(page)).includes('Nous vérifions votre paiement'));
    check('adresse nettoyée', !page.url().includes('paiement='));
  });

  await cas('Payante, factures', donnees.payante.comptes.chef.email, {}, async (page) => {
    await pastille(page).click();
    await page.locator('.pf-win--forfait').getByText('Factures et paiement').click();
    await page.waitForTimeout(1500);
    const texte = await corps(page);
    check('facture et avoir listés', donnees.factures.every((f) => texte.includes(f.numero)), donnees.factures.map((f) => f.numero).join(', '));
    check('« Résilier l’abonnement »', texte.includes('Résilier l’abonnement'));
  });

  check('aucune erreur de script', erreurs.length === 0, erreurs.slice(0, 3).join(' | '));
} finally {
  await navigateur.close();
  await arreter();
}

console.log(`\n${checks} assertions, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
