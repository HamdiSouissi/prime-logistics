// V1.7.0.3 — Fin de tournée d'une activité à zones : bacs à rendre au dépôt et reprises.
import { el } from '../ui/dom.js';
import { motUnite, titreUnite } from '../activite-config.js';
import { formatDuration } from '../ui/format.js';
import { enteteFeuille, fermerFeuille, iconeLv, normaliserCode, ouvrirFeuille } from '../livraison/ui.js';
import { ouvrirScannerSerie } from '../livraison/scan.js';
import { rendreUnites } from '../livraison/unites.js';
import { nombreSignalements } from '../livraison/signalements.js';
import { lireLivraisonLocale } from '../livraison/feuille-livraison.js';
import { etiquettePlage, MOTIF_TEMPERATURE, tagZone, zonesDe } from '../livraison/zones.js';
import { nomArret } from '../v11.js';

const aRendre = (u) => u.statut !== 'livre' && u.statut !== 'manquant' && !u.rendu_le;

const arretDe = (stops, u) => stops.find((s) => s.placeId && s.placeId === u.lieu_id) ?? stops.find((s) => s.id === u.arret_id) ?? null;

const titreSection = (texte) => el('div', { className: 'co-titre' }, [el('span', { text: texte })]);

/** Raison d'un groupe : « 2 bacs refusés · 9,4 °C », « 1 bac · fermé ». */
function raison(groupe, liv) {
  const n = groupe.bacs.length;
  const refuse = groupe.bacs.every((u) => u.statut === 'refuse');
  const texte = `${n} ${motUnite(n)}${refuse ? ` refusé${n > 1 ? 's' : ''}` : ''}`;
  if (refuse && groupe.bacs[0].motif === MOTIF_TEMPERATURE) {
    const valeur = Object.values(liv?.reponses ?? {}).map((e) => e?.[`temp_${groupe.zone}`]?.valeur).find((v) => typeof v === 'number');
    if (valeur !== undefined) return `${texte} · ${String(valeur).replace('.', ',')} °C`;
  }
  const motif = groupe.bacs[0].motif ?? groupe.stop?.failReason ?? '';
  return motif ? `${texte} · ${motif.toLocaleLowerCase('fr-FR')}` : texte;
}

/** Un scan ou un appui par bac, puis « Confirmer ». */
function ouvrirRendre(tour, unites, definition, surFini) {
  const restants = unites.filter(aRendre);
  const choisis = new Set();
  const corps = el('div', { className: 'lv-body' });
  const confirmer = el('button', { type: 'button', className: 'lv-pill off co-pill', text: 'Confirmer' });
  let modale = null;
  const rendre = () => {
    corps.replaceChildren(
      el('button', {
        type: 'button', className: 'lv-pill k co-pill co-fixe',
        on: {
          click: async () => {
            await ouvrirScannerSerie({
              titre: `Rendre les ${motUnite(2)}`,
              compteur: () => `${choisis.size} sur ${restants.length}`,
              surCode: async (code) => {
                const bac = restants.find((u) => u.code === normaliserCode(code));
                if (!bac) return { ton: 'erreur', titre: 'Pas dans la liste', actions: [{ libelle: 'Rescanner', principal: true }] };
                if (choisis.has(bac.id)) return { ton: 'alerte', titre: 'Déjà pointé', pastille: 'deja' };
                choisis.add(bac.id);
                return { ton: 'ok', titre: 'À rendre' };
              },
            });
            rendre();
          },
        },
      }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode(`Scanner un ${motUnite(1)}`)]),
      el('div', { className: 'lv-card co-carte' }, restants.map((u) => el('button', {
        type: 'button', className: 'lv-row', attrs: { 'aria-pressed': String(choisis.has(u.id)) },
        on: { click: () => { if (choisis.has(u.id)) choisis.delete(u.id); else choisis.add(u.id); rendre(); } },
      }, [
        el('span', { className: 'lv-grow co-code', text: u.code }),
        tagZone(definition, u),
        el('span', { className: `lv-tag ${choisis.has(u.id) ? 't-g' : 't-n'}`, text: choisis.has(u.id) ? 'Rendu' : 'À rendre' }),
      ]))),
    );
    confirmer.className = `lv-pill co-pill ${choisis.size ? 'k' : 'off'}`;
    confirmer.disabled = choisis.size === 0;
  };
  confirmer.addEventListener('click', async () => {
    await rendreUnites(tour, restants.filter((u) => choisis.has(u.id)));
    fermerFeuille(modale);
    surFini();
  });
  rendre();
  const titre = `Rendre les ${motUnite(2)}`;
  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [confirmer]),
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('co-feuille');
}

/** Définition de la livraison, pour les libellés des zones. */
async function definitionDe(tour) {
  for (const stop of tour.stops ?? []) {
    const liv = await lireLivraisonLocale(stop.id);
    if (liv?.definition && zonesDe(liv.definition).length) return liv.definition;
  }
  const { getConfigLivraison } = await import('../auth.js');
  return getConfigLivraison()?.protocoles?.magasin?.definition ?? null;
}

export async function afficherBilanBacs(zone, tour, unites) {
  const stops = tour.stops ?? [];
  const definition = await definitionDe(tour);
  const signalements = await nombreSignalements(tour.id);
  const charges = unites.filter((u) => u.statut !== 'manquant');
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [el('small', { text: libelle }), el('b', { className: classe, text: valeur })]);
  const blocs = [el('div', { className: 'co-chiffres co-carte-bilan' }, [
    chiffre(`${titreUnite()} remis`, `${charges.filter((u) => u.statut === 'livre').length} sur ${charges.length}`, 'is-vert'),
    chiffre(signalements > 1 ? 'Signalements' : 'Signalement', String(signalements), signalements ? 'is-rouge' : ''),
    chiffre('Temps total', formatDuration(tour.totals?.realS)),
  ])];

  const restants = unites.filter(aRendre);
  if (restants.length) {
    const groupes = new Map();
    for (const u of restants) {
      const cle = `${u.lieu_id ?? u.arret_id ?? u.id}|${u.surveille ? '!' : u.zone}`;
      if (!groupes.has(cle)) groupes.set(cle, { stop: arretDe(stops, u), zone: u.zone, surveille: u.surveille, bacs: [] });
      groupes.get(cle).bacs.push(u);
    }
    const lignes = [];
    for (const groupe of groupes.values()) {
      const liv = groupe.stop ? await lireLivraisonLocale(groupe.stop.id) : null;
      const z = zonesDe(definition).find((x) => x.code === groupe.zone);
      lignes.push(el('div', { className: 'co-ramener__ligne' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'co-ramener__nom', text: groupe.stop ? nomArret(groupe.stop).nom : 'Destinataire inconnu' }),
          el('span', { className: 'lv-sub', text: raison(groupe, liv) }),
        ]),
        el('span', { className: `lv-tag ${groupe.surveille ? 't-k' : 't-n'}`, text: groupe.surveille ? 'Surveillé' : etiquettePlage(z) }),
      ]));
    }
    const n = restants.length;
    blocs.push(el('div', { className: 'co-ramener' }, [
      el('div', { className: 'co-ramener__tete' }, [
        el('span', { className: 'co-ramener__ico' }, [iconeLv('colis', { taille: 20, couleur: '#fff' })]),
        el('div', {}, [
          el('div', { className: 'co-ramener__titre', text: `${n} ${motUnite(n)} non remis à rendre` }),
          el('div', { className: 'co-ramener__sous', text: 'Remettez-les au dépôt dès l’arrivée' }),
        ]),
      ]),
      ...lignes,
    ]), el('button', {
      type: 'button', className: 'lv-pill k co-pill ph-rendre', text: `Rendre les ${motUnite(2)}`,
      on: { click: () => ouvrirRendre(tour, unites, definition, () => void afficherBilanBacs(zone, tour, unites)) },
    }));
  }
  zone.replaceChildren(...blocs);
}

/** « REPRIS EN TOURNÉE » : bacs vides et retours cumulés des livraisons. */
export async function afficherReprises(zone, tour) {
  let vides = 0;
  let retours = 0;
  let concerne = false;
  for (const stop of tour.stops ?? []) {
    const liv = await lireLivraisonLocale(stop.id);
    for (const etape of liv?.definition?.etapes ?? []) {
      for (const action of (etape.actions ?? []).filter((a) => a.bloc === 'reprises')) {
        concerne = true;
        const rep = liv.reponses?.[etape.code]?.[action.code];
        vides += Number(rep?.vides) || 0;
        retours += rep?.retours?.length ?? 0;
      }
    }
  }
  if (!concerne) return;
  const ligne = (nom, n) => el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow', text: nom }), el('b', { text: String(n) })]);
  zone.replaceChildren(titreSection('REPRIS EN TOURNÉE'), el('div', { className: 'lv-card co-carte' }, [
    ligne(`${titreUnite()} vides`, vides),
    ligne('Retours des officines', retours),
  ]));
}
