// Retour sensoriel des scans de codes-barres : bip + vibration.
//  • succès (produit trouvé / code lu) : un bip aigu, vibration courte ;
//  • erreur (produit inconnu, code illisible, lecteur indisponible) : deux bips graves, vibration longue.
// Les bips sont générés en WAV puis lus par des éléments <audio> (insensibles au commutateur
// silencieux d'iPhone) ; ils sont « amorcés » à l'ouverture du scanner (geste de l'utilisateur). iPhone n'a pas navigator.vibrate :
// un interrupteur natif (checkbox « switch », iOS 17.4+) déclenche alors le retour haptique.

const TAUX = 22050;
const NOTES_SUCCES = [[1000, 150]];
const NOTES_ERREUR = [[220, 170], [0, 70], [220, 170]];
let sonSucces = null;
let sonErreur = null;
let amorce = false;

/** Fabrique un fichier WAV (sinus ou carré) : suite de bips [fréquence Hz, durée ms] et silences [0, ms]. */
function fabriquerWav(notes, forme = 'sine', volume = 0.6) {
  const echantillons = [];
  for (const [frequence, dureeMs] of notes) {
    const n = Math.round((TAUX * dureeMs) / 1000);
    for (let i = 0; i < n; i += 1) {
      // Montée/descente de 8 ms : pas de claquement.
      const enveloppe = Math.min(1, i / (TAUX * 0.008), (n - i) / (TAUX * 0.008));
      const phase = Math.sin((2 * Math.PI * frequence * i) / TAUX);
      const onde = forme === 'square' ? Math.sign(phase) * 0.7 : phase;
      echantillons.push(frequence > 0 ? onde * enveloppe * volume : 0);
    }
  }
  const octets = new DataView(new ArrayBuffer(44 + echantillons.length * 2));
  const texte = (decalage, chaine) => { for (let i = 0; i < chaine.length; i += 1) octets.setUint8(decalage + i, chaine.charCodeAt(i)); };
  texte(0, 'RIFF'); octets.setUint32(4, 36 + echantillons.length * 2, true); texte(8, 'WAVE');
  texte(12, 'fmt '); octets.setUint32(16, 16, true); octets.setUint16(20, 1, true); octets.setUint16(22, 1, true);
  octets.setUint32(24, TAUX, true); octets.setUint32(28, TAUX * 2, true); octets.setUint16(32, 2, true); octets.setUint16(34, 16, true);
  texte(36, 'data'); octets.setUint32(40, echantillons.length * 2, true);
  echantillons.forEach((valeur, i) => octets.setInt16(44 + i * 2, Math.max(-1, Math.min(1, valeur)) * 32767, true));
  return new Blob([octets.buffer], { type: 'audio/wav' });
}

function creerSon(notes, forme) {
  const son = new Audio(URL.createObjectURL(fabriquerWav(notes, forme)));
  son.preload = 'auto';
  return son;
}

/**
 * À appeler dans un geste utilisateur (ouverture du scanner). iOS n'autorise un son qu'après un
 * geste, élément par élément : chaque son est lancé une fois, à volume nul, puis arrêté.
 * Les éléments <audio> ne sont pas coupés par le commutateur silencieux (contrairement à Web Audio).
 */
export function amorcerRetourScan() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    sonSucces ??= creerSon(NOTES_SUCCES, 'sine');
    sonErreur ??= creerSon(NOTES_ERREUR, 'square');
    if (amorce) return;
    amorce = true;
    for (const son of [sonSucces, sonErreur]) {
      son.muted = true;
      const lecture = son.play();
      const fin = () => { son.pause(); son.currentTime = 0; son.muted = false; };
      if (lecture?.then) lecture.then(fin).catch(() => { son.muted = false; amorce = false; });
      else fin();
    }
  } catch {
    // Pas d'audio : le scan continue sans bip.
  }
}

/** Secours : bip Web Audio si l'élément <audio> est refusé (autoplay, CSP, format). */
function bipSecours(notes) {
  try {
    const Contexte = window.AudioContext || window.webkitAudioContext;
    if (!Contexte) return;
    secours ??= new Contexte();
    void secours.resume?.();
    let debut = secours.currentTime;
    for (const [frequence, dureeMs] of notes) {
      if (frequence > 0) {
        const oscillateur = secours.createOscillator();
        const gain = secours.createGain();
        oscillateur.frequency.value = frequence;
        gain.gain.value = 0.3;
        oscillateur.connect(gain).connect(secours.destination);
        oscillateur.start(debut);
        oscillateur.stop(debut + dureeMs / 1000);
      }
      debut += dureeMs / 1000;
    }
  } catch {
    // sans son
  }
}

let secours = null;
let avertiSonBloque = false;

function jouer(son, notes) {
  try {
    if (!son) { bipSecours(notes); return; }
    son.pause();
    son.currentTime = 0;
    son.volume = 1;
    son.play().catch((erreur) => {
      bipSecours(notes);
      // Message unique et discret : dit pourquoi le son est refusé (aide au diagnostic).
      if (!avertiSonBloque) {
        avertiSonBloque = true;
        void import('../ui/island.js').then(({ show }) => show({
          icon: 'warning', title: 'Son du scanner bloqué', detail: String(erreur?.name || 'inconnu'), duration: 4000,
        })).catch(() => {});
      }
    });
  } catch {
    bipSecours(notes);
  }
}

function vibrer(motif) {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(motif);
      return;
    }
    // iPhone : un clic sur un interrupteur natif = retour haptique du système.
    const fois = motif.filter((_, index) => index % 2 === 0).length;
    for (let i = 0; i < fois; i += 1) {
      window.setTimeout(() => {
        const etiquette = document.createElement('label');
        etiquette.setAttribute('aria-hidden', 'true');
        etiquette.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
        const interrupteur = document.createElement('input');
        interrupteur.type = 'checkbox';
        interrupteur.setAttribute('switch', '');
        interrupteur.tabIndex = -1;
        etiquette.append(interrupteur);
        document.body.append(etiquette);
        etiquette.click();
        window.setTimeout(() => etiquette.remove(), 200);
      }, i * 120);
    }
  } catch {
    // Pas de vibration disponible.
  }
}

/** Produit trouvé ou code lu. */
export function retourScanSucces() {
  amorcerRetourScan();
  jouer(sonSucces, NOTES_SUCCES);
  vibrer([80]);
}

/** Produit introuvable, code illisible ou lecteur indisponible. */
export function retourScanErreur() {
  amorcerRetourScan();
  jouer(sonErreur, NOTES_ERREUR);
  vibrer([180, 80, 180]);
}
