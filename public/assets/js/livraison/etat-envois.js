// V1.4 — État des envois et feuille « Envois » (chauffeur).
import { clear, el } from '../ui/dom.js';
import { estEnLigne } from '../connectivite.js';
import { nombreEnAttente, synchroniser } from '../sync-queue.js';
import { nomArret } from '../v11.js';
import { derniereErreurEnvoi, envoiEnCours, traiterFileLivraison } from './envoi.js';
import {
  lireChargement,
  lireMeta,
  listerLivraisons,
  listerOperations,
  listerToutesPhotos,
} from './stockage.js';
import { badgeNumero, enteteFeuille, iconeLv, ouvrirFeuille } from './ui.js';

function calculerEtat({ refusCount, donneesCount, photosCount, existe, enLigne, enCours }) {
  if (refusCount > 0) return 'refuse';
  if (donneesCount + photosCount > 0) return enLigne && enCours ? 'en_cours' : 'en_attente';
  if (existe) return 'envoye';
  return 'rien';
}

export async function lireEtatEnvois(tour) {
  const enLigne = estEnLigne();
  const enCours = envoiEnCours();
  const [evenements, ops, toutesPhotos, livs, opsRejeteesMeta, charg] = await Promise.all([
    nombreEnAttente().catch(() => 0),
    listerOperations().catch(() => []),
    listerToutesPhotos().catch(() => []),
    listerLivraisons().catch(() => []),
    lireMeta('operations_rejetees').catch(() => []),
    tour?.id ? lireChargement(tour.id).catch(() => null) : Promise.resolve(null),
  ]);

  const opsListe = Array.isArray(ops) ? ops : [];
  const photosListe = Array.isArray(toutesPhotos) ? toutesPhotos : [];
  const opsRejetees = Array.isArray(opsRejeteesMeta) ? opsRejeteesMeta : [];

  const photosEnAttente = photosListe.filter((p) => p && p.envoye === false && p.rejetee !== true && p.blob);
  const photosRefusees = photosListe.filter((p) => p && p.rejetee === true);

  const operations = opsListe.length;
  const photos = photosEnAttente.length;

  const chId = charg?.id ?? null;
  const chDonnees = tour?.id
    ? opsListe.filter((o) => o.action === 'chargement.enregistrer' && o.payload?.tournee_id === tour.id).length
    : 0;
  const chPhotos = chId ? photosEnAttente.filter((p) => p.chargement_id === chId).length : 0;
  const chRefus = (chId ? photosRefusees.filter((p) => p.chargement_id === chId).length : 0)
    + (tour?.id ? opsRejetees.filter((o) => o.action === 'chargement.enregistrer' && o.payload?.tournee_id === tour.id).length : 0);

  const chargement = {
    etat: calculerEtat({
      refusCount: chRefus,
      donneesCount: chDonnees,
      photosCount: chPhotos,
      existe: Boolean(charg),
      enLigne,
      enCours,
    }),
    photos: chPhotos,
    donnees: chDonnees,
    refus: chRefus,
  };

  const livParArret = new Map((livs || []).map((l) => [l.arret_id, l]));
  const parArret = new Map();
  const idsArrets = new Set((tour?.stops || []).map((s) => s.id));

  for (const arretId of idsArrets) {
    if (!arretId) continue;
    const liv = livParArret.get(arretId) ?? null;
    const livId = liv?.id ?? null;
    const donnees = opsListe.filter((o) =>
      (o.action === 'livraison.enregistrer' && o.payload?.arret_id === arretId)
      || (livId && o.action === 'livraison.verrouiller' && o.payload?.id === livId)).length;
    const pCount = livId ? photosEnAttente.filter((p) => p.livraison_id === livId).length : 0;
    const rPhotos = livId ? photosRefusees.filter((p) => p.livraison_id === livId).length : 0;
    const rOps = opsRejetees.filter((o) =>
      o.payload?.arret_id === arretId || (livId && o.payload?.id === livId)).length;
    const rCount = rPhotos + rOps;
    parArret.set(arretId, {
      etat: calculerEtat({
        refusCount: rCount,
        donneesCount: donnees,
        photosCount: pCount,
        existe: Boolean(liv),
        enLigne,
        enCours,
      }),
      photos: pCount,
      donnees,
      refus: rCount,
    });
  }

  let refus = chargement.refus;
  for (const s of (tour?.stops || [])) refus += parArret.get(s.id)?.refus ?? 0;

  return {
    enLigne,
    enCours,
    evenements,
    operations,
    photos,
    refus,
    chargement,
    parArret,
  };
}

function detailsComptes(photos, donnees) {
  const parts = [];
  if (photos > 0) parts.push(`${photos} photo${photos > 1 ? 's' : ''}`);
  if (donnees > 0) parts.push(`${donnees} information${donnees > 1 ? 's' : ''}`);
  return parts.join(', ');
}

function infoLigneEtat(info) {
  const etat = info?.etat || 'rien';
  if (etat === 'envoye') {
    return {
      texte: 'Envoyé',
      couleur: '#1E6B32',
      icone: iconeLv('coche', { taille: 20, couleur: '#34C759', epaisseur: 2.6 }),
    };
  }
  if (etat === 'en_cours') {
    const det = detailsComptes(info.photos, info.donnees);
    const ico = iconeLv('fleche-haut', { taille: 20, couleur: '#0A84FF', epaisseur: 2.4 });
    ico.classList.add('lv-sync-arrow');
    return {
      texte: det ? `Envoi en cours · ${det}` : 'Envoi en cours',
      couleur: '#0A6CE0',
      icone: ico,
    };
  }
  if (etat === 'en_attente') {
    const det = detailsComptes(info.photos, info.donnees);
    return {
      texte: det ? `En attente · ${det}` : 'En attente',
      couleur: '#9A5200',
      icone: iconeLv('pause', { taille: 20, couleur: '#FF9500', epaisseur: 2.4 }),
    };
  }
  if (etat === 'refuse') {
    const ico = el('span', { text: '!' });
    ico.style.cssText = 'width:20px;height:20px;border-radius:10px;background:#FF3B30;color:#fff;font-size:13px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex:none';
    return {
      texte: 'Refusé par le serveur · rouvrez le point',
      couleur: '#C2312B',
      icone: ico,
    };
  }
  return {
    texte: 'Pas encore de livraison',
    couleur: '#8A8A8E',
    icone: null,
  };
}

function pastilleGenerale(etat) {
  const totalEnAttente = etat.photos + etat.operations;
  let fond = '#34C759';
  let icone = iconeLv('coche', { taille: 18, couleur: '#fff', epaisseur: 2.8 });
  let titre = 'Tout est envoyé';
  let sous = 'Photos et informations reçues par le bureau';

  if (!etat.enLigne) {
    fond = '#FF9500';
    icone = iconeLv('pause', { taille: 18, couleur: '#fff', epaisseur: 2.6 });
    titre = 'Hors ligne';
    sous = `${totalEnAttente} élément${totalEnAttente > 1 ? 's' : ''} ${totalEnAttente > 1 ? 'partiront' : 'partira'} dès le retour du réseau`;
  } else if (totalEnAttente > 0) {
    fond = '#0A84FF';
    icone = iconeLv('fleche-haut', { taille: 18, couleur: '#fff', epaisseur: 2.6 });
    icone.classList.add('lv-sync-arrow');
    titre = 'Envoi en cours…';
    sous = `${etat.photos} photo${etat.photos > 1 ? 's' : ''} · ${etat.operations} information${etat.operations > 1 ? 's' : ''} restante${etat.photos + etat.operations > 1 ? 's' : ''}`;
  }

  const rond = el('span', {}, [icone]);
  rond.style.cssText = `width:32px;height:32px;border-radius:16px;background:${fond};display:inline-flex;align-items:center;justify-content:center;flex:none`;
  const ttl = el('div', { text: titre });
  ttl.style.cssText = 'font-size:15px;font-weight:600;color:#1C1C1E';
  const sub = el('div', { className: 'lv-sub', text: sous });

  const row = el('div', { className: 'lv-row' }, [
    rond,
    el('div', { className: 'lv-grow' }, [ttl, sub]),
  ]);
  row.style.minHeight = '56px';
  const carte = el('div', { className: 'lv-card' }, [row]);

  if (etat.refus > 0) {
    const ligRefus = el('div', {
      className: 'lv-row',
      text: `${etat.refus} élément${etat.refus > 1 ? 's' : ''} refusé${etat.refus > 1 ? 's' : ''} par le serveur : rouvrez le point concerné`,
    });
    ligRefus.style.cssText = 'font-size:13px;font-weight:600;color:#C2312B;min-height:0;padding:10px 12px';
    carte.append(ligRefus);
  }
  if (etat.evenements > 0) {
    const ligEvt = el('div', {
      className: 'lv-row',
      text: `Suivi de tournée : ${etat.evenements} mise${etat.evenements > 1 ? 's' : ''} à jour en attente`,
    });
    ligEvt.classList.add('lv-sub');
    ligEvt.style.cssText = 'font-size:13px;min-height:0;padding:10px 12px';
    carte.append(ligEvt);
  }
  const errEnvoi = derniereErreurEnvoi();
  if (errEnvoi && (totalEnAttente > 0 || etat.refus > 0)) {
    const ligErr = el('div', {
      className: 'lv-row',
      text: `Dernière erreur : ${errEnvoi}`,
    });
    ligErr.style.cssText = 'font-size:12px;color:#C2312B;min-height:0;padding:10px 12px';
    carte.append(ligErr);
  }
  return carte;
}

export function ouvrirFeuilleEnvois(tour) {
  const corps = el('div', { className: 'lv-body' });
  const btnReessayer = el('button', {
    type: 'button',
    className: 'lv-pill k',
    text: 'Réessayer maintenant',
    on: {
      click: async () => {
        await traiterFileLivraison();
        synchroniser();
      },
    },
  });
  const pied = el('div', { className: 'lv-foot' }, [btnReessayer]);
  const racine = el('div', { className: 'lv-sheet-inner' }, [
    enteteFeuille('Envois', { fermer: true }),
    corps,
    pied,
  ]);
  racine.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';

  let actif = true;
  let enRendu = false;

  const dessiner = async () => {
    if (!actif || enRendu) return;
    enRendu = true;
    try {
      const etat = await lireEtatEnvois(tour);
      if (!actif) return;
      clear(corps);

      corps.append(pastilleGenerale(etat));

      if (etat.chargement.etat !== 'rien') {
        corps.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'CHARGEMENT' })]));
        const infCh = infoLigneEtat(etat.chargement);
        const ttlCh = el('div', { className: 'lv-ttl', text: 'Chargement au dépôt' });
        ttlCh.style.fontWeight = '500';
        const subCh = el('div', { text: infCh.texte });
        subCh.style.cssText = `font-size:12px;color:${infCh.couleur}`;
        const rowCh = el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [ttlCh, subCh]),
          infCh.icone,
        ]);
        corps.append(el('div', { className: 'lv-card' }, [rowCh]));
      }

      const stops = tour?.stops || [];
      corps.append(el('div', { className: 'lv-cap' }, [
        el('span', { text: 'POINTS' }),
        el('span', { text: String(stops.length) }),
      ]));
      const cartePts = el('div', { className: 'lv-card' });
      for (const stop of stops) {
        const inf = infoLigneEtat(etat.parArret.get(stop.id));
        const ttl = el('div', { className: 'lv-ttl', text: nomArret(stop).nom });
        ttl.style.fontWeight = '500';
        const sub = el('div', { text: inf.texte });
        sub.style.cssText = `font-size:12px;color:${inf.couleur}`;
        const row = el('div', { className: 'lv-row' }, [
          badgeNumero(stop),
          el('div', { className: 'lv-grow' }, [ttl, sub]),
          inf.icone,
        ]);
        cartePts.append(row);
      }
      corps.append(cartePts);

      btnReessayer.disabled = !etat.enLigne;
      btnReessayer.className = `lv-pill ${etat.enLigne ? 'k' : 'off'}`;
    } finally {
      enRendu = false;
    }
  };

  const surSync = () => { void dessiner(); };
  window.addEventListener('pl-livraison-sync', surSync);
  const minuteur = window.setInterval(() => { void dessiner(); }, 3000);

  void dessiner();
  return ouvrirFeuille(racine, {
    label: 'Envois',
    fermable: true,
    surFermer: () => {
      actif = false;
      window.removeEventListener('pl-livraison-sync', surSync);
      window.clearInterval(minuteur);
    },
  });
}
