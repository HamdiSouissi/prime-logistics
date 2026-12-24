// Bloc « compteur_par_point » : quantité trouvée pour chaque point, au chargement.

import { el } from '../../ui/dom.js';
import { badgeNumero, compteur } from '../ui.js';
import { titreSection } from './commun.js';

/** Style « cartes » : une liste directe, du dernier arrêt au premier ; un tiret n'est pas un zéro. */
function vueCartes(action, contexte, { stopIds, nbComptes, complet, manque }) {
  const { stops, ch, sauver, redessiner } = contexte;
  return {
    cle: 'cagettes',
    complet,
    reste: null,
    libelleValider: manque > 0 ? `Valider · ${manque} arrêt${manque > 1 ? 's' : ''} à compter` : null,
    avant: () => [
      titreSection(String(action.libelle).toLocaleUpperCase('fr-FR'), `${nbComptes} arrêt${nbComptes > 1 ? 's' : ''} sur ${stopIds.length}`),
      el('div', { className: 'lv-card co-carte', attrs: { role: 'list' } }, stops.map((stop, i) => {
        const val = ch.cagettes?.[stop.id] ?? null;
        return el('div', { className: 'lv-row ch-cag', attrs: { role: 'listitem' } }, [
          el('span', { className: `co-num${val === null ? '' : ' is-ok'}`, text: String(i + 1) }),
          el('b', { className: 'lv-grow', text: stop.nom || stop.label || '' }),
          compteur(val, {
            min: 0,
            surChange: (v) => {
              ch.cagettes = { ...(ch.cagettes || {}), [stop.id]: v };
              void sauver();
              redessiner();
            },
          }),
        ]);
      }).reverse()),
    ],
  };
}

export default {
  type: 'compteur_par_point',

  satisfait(action, reponse, contexte) {
    const min = Number.isFinite(Number(action.min)) ? Number(action.min) : 0;
    const arrets = contexte?.arretsTournee;
    if (!Array.isArray(arrets) || arrets.length === 0) return false;
    return arrets.every((id) => {
      const v = reponse?.[id];
      return v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= min;
    });
  },

  /** Chargement au dépôt : un compteur par point, dans une liste qui défile. */
  vueChargement(action, contexte) {
    const { stops, ch, photos, sauver, etat, redessiner: dessiner } = contexte;
    const stopIds = stops.map((s) => s.id);
    const nbComptes = stopIds.filter((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null).length;
    const complet = stops.length === 0 || nbComptes === stops.length;
    const manque = Math.max(0, stops.length - nbComptes);
    let listeCagettes = null;
    if (contexte.cartes) return vueCartes(action, contexte, { stopIds, nbComptes, complet, manque });
    return {
      cle: 'cagettes',
      titre: action.libelle,
      compte: `${nbComptes} / ${stops.length}`,
      complet,
      reste: manque > 0 ? `${manque} point${manque > 1 ? 's' : ''} à compter` : null,
      contenu: () => {
        listeCagettes = el('div', {
          className: 'lv-cag-liste',
          attrs: { role: 'list', 'aria-label': 'Cagettes trouvées par point' },
          on: { scroll: () => { etat.scroll = listeCagettes.scrollTop; } },
        });
        for (const stop of stops) {
          const val = ch.cagettes?.[stop.id] ?? null;
          const prepCag = stop.preparation?.cagettes;
          const aEcart = prepCag !== null && prepCag !== undefined && val !== null && Number(val) !== Number(prepCag);
          const ecart = aEcart ? Math.abs(Number(val) - Number(prepCag)) : 0;
          listeCagettes.append(el('div', {
            className: `lv-row${val === null ? ' lv-cag-manquant' : ''}`,
            style: aEcart ? { background: 'rgba(255,240,214,.6)' } : undefined,
            attrs: { role: 'listitem', 'data-arret': String(stop.id) },
          }, [
            badgeNumero(stop),
            el('div', { className: 'lv-grow' }, [
              el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: stop.nom || stop.label || '' }),
              aEcart
                ? el('div', {
                  style: { fontSize: '12px', fontWeight: '600', color: '#7A4A00' },
                  text: `Préparé : ${prepCag} · écart de ${ecart}`,
                })
                : null,
            ].filter(Boolean)),
            compteur(val, {
              min: 0,
              alerte: val === null,
              surChange: (v) => {
                const avant = stopIds.every((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null);
                ch.cagettes = { ...(ch.cagettes || {}), [stop.id]: v };
                const apres = stopIds.every((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null);
                // Dernier point compté : on passe directement aux photos s'il en manque.
                if (!avant && apres && !photos.completes) contexte.ouvrirSection('photos');
                void sauver();
                dessiner();
              },
            }),
          ]));
        }
        const contenu = [listeCagettes];
        if (stops.length > 5) {
          contenu.push(el('div', { className: 'lv-cag-pied' }, [
            el('span', { text: `↕ Faites défiler pour voir les ${stops.length} points` }),
          ]));
        }
        return contenu;
      },
      /** La position de défilement survit au redessin (chaque −/+ redessine). */
      apresDessin: () => {
        if (!listeCagettes) return;
        const liste = listeCagettes;
        requestAnimationFrame(() => { liste.scrollTop = etat.scroll ?? 0; });
      },
      /** Amène le premier point pas encore compté. */
      defiler: (corps) => {
        const liste = corps.querySelector('.lv-cag-liste');
        const manquant = liste?.querySelector('.lv-cag-manquant');
        if (liste && manquant) {
          liste.scrollTo({ top: Math.max(0, manquant.offsetTop - 8), behavior: 'smooth' });
          manquant.querySelector('.lv-stp')?.animate?.(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }],
            { duration: 380 },
          );
        }
      },
    };
  },
};
