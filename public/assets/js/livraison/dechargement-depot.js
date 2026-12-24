// V1.7.0.5 — Écrans E8 (Déchargement au dépôt) et E9 (Unité manquante).
// S'ouvre avant `finishLiveTour` dès qu'au moins une unité a été enlevée.
// Tout fonctionne hors ligne ; la reprise après fermeture restaure le pointage exact.
import { el } from '../ui/dom.js';
import { getConfigLivraison } from '../auth.js';
import { show } from '../ui/island.js';
import { normaliserCodeCollecte } from './code-collecte.js';
import { enfilerChargement } from './envoi.js';
import { lireChargement, sauverChargement } from './stockage.js';
import { demanderTexte, formaterHeure, iconeLv } from './ui.js';
import { chargerUnites, completerUnite, detailColis, unitesPourEnvoi, unitesTour } from './unites.js';

function uuid() {
  return globalThis.crypto?.randomUUID?.()
    ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

function protocoleRetour() {
  return getConfigLivraison()?.protocoles?.retour ?? null;
}

function actionDepot(def) {
  return (def?.etapes ?? []).flatMap((e) => e.actions ?? []).find((a) => a.bloc === 'scan_unites' && a.mode === 'depot') ?? null;
}

/**
 * Ouvre E8 si la tournée a un protocole `retour` et au moins une unité enlevée
 * pas encore validée au dépôt. Retourne true si on peut poursuivre `finishLiveTour`,
 * false si le chauffeur a annulé / fermé.
 */
export async function ouvrirDechargementSiRequis(tour) {
  const proto = protocoleRetour();
  if (!proto || !tour?.id) return true;
  await chargerUnites(tour);
  const enlevees = unitesTour(tour).filter((u) => u.statut === 'collecte');
  if (!enlevees.length) return true;

  const existant = await lireChargement(tour.id, 'retour');
  if (existant?.statut === 'valide') return true;

  return new Promise((resolve) => {
    void afficherDechargement(tour, proto, existant, resolve);
  });
}

/** Reprise automatique si l'application a été fermée pendant le déchargement. */
export async function rouvrirDechargementSiEnCours(tour) {
  const proto = protocoleRetour();
  if (!proto || !tour?.id) return false;
  const existant = await lireChargement(tour.id, 'retour');
  if (!existant || existant.statut !== 'en_cours') return false;
  await chargerUnites(tour);
  const enlevees = unitesTour(tour).filter((u) => u.statut === 'collecte');
  if (!enlevees.length) return false;
  void afficherDechargement(tour, proto, existant, () => {});
  return true;
}

async function afficherDechargement(tour, proto, existant, done) {
  document.querySelector('.en-depot-overlay')?.remove();
  const action = actionDepot(proto.definition);
  const obligatoire = action ? action.obligatoire !== false : true;
  const prevenirBureau = action ? action.prevenir_bureau !== false : true;

  let ch = existant ?? {
    id: uuid(),
    tournee_id: tour.id,
    type: 'retour',
    protocole_id: proto.id,
    debut: new Date().toISOString(),
    fin: null,
    statut: 'en_cours',
    cagettes: {},
    reponses: {},
    medias: [],
    unites: [],
    envoye: false,
  };
  await sauverChargement(ch);

  const nomsLieux = new Map();
  for (const s of tour.stops ?? []) {
    if (s.placeId) nomsLieux.set(s.placeId, s.label || s.name || 'Expéditeur');
  }
  const groupesOuverts = new Set();

  const overlay = el('div', { className: 'lv-overlay en-depot-overlay' });
  document.body.append(overlay);

  const sauvegarderEtat = async (valider = false) => {
    const unitesEnvoyees = unitesPourEnvoi(tour, { depot: true }).map((u) => {
      const pleine = unitesTour(tour).find((x) => x.id === u.id);
      return {
        ...u,
        lieu_id: pleine?.lieu_id ?? null,
        arret_id: pleine?.arret_id ?? null,
        ...(pleine?.ecart_id ? { ecart_id: pleine.ecart_id } : {}),
      };
    });
    ch = {
      ...ch,
      statut: valider ? 'valide' : 'en_cours',
      fin: valider ? new Date().toISOString() : null,
      unites: unitesEnvoyees,
    };
    await sauverChargement(ch);
    await enfilerChargement(ch);
  };

  const ouvrirManquante = (unite) => {
    document.querySelector('.en-manquante-overlay')?.remove();
    let choix = unite.depot_etat === 'remis_tiers' ? 'remis_tiers'
      : (unite.depot_etat === 'introuvable' ? 'introuvable' : null);
    const noteInput = el('input', {
      className: 'co-champ',
      attrs: { type: 'text', maxlength: '200', placeholder: 'Ex. : sac non retrouvé, camion vérifié' },
    });
    noteInput.value = unite.depot_note || '';
    const noteWrap = el('label', { className: 'co-bloc' });
    const btnEnreg = el('button', { type: 'button', className: 'lv-pill', text: 'Enregistrer' });

    const majUI = () => {
      const besoinNote = choix !== null && choix !== 'decharge';
      noteWrap.style.display = besoinNote ? '' : 'none';
      btnEnreg.disabled = !choix || (besoinNote && !noteInput.value.trim());
    };

    noteInput.addEventListener('input', majUI);
    noteWrap.append(
      el('div', { className: 'lv-cap' }, [el('span', { text: 'NOTE' }), el('span', { text: 'Obligatoire' })]),
      noteInput,
    );

    const options = [
      { code: 'decharge', titre: 'Retrouvée dans le camion', sous: null },
      { code: 'remis_tiers', titre: 'Remise à quelqu’un d’autre', sous: null },
      { code: 'introuvable', titre: 'Introuvable', sous: prevenirBureau ? 'Le bureau est prévenu' : null },
    ];
    const carteOptions = el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'Situation' } });
    const peindreOptions = () => {
      carteOptions.replaceChildren(...options.map((opt) => {
        const sel = choix === opt.code;
        return el('button', {
          type: 'button',
          className: `lv-row${sel ? ' is-sel' : ''}`,
          attrs: { role: 'radio', 'aria-checked': String(sel) },
          on: { click: () => { choix = opt.code; peindreOptions(); majUI(); } },
        }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: sel ? 'pa-fort' : '', text: opt.titre }),
            opt.sous ? el('span', { className: 'lv-sub co-bloc', text: opt.sous }) : null,
          ]),
          el('span', { className: `co-radio${sel ? ' is-on' : ''}` }),
        ]);
      }));
    };
    peindreOptions();
    majUI();

    const modal = el('div', { className: 'lv-overlay en-manquante-overlay' }, [
      el('section', { className: 'lv-sheet en-sheet-bas', attrs: { 'aria-label': `Unité ${unite.code}` } }, [
        el('div', { className: 'lv-tb' }, [
          el('h1', { className: 'lv-title', text: `Unité ${unite.code}` }),
          el('button', {
            type: 'button', className: 'lv-x', attrs: { 'aria-label': 'Fermer' },
            on: { click: () => modal.remove() },
          }, [el('span', {}, [iconeLv('fermer', { taille: 14 })])]),
        ]),
        el('div', { className: 'lv-body' }, [
          el('div', { className: 'lv-card en-bandeau en-bandeau--danger' }, [
            el('div', {}, [
              el('div', { className: 'en-bandeau__titre', text: `Enlevée à ${formaterHeure(unite.statut_le) || '—'}, pas déchargée` }),
              el('div', { className: 'lv-sub', text: [nomsLieux.get(unite.lieu_id) || 'Expéditeur', detailColis(unite)].filter(Boolean).join(' · ') }),
            ]),
          ]),
          el('div', { className: 'lv-cap' }, [el('span', { text: 'OÙ EST-ELLE ?' }), el('span', { text: 'Obligatoire' })]),
          carteOptions,
          noteWrap,
        ]),
        el('div', { className: 'lv-foot' }, [btnEnreg]),
      ]),
    ]);

    btnEnreg.addEventListener('click', async () => {
      const note = choix === 'decharge' ? null : noteInput.value.trim().slice(0, 200);
      const ecartId = choix === 'decharge' ? null : (unite.ecart_id || uuid());
      await completerUnite(tour, unite, {
        depot_etat: choix,
        depot_le: new Date().toISOString(),
        depot_note: note,
        ...(ecartId ? { ecart_id: ecartId } : {}),
      });
      await sauvegarderEtat(false);
      modal.remove();
      dessiner();
    });

    document.body.append(modal);
  };

  const ouvrirScanner = async () => {
    const { ouvrirScannerSerie } = await import('./scan.js');
    const liste = () => unitesTour(tour).filter((u) => u.statut === 'collecte');
    await ouvrirScannerSerie({
      titre: 'Scanner les unités',
      compteur: () => {
        const l = liste();
        const ok = l.filter((u) => u.depot_etat === 'decharge').length;
        return `${ok} sur ${l.length} déchargées`;
      },
      surCode: async (brut) => {
        const code = normaliserCodeCollecte(brut);
        const u = liste().find((x) => x.code.toUpperCase() === code.toUpperCase());
        if (!u) return { ton: 'erreur', titre: 'Unité inconnue dans cette tournée', detail: code };
        if (u.depot_etat === 'decharge') {
          return { ton: 'alerte', titre: 'Déjà déchargée', detail: nomsLieux.get(u.lieu_id) || '', pastille: 'deja' };
        }
        await completerUnite(tour, u, { depot_etat: 'decharge', depot_le: new Date().toISOString(), depot_note: null });
        await sauvegarderEtat(false);
        dessiner();
        return { ton: 'ok', titre: `${u.code} déchargée`, detail: nomsLieux.get(u.lieu_id) || '' };
      },
    });
  };

  const marquerRestantes = async () => {
    const restantes = unitesTour(tour).filter((u) => u.statut === 'collecte' && !u.depot_etat);
    if (!restantes.length) return;
    const note = await demanderTexte({
      titre: `Marquer les ${restantes.length} restante${restantes.length > 1 ? 's' : ''} manquante${restantes.length > 1 ? 's' : ''}`,
      message: 'Ces unités seront signalées introuvables au dépôt.',
      label: 'NOTE COMMUNE (OBLIGATOIRE)',
      placeholder: 'Ex. : vérifié dans le camion, absentes',
      maxlength: 200,
      texteValider: 'Marquer manquantes',
    });
    if (!note || !note.trim()) return;
    const propre = note.trim().slice(0, 200);
    const now = new Date().toISOString();
    for (const u of restantes) {
      await completerUnite(tour, u, {
        depot_etat: 'introuvable',
        depot_le: now,
        depot_note: propre,
        ecart_id: u.ecart_id || uuid(),
      });
    }
    await sauvegarderEtat(false);
    dessiner();
  };

  const dessiner = () => {
    const enlevees = unitesTour(tour).filter((u) => u.statut === 'collecte');
    const dechargees = enlevees.filter((u) => u.depot_etat === 'decharge').length;
    const pointees = enlevees.filter((u) => Boolean(u.depot_etat)).length;
    const restantes = enlevees.length - pointees;
    const pct = enlevees.length ? Math.round((dechargees / enlevees.length) * 100) : 100;

    // Groupement par expéditeur
    const parLieu = new Map();
    for (const u of enlevees) {
      const cle = u.lieu_id || '_inconnu';
      if (!parLieu.has(cle)) parLieu.set(cle, { nom: nomsLieux.get(cle) || 'Expéditeur', unites: [] });
      parLieu.get(cle).unites.push(u);
    }

    const lignesGroupes = [];
    for (const [cle, g] of parLieu.entries()) {
      const ok = g.unites.filter((u) => u.depot_etat === 'decharge').length;
      const complet = ok === g.unites.length;
      const ouvert = !complet || groupesOuverts.has(cle);
      lignesGroupes.push(el('button', {
        type: 'button',
        className: 'lv-row',
        on: {
          click: () => {
            if (groupesOuverts.has(cle)) groupesOuverts.delete(cle);
            else groupesOuverts.add(cle);
            dessiner();
          },
        },
      }, [
        el('span', { className: 'lv-grow pa-fort', text: g.nom }),
        el('span', { className: `lv-tag ${complet ? 't-g' : 't-o'}`, text: `${ok} sur ${g.unites.length}` }),
      ]));
      if (ouvert) {
        for (const u of g.unites) {
          const tag = u.depot_etat === 'decharge'
            ? { cl: 't-g', txt: 'Déchargée' }
            : u.depot_etat === 'introuvable'
              ? { cl: 't-r', txt: 'Introuvable' }
              : u.depot_etat === 'remis_tiers'
                ? { cl: 't-o', txt: 'Remise à un tiers' }
                : { cl: 't-n', txt: 'À décharger' };
          lignesGroupes.push(el('button', {
            type: 'button',
            className: 'lv-row en-depot-unite',
            on: {
              click: async () => {
                if (!u.depot_etat) {
                  ouvrirManquante(u);
                } else {
                  ouvrirManquante(u);
                }
              },
            },
          }, [
            el('span', { className: 'lv-grow' }, [
              el('span', { className: 'co-code', text: u.code }),
              detailColis(u) ? el('span', { className: 'lv-sub co-bloc', text: detailColis(u) }) : null,
            ]),
            el('span', { className: `lv-tag ${tag.cl}`, text: tag.txt }),
          ]));
        }
      }
    }

    const peutValider = !obligatoire || restantes === 0;
    const btnValider = el('button', {
      type: 'button',
      className: 'lv-pill',
      attrs: peutValider ? {} : { disabled: 'disabled' },
      text: restantes > 0 && obligatoire
        ? `Valider · ${restantes} unité${restantes > 1 ? 's' : ''} à pointer`
        : 'Valider le déchargement',
      on: {
        click: async () => {
          if (!peutValider) return;
          await sauvegarderEtat(true);
          overlay.remove();
          show('Déchargement enregistré');
          done(true);
        },
      },
    });

    const pied = el('div', { className: 'lv-foot en-foot-col' }, [
      restantes > 0
        ? el('button', {
          type: 'button',
          className: 'en-lien-centre',
          text: `Marquer les ${restantes} restante${restantes > 1 ? 's' : ''} manquante${restantes > 1 ? 's' : ''}`,
          on: { click: () => void marquerRestantes() },
        })
        : null,
      !obligatoire && restantes > 0
        ? el('button', {
          type: 'button',
          className: 'lv-pill lv-pill--w',
          text: 'Terminer sans décharger',
          on: { click: () => { overlay.remove(); done(true); } },
        })
        : null,
      btnValider,
    ]);

    overlay.replaceChildren(el('section', { className: 'lv-sheet', attrs: { 'aria-label': 'Déchargement au dépôt' } }, [
      el('div', { className: 'lv-tb' }, [
        el('h1', { className: 'lv-title', text: 'Déchargement au dépôt' }),
        el('span', { className: 'lv-tag t-r', text: `● ${formaterHeure(new Date().toISOString())}` }),
        el('button', {
          type: 'button', className: 'lv-x', attrs: { 'aria-label': 'Fermer' },
          on: { click: () => { overlay.remove(); done(false); } },
        }, [el('span', {}, [iconeLv('fermer', { taille: 14 })])]),
      ]),
      el('div', { className: 'lv-body' }, [
        el('div', { className: 'lv-card en-depot-compteur' }, [
          el('div', { className: 'en-depot-chiffre' }, [
            el('strong', { text: String(dechargees) }),
            el('span', { text: `sur ${enlevees.length} unités déchargées` }),
          ]),
          el('div', { className: 'en-barre' }, [
            el('div', { className: 'en-barre__rempli', style: { width: `${pct}%` } }),
          ]),
          el('button', {
            type: 'button', className: 'lv-pill',
            on: { click: () => void ouvrirScanner() },
          }, [iconeLv('scan', { taille: 18, couleur: '#fff' }), document.createTextNode('Scanner les unités')]),
        ]),
        el('div', { className: 'lv-cap' }, [el('span', { text: 'PAR EXPÉDITEUR' })]),
        el('div', { className: 'lv-card co-carte' }, lignesGroupes),
      ]),
      pied,
    ]));
  };

  dessiner();
}
