// V1.7.0.3 — Signalements du téléphone : un identifiant par signalement, envoi par la file des livraisons.
import { ecrireMeta, lireMeta } from './stockage.js';
import { estEnLigne } from '../connectivite.js';
import { show } from '../ui/island.js';
import { el } from '../ui/dom.js';
import { genererUuid } from './blocs/commun.js';
import { bacSaisi, bacsDeZone, horsPlage, zoneDe } from './zones.js';

const empreinte = (p) => JSON.stringify([p.valeur ?? null, p.decision ?? null, p.note ?? null, p.bacs, p.media_id ?? null]);

/** Signalement à envoyer pour une réponse : nouveau, ou modifié depuis le dernier envoi ; sinon null. */
function aEnvoyer(porteur, anomalie, champs) {
  if (!porteur.signalement_id && !anomalie) return null;
  const charge = { id: porteur.signalement_id ?? genererUuid(), releve_le: porteur.releve_le ?? porteur.pris_le ?? new Date().toISOString(), ...champs };
  if (porteur.envoi === empreinte(charge)) return null;
  return {
    charge,
    marquer: () => Object.assign(porteur, { signalement_id: charge.id, releve_le: charge.releve_le, envoi: empreinte(charge) }),
  };
}

/**
 * Signalements en attente d'envoi d'une étape (livraison) ou du chargement.
 * @param {{definition: object, etape: object, reponses: object, unites: object[], base: object, scellesChargement?: object}} p
 */
export function signalementsAEnvoyer({ definition, etape, reponses, unites, base }) {
  const liste = [];
  for (const action of etape?.actions || []) {
    const rep = reponses?.[action.code];
    if (action.bloc === 'mesure' && action.zone && rep && typeof rep.valeur === 'number') {
      const bacs = bacsDeZone(unites, action.zone).map((u) => u.code);
      const anomalie = horsPlage(action, rep.valeur) && bacs.length > 0;
      // Incomplet (note, décision ou photo manquante) : rien ne part encore.
      const complet = !anomalie || (String(rep.note ?? '').trim() && (!action.decision || rep.decision)
        && (!action.photo_obligatoire || rep.media_id));
      if (!complet) continue;
      const s = aEnvoyer(rep, anomalie, {
        ...base, type: 'temperature', zone: action.zone, zone_libelle: zoneDe(definition, action.zone)?.libelle ?? action.libelle,
        seuil_min: action.seuil_min ?? null, seuil_max: action.seuil_max, valeur: rep.valeur, media_id: rep.media_id ?? null,
        bacs: bacs.length ? bacs : (rep.bacs_signales ?? []), decision: anomalie ? rep.decision ?? null : null, note: rep.note ?? null,
      });
      if (s) liste.push({ ...s, marquer: () => { s.marquer(); rep.bacs_signales = s.charge.bacs; } });
    }
    if (action.bloc === 'scelles' && rep?.bacs) {
      for (const unite of unites) {
        const bac = bacSaisi(rep.bacs, unite);
        if (!bac) continue;
        const anomalie = bac.etat !== 'intact';
        if (anomalie && !(String(bac.note ?? '').trim() && bac.decision)) continue;
        const zone = zoneDe(definition, unite.zone);
        const s = aEnvoyer(bac, anomalie, {
          ...base, type: 'scelle', zone: unite.zone ?? null, zone_libelle: zone?.libelle ?? null, bacs: [unite.code],
          decision: anomalie ? bac.decision ?? null : null, note: anomalie ? bac.note ?? null : 'Scellé finalement intact',
        });
        if (s) liste.push(s);
      }
    }
  }
  return liste;
}

/** Enfile les signalements (à part de la livraison : ils partent sans attendre la signature). */
export async function envoyerSignalements(liste, tourneeId) {
  if (!liste.length) return;
  const { enregistrerOperation } = await import('./envoi.js');
  const cle = `signalements:${tourneeId}`;
  const connus = new Set((await lireMeta(cle).catch(() => null))?.ids ?? []);
  for (const { charge, marquer } of liste) {
    await enregistrerOperation({ action: 'signalements.envoyer', payload: charge });
    marquer();
    connus.add(charge.id);
  }
  await ecrireMeta(cle, { ids: [...connus] }).catch(() => {});
  if (!estEnLigne()) show({ icon: 'info', title: 'Le bureau sera prévenu au retour du réseau.', duration: 4000 });
}

export async function nombreSignalements(tourneeId) {
  return (await lireMeta(`signalements:${tourneeId}`).catch(() => null))?.ids?.length ?? 0;
}

/** Signalement isolé (scellé au dépôt) : envoie si nouveau ou modifié. `porteur` garde son identifiant. */
export async function signalerUn(porteur, anomalie, champs, tourneeId) {
  const s = aEnvoyer(porteur, anomalie, champs);
  if (s) await envoyerSignalements([s], tourneeId);
}

// --- Textes et encadrés partagés avec le bureau ---

const degresSignalement = (v) => String(v).replace('.', ',').replace('-', '−');
const DECISIONS_SIGNALEMENT = { refuse: ['refusé', 'refusés'], accepte: ['accepté', 'acceptés'], laisse: ['laissé au dépôt', 'laissés au dépôt'] };
export const STATUTS_SIGNALEMENT = { nouveau: ['Nouveau', 't-r'], en_cours: ['En cours', 't-o'], clos: ['Clos', 't-n'] };

export const plageSignalement = (s) => (s.seuil_min === null || s.seuil_max === null
  ? '' : `${degresSignalement(s.seuil_min)}–${degresSignalement(s.seuil_max)} °C`);
export const valeurSignalement = (s) => (s.valeur === null ? '' : `${degresSignalement(s.valeur)} °C`);

/** « 14:10 » aujourd'hui, sinon « 22 déc. 14:10 ». */
export function momentSignalement(texte, aujourdhui = 'Aujourd’hui ') {
  const d = new Date(String(texte).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? `${aujourdhui}${heure}`
    : `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${heure}`;
}

/** Titre et détail courts d'un signalement. `mot(n)` : « bac » ou « bacs ». */
export function texteSignalement(s, mot) {
  const n = s.bacs.length;
  const decision = DECISIONS_SIGNALEMENT[s.decision]?.[n > 1 ? 1 : 0] ?? '';
  const lieu = s.lieu_nom || 'Dépôt';
  if (s.type === 'temperature') {
    return {
      titre: [valeurSignalement(s), plageSignalement(s) ? `${mot(2)} ${plageSignalement(s)}` : s.zone_libelle].filter(Boolean).join(' · '),
      lieu,
      detail: [n ? `${n} ${mot(n)}` : '', decision].filter(Boolean).join(' '),
    };
  }
  return { titre: 'Scellé rompu ou absent', lieu, detail: [s.bacs.join(', '), decision].filter(Boolean).join(' · ') };
}

/** Encadré rouge de la fiche : valeur, décision, note et suite donnée. */
export function encadreSignalement(s, mot) {
  const t = texteSignalement(s, mot);
  return el('div', { className: 'ph-encadre' }, [
    el('b', { text: `Signalement · ${t.titre}` }),
    el('span', { text: [momentSignalement(s.releve_le, ''), t.detail].filter(Boolean).join(' · ') }),
    s.note ? el('span', { text: `Note : ${s.note}` }) : null,
    el('span', { text: s.statut === 'clos'
      ? `Suite donnée : ${s.suite}${s.clos_par_nom ? ` (${s.clos_par_nom})` : ''}`
      : 'Suite pas encore donnée.' }),
  ]);
}
