// V1.4 — Lecteur de codes-barres dans un popup de verre, pensé pour tous les téléphones.
//  • Lecteur natif (BarcodeDetector, Android/Chrome) s'il existe, sinon zxing-wasm hébergé (tous).
//  • Objectif arrière principal choisi sur les téléphones à plusieurs caméras (pas l'ultra grand-angle).
//  • Lecture de la zone du cadre seulement, en pleine résolution ; codes tournés ou inversés acceptés.
//  • Mise au point continue si possible ; flux caméra réutilisé 30 s (2e scan net sur iPhone).
//  • Lampe si le téléphone la gère ; « Photo du code » quand la caméra en direct est impossible.
// Produit connu → résultat vert puis fermeture ; inconnu → rouge avec « Ajouter » ou « Rescanner ».
import { el } from '../ui/dom.js';
import { accord, motUnite } from '../activite-config.js';
import { trapFocus } from '../ui/focus-trap.js';
import { formaterCode, normaliserCode } from './ui.js';
import { ouvrirNouveauProduit, trouverParCode } from './produits.js';
import { amorcerRetourScan, retourScanErreur, retourScanSucces } from './retour-scan.js';

export { formaterCode, normaliserCode };

const FORMATS_ZXING = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128', 'Code39', 'ITF'];
const FORMATS_NATIFS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
// V1.7.0.1 : les colis portent souvent un QR Code ou un DataMatrix.
const FORMATS_ZXING_LARGES = [...FORMATS_ZXING, 'QRCode', 'DataMatrix'];
const FORMATS_NATIFS_LARGES = [...FORMATS_NATIFS, 'qr_code', 'data_matrix'];
const DELAI_MEME_CODE_MS = 2000;
const DELAI_FERMETURE_MS = 900;
const INTERVALLE_LECTURE_MS = 200;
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
async function obtenirLecteur({ large = false } = {}) {
  let natif = await obtenirDetecteurNatif();
  if (large && natif) {
    try {
      const supportes = await window.BarcodeDetector.getSupportedFormats();
      natif = new window.BarcodeDetector({ formats: FORMATS_NATIFS_LARGES.filter((f) => supportes.includes(f)) });
    } catch {
      natif = null;
    }
  }
  let zxing = null;
  const lireZxing = async (imageData) => {
    if (!zxing) zxing = await chargerZxing();
    const res = await zxing.readBarcodes(imageData, {
      formats: large ? FORMATS_ZXING_LARGES : FORMATS_ZXING,
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      tryDownscale: true,
      maxNumberOfSymbols: 1,
    });
    return Array.isArray(res) && res[0]?.text ? String(res[0].text) : null;
  };
  if (!natif) {
    zxing = await chargerZxing(); // échoue ici si le lecteur est introuvable
    return { lire: (canvas, ctx) => lireZxing(ctx.getImageData(0, 0, canvas.width, canvas.height)) };
  }
  // Natif d'abord ; ZXing en secours une image sur trois (codes abîmés que le natif rate).
  let n = 0;
  return {
    lire: async (canvas, ctx) => {
      const trouves = await natif.detect(canvas).catch(() => []);
      if (trouves[0]?.rawValue) return String(trouves[0].rawValue);
      n += 1;
      if (n % 3 === 0) {
        try { return await lireZxing(ctx.getImageData(0, 0, canvas.width, canvas.height)); } catch { return null; }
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

// Garde : le moteur du protocole s'importe aussi sans DOM.
typeof document !== 'undefined' && document.addEventListener('visibilitychange', () => {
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

/**
 * Zone du cadre uniquement, en pleine résolution (meilleure lecture des petits codes).
 * La vidéo est affichée en « cover » : on retrouve la partie réellement visible
 * (image paysage ou portrait selon le téléphone), puis le cadre dans cette partie.
 */
function dessinerZone(video, camera, canvas, ctx) {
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
          dessinerZone(video, camera, canvas, ctx);
          const code = await lecteur.lire(canvas, ctx);
          if (code && !enPause && !resolu) traiter(code);
        } catch {
          // Image floue : lecture ignorée.
        } finally {
          enCours = false;
        }
      }, INTERVALLE_LECTURE_MS);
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

// Sans action : la lecture reprend aussitôt.
const erreurColis = () => ({ ton: 'erreur', titre: `Erreur, rescannez ${accord('ce', 'cette')} ${motUnite(1)}` });

/**
 * V1.7.0.1 — Scan en continu : même popup, la caméra reste ouverte entre deux codes.
 * `surCode(code)` renvoie { ton: 'ok'|'alerte'|'erreur', titre, detail?, pastille?: 'deja'|'inconnu', actions? } ;
 * chaque action { libelle, principal?, onClick } peut renvoyer un nouveau résultat.
 * @param {{titre: string, compteur?: () => string, surCode: Function, codesLargis?: boolean}} options
 * @returns {Promise<void>} résolue à la fermeture
 */
export function ouvrirScannerSerie({ titre, compteur, surCode, codesLargis = true }) {
  return new Promise((resolve) => {
    let ferme = false;
    let stream = null;
    let timer = null;
    let enPause = false;
    let lecteur = null;
    let dernierCode = '';
    let derniereLecture = 0;
    let releaseFocus = null;

    const voile = el('div', { className: 'lv-scan-voile' });
    const titreEl = el('h2', { className: 'lv-scan__titre', attrs: { id: 'lv-scan-titre' }, text: titre });
    const compteurEl = el('span', { className: 'lv-tag t-k' });
    const btnFermer = el('button', {
      type: 'button', className: 'lv-xbtn', attrs: { 'aria-label': 'Fermer le scanner' },
      on: { click: () => fermer() },
    }, [svg(SVG_FERMER)]);
    const video = el('video', { className: 'lv-scan__video', attrs: { playsinline: '', 'webkit-playsinline': '', muted: '', autoplay: '' } });
    video.muted = true;
    video.playsInline = true;
    const viseur = el('div', { className: 'lv-scan__viseur', attrs: { 'aria-hidden': 'true' } }, [el('i', { className: 'lv-scan__ligne' })]);
    const camera = el('div', { className: 'lv-scan__camera' }, [video, viseur]);
    const statut = el('div', { className: 'lv-scan__statut', attrs: { role: 'status', 'aria-live': 'polite' } });
    const liens = el('div', { className: 'lv-scan__liens' }, [
      el('button', { type: 'button', className: 'lv-scan__lien', on: { click: () => saisir() } },
        [svg(SVG_CLAVIER), document.createTextNode('Saisir le code')]),
      el('button', { type: 'button', className: 'lv-scan__lien', on: { click: () => void photographier() } },
        [svg(SVG_PHOTO), document.createTextNode('Photo du code')]),
    ]);
    const termine = el('button', { type: 'button', className: 'lv-pill k', text: 'Terminé', on: { click: () => fermer() } });
    termine.style.flex = 'none';
    const carte = el('section', {
      className: 'lv-scan lv-glass co-scan',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lv-scan-titre' },
    }, [el('div', { className: 'lv-scan__tete' }, [titreEl, compteurEl, btnFermer]), camera, statut, termine, liens]);

    const majCompteur = () => {
      compteurEl.textContent = compteur ? String(compteur()) : '';
      compteurEl.hidden = !compteur;
    };

    function arreter() {
      if (timer) { clearInterval(timer); timer = null; }
      if (stream) {
        video.pause();
        video.srcObject = null;
        stream = null;
        libererFlux();
      }
    }

    function fermer() {
      if (ferme) return;
      ferme = true;
      arreter();
      releaseFocus?.();
      document.removeEventListener('keydown', surEchap, true);
      voile.remove();
      carte.remove();
      resolve();
    }

    function surEchap(e) {
      if (e.key === 'Escape') { e.preventDefault(); fermer(); }
    }

    function consigne(texte = 'Visez le code dans le cadre, à environ 20 cm') {
      camera.classList.remove('is-ok', 'is-warn', 'is-ko');
      termine.hidden = false;
      statut.className = 'lv-scan__statut';
      statut.replaceChildren(el('p', { className: 'lv-scan__consigne', text: texte }));
    }

    function afficher(code, resultat) {
      if (ferme || !resultat) { consigne(); enPause = false; return; }
      const ton = resultat.ton === 'ok' ? 'is-ok' : resultat.ton === 'alerte' ? 'is-warn' : 'is-ko';
      camera.classList.toggle('is-ok', ton === 'is-ok');
      camera.classList.toggle('is-warn', ton === 'is-warn');
      camera.classList.toggle('is-ko', ton === 'is-ko');
      statut.className = `lv-scan__statut ${ton}`;
      const actions = resultat.actions ?? [];
      statut.replaceChildren(...[
        el('div', { className: 'lv-scan__res' }, [
          el('span', { className: 'lv-scan__pastille', attrs: { 'aria-hidden': 'true' } }, [
            resultat.pastille || ton === 'is-warn'
              ? document.createTextNode(resultat.pastille === 'inconnu' ? '?' : '!')
              : svg(ton === 'is-ok' ? SVG_OK : SVG_KO),
          ]),
          el('span', { className: 'lv-scan__txt' }, [
            el('span', { className: 'lv-scan__etat', text: resultat.titre }),
            resultat.detail ? el('strong', { text: resultat.detail }) : null,
            el('span', { className: 'lv-mono', text: resultat.code ?? formaterCode(code) }),
          ]),
        ]),
        actions.length ? el('div', { className: 'lv-scan__actions' }, actions.map((action) => el('button', {
          type: 'button',
          className: `lv-pill ${action.principal ? 'k' : 'w'}`,
          text: action.libelle,
          on: {
            click: async () => {
              let suite;
              try {
                suite = await action.onClick?.();
              } catch {
                suite = erreurColis();
              }
              majCompteur();
              // Laisse le temps d'écarter le colis avant de relire le même code.
              derniereLecture = Date.now();
              if (suite) afficher(code, suite);
              else { consigne(); enPause = false; reprendre(); }
            },
          },
        }))) : null,
        // Bouton facultatif qui ne met pas la série en pause (ex. « Scellé rompu ou absent »).
        resultat.secondaire ? el('button', {
          type: 'button', className: 'lv-pill w ph-scan-sec', text: resultat.secondaire.libelle,
          on: { click: async () => {
            enPause = true;
            const suite = await resultat.secondaire.onClick?.();
            if (suite?.fermer) { fermer(); return; }
            enPause = false;
            derniereLecture = Date.now();
            majCompteur();
          } },
        }) : null,
      ].filter(Boolean));
      enPause = actions.length > 0;
      // Un résultat avec ses propres boutons les remplace : la croix ferme toujours.
      termine.hidden = actions.length > 0;
    }

    async function traiter(brut) {
      const code = normaliserCode(brut).slice(0, 64);
      if (!code) return;
      if (code === dernierCode && Date.now() - derniereLecture < DELAI_MEME_CODE_MS) return;
      dernierCode = code;
      derniereLecture = Date.now();
      enPause = true;
      let resultat;
      try {
        resultat = await surCode(code);
      } catch {
        resultat = erreurColis();
      }
      if (resultat?.ton === 'ok') retourScanSucces();
      else retourScanErreur();
      // Le résultat ouvre une autre feuille : la série se ferme d'abord.
      if (resultat?.fermer) { fermer(); return; }
      majCompteur();
      afficher(code, resultat);
    }

    function reprendre() {
      camera.hidden = false;
      liens.hidden = false;
      if (!stream) demarrer();
    }

    async function photographier() {
      arreter();
      enPause = true;
      consigne('Prenez le code en photo, bien net et de près.');
      try {
        if (!lecteur) lecteur = await obtenirLecteur({ large: codesLargis });
      } catch {
        saisir('Lecteur indisponible : saisissez le code.');
        return;
      }
      const code = await lirePhoto(lecteur);
      if (ferme) return;
      if (!code) { saisir('Code illisible sur la photo : reprenez-la ou saisissez le code.'); return; }
      dernierCode = '';
      reprendre();
      await traiter(code);
    }

    function saisir(message = null) {
      arreter();
      enPause = true;
      camera.hidden = true;
      termine.hidden = false;
      const input = el('input', {
        attrs: { type: 'text', 'aria-label': `Code ${accord('du', 'de la')} ${motUnite(1)}`, maxlength: '64', autocomplete: 'off', placeholder: `Code ${accord('du', 'de la')} ${motUnite(1)}` },
      });
      const valider = () => {
        if (!normaliserCode(input.value)) { input.focus(); return; }
        dernierCode = '';
        const valeur = input.value;
        reprendre();
        void traiter(valeur);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } });
      statut.className = 'lv-scan__statut';
      statut.replaceChildren(...[
        message ? el('p', { className: 'lv-scan__consigne', text: message }) : null,
        el('div', { className: 'lv-field', style: { flex: 'none' } }, [input]),
        el('div', { className: 'lv-scan__actions' }, [
          el('button', { type: 'button', className: 'lv-pill w', text: 'Caméra', on: { click: () => { consigne(); enPause = false; reprendre(); } } }),
          el('button', { type: 'button', className: 'lv-pill k', text: 'Valider', on: { click: valider } }),
        ]),
      ].filter(Boolean));
      input.focus();
    }

    function lire() {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let enCours = false;
      timer = setInterval(async () => {
        if (ferme || enPause || enCours || !video.videoWidth || !video.videoHeight) return;
        enCours = true;
        try {
          dessinerZone(video, camera, canvas, ctx);
          const code = await lecteur.lire(canvas, ctx);
          if (code && !enPause && !ferme) await traiter(code);
        } catch {
          // Image floue : lecture ignorée.
        } finally {
          enCours = false;
        }
      }, INTERVALLE_LECTURE_MS);
    }

    function demarrer() {
      if (!navigator.mediaDevices?.getUserMedia) {
        saisir('Caméra en direct indisponible : utilisez « Photo du code » ou saisissez le code.');
        return;
      }
      Promise.all([
        obtenirFlux(),
        lecteur ? Promise.resolve(lecteur) : obtenirLecteur({ large: codesLargis }).catch(() => null),
      ]).then(async ([flux, lect]) => {
        if (ferme) { libererFlux(); return; }
        if (!lect) { couperFlux(); saisir('Lecteur indisponible : saisissez le code.'); return; }
        if (stream) return;
        lecteur = lect;
        stream = flux;
        video.srcObject = flux;
        try { await video.play(); } catch { /* l'image arrive au premier geste */ }
        lire();
      }).catch(() => {
        if (!ferme) saisir('Caméra indisponible : utilisez « Photo du code » ou saisissez le code.');
      });
    }

    amorcerRetourScan();
    majCompteur();
    consigne();
    document.body.append(voile, carte);
    releaseFocus = trapFocus(carte);
    document.addEventListener('keydown', surEchap, true);
    demarrer();
  });
}
