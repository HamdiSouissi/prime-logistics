// V1.4 — Lecteur de codes-barres dans un popup de verre, pensé pour tous les téléphones.
//  • Lecteur natif (BarcodeDetector, Android/Chrome) s'il existe, sinon zxing-wasm hébergé (tous).
//  • Objectif arrière principal choisi sur les téléphones à plusieurs caméras (pas l'ultra grand-angle).
//  • Lecture de la zone du cadre seulement, en pleine résolution ; codes tournés ou inversés acceptés.
//  • Mise au point continue si possible ; flux caméra réutilisé 30 s (2e scan net sur iPhone).
//  • Lampe si le téléphone la gère ; « Photo du code » quand la caméra en direct est impossible.
// Produit connu → résultat vert puis fermeture ; inconnu → rouge avec « Ajouter » ou « Rescanner ».
import { el } from '../ui/dom.js';
import { trapFocus } from '../ui/focus-trap.js';
import { formaterCode, normaliserCode } from './ui.js';
import { ouvrirNouveauProduit, trouverParCode } from './produits.js';
import { amorcerRetourScan, retourScanErreur, retourScanSucces } from './retour-scan.js';

export { formaterCode, normaliserCode };

const FORMATS_ZXING = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128', 'Code39', 'ITF'];
const FORMATS_NATIFS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
const DELAI_FERMETURE_MS = 900;
const INTERVALLE_LECTURE_MS = 200;
const INTERVALLE_LECTURE_NATIF_MS = 110; // le lecteur natif est rapide : on lit plus souvent
const GARDER_CAMERA_MS = 30000;
// Zone lue = le cadre de visée tel qu'il est AFFICHÉ (.lv-scan__viseur : 11 % / 28 %), avec une marge.
const ZONE = { x: 0.05, y: 0.18, l: 0.9, h: 0.64 };
const LARGEUR_MAX_LECTURE = 1280;

let chargementZxing = null;
let detecteurNatif; // undefined = pas encore testé, null = indisponible
let fluxPartage = null;
let minuteurArret = 0;
let cameraChoisie = null; // deviceId de l'objectif principal arrière, mémorisé pour la session

// Glyphes (constantes du code : innerHTML autorisé).
const SVG_FERMER = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1C1C1E" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SVG_OK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4L19 7"/></svg>';
const SVG_KO = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SVG_CLAVIER = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/></svg>';
const SVG_PHOTO = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const SVG_LAMPE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10l-2 6v12H9V9z"/><path d="M12 13v2"/></svg>';

function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstElementChild;
}

/* ------------------------------------------------------------------ Lecteurs */

/**
 * Précision : un EAN-13 (13 chiffres) ou UPC-A (12 chiffres) dont la clé de contrôle est fausse
 * est une lecture ratée (un chiffre mal lu) : on l'ignore et on relit l'image suivante, plutôt
 * que d'enregistrer un mauvais produit. Les autres formats (EAN-8, UPC-E, Code 128…) passent.
 */
export function cleControleValide(code) {
  const texte = String(code ?? '').trim();
  if (!/^\d+$/.test(texte) || (texte.length !== 13 && texte.length !== 12)) return true;
  const chiffres = texte.split('').map(Number);
  const cle = chiffres.pop();
  // Poids 3,1,3,1… en partant du chiffre le plus proche de la clé.
  const somme = chiffres.reverse().reduce((total, chiffre, index) => total + chiffre * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle;
}

function chargerZxing() {
  if (window.ZXingWASM) return Promise.resolve(window.ZXingWASM);
  if (chargementZxing) return chargementZxing;
  chargementZxing = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/assets/vendor/zxing/zxing-reader.js';
    script.async = true;
    script.onload = () => {
      const mod = window.ZXingWASM;
      if (!mod) {
        reject(new Error('Lecteur indisponible'));
        return;
      }
      mod.prepareZXingModule({
        overrides: {
          locateFile: (path, prefix) => (path.endsWith('.wasm')
            ? '/assets/vendor/zxing/zxing_reader.wasm'
            : prefix + path),
        },
      });
      resolve(mod);
    };
    script.onerror = () => {
      chargementZxing = null;
      reject(new Error('Chargement du lecteur impossible'));
    };
    document.head.append(script);
  });
  return chargementZxing;
}

/** Lecteur natif du téléphone (Android/Chrome), ou null. */
async function obtenirDetecteurNatif() {
  if (detecteurNatif !== undefined) return detecteurNatif;
  detecteurNatif = null;
  try {
    if (typeof window.BarcodeDetector === 'function') {
      const supportes = await window.BarcodeDetector.getSupportedFormats();
      const formats = FORMATS_NATIFS.filter((f) => supportes.includes(f));
      if (formats.includes('ean_13')) detecteurNatif = new window.BarcodeDetector({ formats });
    }
  } catch {
    detecteurNatif = null;
  }
  return detecteurNatif;
}

/** Lecteur à utiliser : { lire(source: ImageData|canvas) → Promise<string|null> }. */
async function obtenirLecteur() {
  const natif = await obtenirDetecteurNatif();
  let zxing = null;
  let passesZxing = 0;
  const lireZxing = async (imageData, approfondi = true) => {
    if (!zxing) zxing = await chargerZxing();
    // Passe rapide à chaque image ; passe approfondie (rotation, inversion, sous-échantillonnage)
    // une image sur trois seulement, ou toujours pour une photo isolée.
    const res = await zxing.readBarcodes(imageData, {
      formats: FORMATS_ZXING,
      tryHarder: approfondi,
      tryRotate: approfondi,
      tryInvert: approfondi,
      tryDownscale: approfondi,
      maxNumberOfSymbols: 1,
    });
    const code = Array.isArray(res) && res[0]?.text ? String(res[0].text) : null;
    return code && cleControleValide(code) ? code : null;
  };
  if (!natif) {
    zxing = await chargerZxing(); // échoue ici si le lecteur est introuvable
    return {
      natif: false,
      lire: (canvas, ctx, rapide = false) => {
        passesZxing += 1;
        const approfondi = !rapide || passesZxing % 3 === 0;
        return lireZxing(ctx.getImageData(0, 0, canvas.width, canvas.height), approfondi);
      },
    };
  }
  // Natif d'abord ; ZXing en secours une image sur trois (codes abîmés que le natif rate).
  let n = 0;
  return {
    natif: true,
    lire: async (canvas, ctx) => {
      const trouves = await natif.detect(canvas).catch(() => []);
      if (trouves[0]?.rawValue && cleControleValide(trouves[0].rawValue)) return String(trouves[0].rawValue);
      n += 1;
      if (n % 3 === 0) {
        try { return await lireZxing(ctx.getImageData(0, 0, canvas.width, canvas.height), true); } catch { return null; }
      }
      return null;
    },
  };
}

/* ------------------------------------------------------------------ Caméra */

function fluxActif(flux) {
  return Boolean(flux) && flux.getVideoTracks().some((t) => t.readyState === 'live');
}

function couperFlux() {
  if (minuteurArret) { clearTimeout(minuteurArret); minuteurArret = 0; }
  if (fluxPartage) {
    for (const t of fluxPartage.getTracks()) t.stop();
    fluxPartage = null;
  }
}

/** Garde la caméra ouverte un moment pour le scan suivant, puis la coupe. */
function libererFlux() {
  if (!fluxPartage) return;
  if (minuteurArret) clearTimeout(minuteurArret);
  minuteurArret = window.setTimeout(couperFlux, GARDER_CAMERA_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') couperFlux();
});

/**
 * Objectif arrière principal parmi les caméras (libellés FR/EN, iOS et Android).
 * Écarte ultra grand-angle, téléobjectif, macro, profondeur et caméras « doubles/triples ».
 */
async function choisirCameraPrincipale() {
  if (cameraChoisie) return cameraChoisie;
  try {
    const appareils = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.label);
    const arriere = appareils.filter((d) => /back|rear|arri[eè]re|environment|facing back/i.test(d.label));
    const exclus = /ultra|wide|grand[- ]angle|t[ée]l[ée]|zoom|macro|depth|profondeur|dual|double|triple/i;
    const principale = arriere.find((d) => !exclus.test(d.label)) ?? null;
    if (principale && arriere.length > 1) cameraChoisie = principale.deviceId;
  } catch {
    // Pas de liste : on garde « caméra arrière » générique.
  }
  return cameraChoisie;
}

async function ouvrirFlux(contrainteCamera) {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      ...contrainteCamera,
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
  });
}

/** Flux de la caméra arrière principale, réutilisé s'il est encore ouvert. */
async function obtenirFlux() {
  if (minuteurArret) { clearTimeout(minuteurArret); minuteurArret = 0; }
  if (fluxActif(fluxPartage)) return fluxPartage;

  fluxPartage = await ouvrirFlux({ facingMode: { ideal: 'environment' } });
  // Les libellés des caméras ne sont lisibles qu'après autorisation : on choisit maintenant
  // l'objectif principal et on rouvre dessus si le téléphone en a donné un autre.
  const principale = await choisirCameraPrincipale();
  const actuelle = fluxPartage.getVideoTracks()[0]?.getSettings?.().deviceId;
  if (principale && actuelle && principale !== actuelle) {
    try {
      const autre = await ouvrirFlux({ deviceId: { exact: principale } });
      for (const t of fluxPartage.getTracks()) t.stop();
      fluxPartage = autre;
    } catch {
      // On garde le premier flux.
    }
  }

  const piste = fluxPartage.getVideoTracks()[0];
  const cap = typeof piste?.getCapabilities === 'function' ? piste.getCapabilities() : {};
  const avance = {};
  if (Array.isArray(cap.focusMode) && cap.focusMode.includes('continuous')) avance.focusMode = 'continuous';
  if (Array.isArray(cap.exposureMode) && cap.exposureMode.includes('continuous')) avance.exposureMode = 'continuous';
  // Léger zoom (Android) : le code remplit mieux le cadre sans approcher au point d'être flou.
  if (cap.zoom && typeof cap.zoom.max === 'number' && cap.zoom.max >= 1.5) avance.zoom = Math.min(1.5, cap.zoom.max);
  if (Object.keys(avance).length) piste.applyConstraints({ advanced: [avance] }).catch(() => {});
  return fluxPartage;
}

function lampeDisponible(flux) {
  const piste = flux?.getVideoTracks()[0];
  const cap = typeof piste?.getCapabilities === 'function' ? piste.getCapabilities() : {};
  return cap.torch === true;
}

/* ------------------------------------------------------------------ Lecture d'une photo */

function lirePhoto(lecteur) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.addEventListener('change', async () => {
      const fichier = input.files?.[0];
      if (!fichier) { resolve(null); return; }
      try {
        const image = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
        const echelle = Math.min(1, 1600 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * echelle);
        canvas.height = Math.round(image.height * echelle);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(await lecteur.lire(canvas, ctx));
      } catch {
        resolve(null);
      }
    }, { once: true });
    input.click();
  });
}

/* ------------------------------------------------------------------ Popup */

/**
 * Ouvre le popup de scan et résout avec le code lu (ou saisi), ou null.
 * @param {{ verifierCatalogue?: boolean }} [options] verifierCatalogue = false : on ne cherche
 *   pas le produit (ex. champ « Code-barres » d'une fiche produit) ; le code lu s'affiche en vert.
 * @returns {Promise<string|null>}
 */
export function ouvrirScanner({ verifierCatalogue = true } = {}) {
  return new Promise((resolve) => {
    let resolu = false;
    let stream = null;
    let timer = null;
    let enPause = false;
    let releaseFocus = null;
    let lecteur = null;
    let lampeAllumee = false;

    const voile = el('div', { className: 'lv-scan-voile' });
    const titre = el('h2', { className: 'lv-scan__titre', attrs: { id: 'lv-scan-titre' }, text: 'Scanner un code-barres' });
    const btnLampe = el('button', {
      type: 'button', className: 'lv-xbtn lv-scan__lampe', attrs: { 'aria-label': 'Allumer la lampe', 'aria-pressed': 'false' },
      on: { click: () => basculerLampe() },
    }, [svg(SVG_LAMPE)]);
    btnLampe.hidden = true;
    const btnFermer = el('button', {
      type: 'button', className: 'lv-xbtn', attrs: { 'aria-label': 'Fermer le scanner' },
      on: { click: () => terminer(null) },
    }, [svg(SVG_FERMER)]);

    const video = el('video', { className: 'lv-scan__video', attrs: { playsinline: '', 'webkit-playsinline': '', muted: '', autoplay: '' } });
    video.muted = true;
    video.playsInline = true;
    const viseur = el('div', { className: 'lv-scan__viseur', attrs: { 'aria-hidden': 'true' } }, [el('i', { className: 'lv-scan__ligne' })]);
    const camera = el('div', { className: 'lv-scan__camera' }, [video, viseur]);

    const statut = el('div', { className: 'lv-scan__statut', attrs: { role: 'status', 'aria-live': 'polite' } });
    const lienSaisie = el('button', {
      type: 'button', className: 'lv-scan__lien',
      on: { click: () => afficherSaisieManuelle() },
    }, [svg(SVG_CLAVIER), document.createTextNode('Saisir le code')]);
    const lienPhoto = el('button', {
      type: 'button', className: 'lv-scan__lien',
      on: { click: () => scannerPhoto() },
    }, [svg(SVG_PHOTO), document.createTextNode('Photo du code')]);
    const liens = el('div', { className: 'lv-scan__liens' }, [lienSaisie, lienPhoto]);

    const carte = el('section', {
      className: 'lv-scan lv-glass',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lv-scan-titre' },
    }, [
      el('div', { className: 'lv-scan__tete' }, [titre, btnLampe, btnFermer]),
      camera,
      statut,
      liens,
    ]);

    const arreterCamera = () => {
      if (timer) { clearInterval(timer); timer = null; }
      if (lampeAllumee) basculerLampe(false);
      if (stream) {
        video.pause();
        video.srcObject = null;
        stream = null;
        libererFlux();
      }
    };

    function terminer(valeur) {
      if (resolu) return;
      resolu = true;
      arreterCamera();
      releaseFocus?.();
      document.removeEventListener('keydown', surEchap, true);
      voile.remove();
      carte.remove();
      resolve(valeur ? normaliserCode(valeur) : null);
    }

    function surEchap(e) {
      if (e.key === 'Escape') { e.preventDefault(); terminer(null); }
    }

    function basculerLampe(forcer) {
      const piste = stream?.getVideoTracks()[0];
      if (!piste) return;
      const voulu = typeof forcer === 'boolean' ? forcer : !lampeAllumee;
      piste.applyConstraints({ advanced: [{ torch: voulu }] }).then(() => {
        lampeAllumee = voulu;
        btnLampe.classList.toggle('is-on', voulu);
        btnLampe.setAttribute('aria-pressed', String(voulu));
        btnLampe.setAttribute('aria-label', voulu ? 'Éteindre la lampe' : 'Allumer la lampe');
      }).catch(() => {});
    }

    const statutAttente = (texte = 'Visez le code-barres dans le cadre, à environ 20 cm') => {
      camera.classList.remove('is-ok', 'is-ko');
      statut.className = 'lv-scan__statut';
      statut.replaceChildren(el('p', { className: 'lv-scan__consigne', text: texte }));
    };

    const statutTrouve = (produit, code) => {
      camera.classList.add('is-ok');
      statut.className = 'lv-scan__statut is-ok';
      statut.replaceChildren(el('div', { className: 'lv-scan__res' }, [
        el('span', { className: 'lv-scan__pastille' }, [svg(SVG_OK)]),
        el('span', { className: 'lv-scan__txt' }, [
          el('span', { className: 'lv-scan__etat', text: produit ? 'Produit trouvé' : 'Code lu' }),
          el('strong', { text: produit ? String(produit.libelle ?? '') : formaterCode(code) }),
          produit ? el('span', { className: 'lv-mono', text: formaterCode(code) }) : null,
        ]),
      ]));
    };

    const statutInconnu = (code) => {
      camera.classList.add('is-ko');
      statut.className = 'lv-scan__statut is-ko';
      statut.replaceChildren(
        el('div', { className: 'lv-scan__res' }, [
          el('span', { className: 'lv-scan__pastille' }, [svg(SVG_KO)]),
          el('span', { className: 'lv-scan__txt' }, [
            el('span', { className: 'lv-scan__etat', text: 'Produit inconnu' }),
            el('strong', { text: 'Pas encore dans le catalogue' }),
            el('span', { className: 'lv-mono', text: formaterCode(code) }),
          ]),
        ]),
        el('div', { className: 'lv-scan__actions' }, [
          el('button', { type: 'button', className: 'lv-pill w', text: 'Rescanner', on: { click: () => reprendre() } }),
          el('button', {
            type: 'button', className: 'lv-pill k', text: 'Ajouter',
            on: {
              click: async () => {
                arreterCamera();
                voile.hidden = true;
                carte.hidden = true;
                const cree = await ouvrirNouveauProduit(code);
                if (cree) terminer(code);
                else { voile.hidden = false; carte.hidden = false; reprendre(); }
              },
            },
          }),
        ]),
      );
    };

    /** Traite un code lu ou saisi. */
    const traiter = (brut) => {
      const code = normaliserCode(brut);
      if (!code) return;
      enPause = true;
      const produit = verifierCatalogue ? trouverParCode(code) : null;
      if (!verifierCatalogue || produit) {
        retourScanSucces();
        statutTrouve(produit, code);
        window.setTimeout(() => terminer(code), DELAI_FERMETURE_MS);
        return;
      }
      retourScanErreur();
      statutInconnu(code);
    };

    function reprendre() {
      enPause = false;
      camera.hidden = false;
      liens.hidden = false;
      statutAttente();
      if (!stream) demarrerCamera();
    }

    async function scannerPhoto() {
      arreterCamera();
      enPause = true;
      statutAttente('Prenez le code-barres en photo, bien net et de près.');
      try {
        if (!lecteur) lecteur = await obtenirLecteur();
      } catch {
        afficherSaisieManuelle('Lecteur indisponible : saisissez le code.');
        return;
      }
      const code = await lirePhoto(lecteur);
      if (resolu) return;
      if (code) {
        camera.hidden = false;
        traiter(code);
      } else {
        afficherSaisieManuelle('Code illisible sur la photo : reprenez-la ou saisissez le code.');
      }
    }

    function afficherSaisieManuelle(messageErreur = null) {
      if (messageErreur) retourScanErreur();
      arreterCamera();
      enPause = true;
      camera.hidden = true;
      lienSaisie.hidden = true;
      const input = el('input', {
        attrs: { type: 'text', inputmode: 'numeric', placeholder: '13 chiffres', 'aria-label': 'Code-barres', maxlength: '32', autocomplete: 'off' },
      });
      const valider = () => {
        const val = normaliserCode(input.value);
        if (val.length >= 4) { camera.hidden = false; lienSaisie.hidden = false; traiter(val); } else input.focus();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } });
      statut.className = 'lv-scan__statut';
      statut.replaceChildren(
        messageErreur ? el('p', { className: 'lv-scan__consigne', text: messageErreur }) : null,
        el('div', { className: 'lv-field', style: { flex: 'none' } }, [input]),
        el('div', { className: 'lv-scan__actions' }, [
          el('button', { type: 'button', className: 'lv-pill w', text: 'Caméra', on: { click: () => { lienSaisie.hidden = false; reprendre(); } } }),
          el('button', { type: 'button', className: 'lv-pill k', text: 'Valider', on: { click: valider } }),
        ]),
      );
      input.focus();
    }

    function lancerLecture() {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let enCours = false;
      timer = setInterval(async () => {
        if (resolu || enPause || enCours || !video.videoWidth || !video.videoHeight) return;
        enCours = true;
        try {
          // Zone du cadre uniquement, en pleine résolution (meilleure lecture des petits codes).
          // La vidéo est affichée en « cover » : on retrouve la partie réellement visible
          // (image paysage ou portrait selon le téléphone), puis le cadre dans cette partie.
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          const ew = camera.clientWidth || vw;
          const eh = camera.clientHeight || vh;
          const ratio = Math.max(ew / vw, eh / vh);
          const visW = ew / ratio;
          const visH = eh / ratio;
          const ox = (vw - visW) / 2;
          const oy = (vh - visH) / 2;
          const sx = Math.max(0, Math.round(ox + visW * ZONE.x));
          const sy = Math.max(0, Math.round(oy + visH * ZONE.y));
          const sw = Math.min(vw - sx, Math.round(visW * ZONE.l));
          const sh = Math.min(vh - sy, Math.round(visH * ZONE.h));
          const echelle = Math.min(1, LARGEUR_MAX_LECTURE / sw);
          canvas.width = Math.max(1, Math.round(sw * echelle));
          canvas.height = Math.max(1, Math.round(sh * echelle));
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const code = await lecteur.lire(canvas, ctx, true);
          if (code && !enPause && !resolu) traiter(code);
        } catch {
          // Image floue : lecture ignorée.
        } finally {
          enCours = false;
        }
      }, lecteur?.natif ? INTERVALLE_LECTURE_NATIF_MS : INTERVALLE_LECTURE_MS);
    }

    function demarrerCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        afficherSaisieManuelle('Caméra en direct indisponible : utilisez « Photo du code » ou saisissez le code.');
        return;
      }
      Promise.all([
        obtenirFlux(),
        lecteur ? Promise.resolve(lecteur) : obtenirLecteur().catch(() => null),
      ]).then(async ([mediaStream, lect]) => {
        if (resolu || enPause) {
          libererFlux();
          return;
        }
        if (!lect) {
          couperFlux();
          afficherSaisieManuelle('Lecteur indisponible : saisissez le code.');
          return;
        }
        lecteur = lect;
        stream = mediaStream;
        video.srcObject = mediaStream;
        try { await video.play(); } catch { /* lecture auto refusée : l'image arrive au premier geste */ }
        btnLampe.hidden = !lampeDisponible(mediaStream);
        lancerLecture();
      }).catch(() => {
        if (!resolu) afficherSaisieManuelle('Caméra indisponible : utilisez « Photo du code » ou saisissez le code.');
      });
    }

    amorcerRetourScan();
    statutAttente();
    document.body.append(voile, carte);
    releaseFocus = trapFocus(carte);
    document.addEventListener('keydown', surEchap, true);
    voile.addEventListener('click', () => terminer(null));
    demarrerCamera();
  });
}
