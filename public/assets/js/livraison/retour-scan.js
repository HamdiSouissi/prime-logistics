// Retour sensoriel des scans de codes-barres : bip + vibration.
//  • succès (produit trouvé / code lu) : un bip aigu, vibration courte ;
//  • erreur (produit inconnu, code illisible, lecteur indisponible) : deux bips graves, vibration longue.
// Le bip passe par Web Audio (aucun fichier) ; le contexte audio est « amorcé » à l'ouverture du
// scanner (geste de l'utilisateur), sinon iOS le garde muet. iPhone n'a pas navigator.vibrate :
// un interrupteur natif (checkbox « switch », iOS 17.4+) déclenche alors le retour haptique.

let contexteAudio = null;

/** À appeler dans un geste utilisateur (ouverture du scanner) : débloque le son sur iOS. */
export function amorcerRetourScan() {
  try {
    const Contexte = window.AudioContext || window.webkitAudioContext;
    if (!Contexte) return;
    if (!contexteAudio) contexteAudio = new Contexte();
    if (contexteAudio.state === 'suspended') void contexteAudio.resume();
  } catch {
    // Pas d'audio : le scan continue sans bip.
  }
}

function bip(frequence, debutMs, dureeMs, forme = 'sine', volume = 0.35) {
  if (!contexteAudio) return;
  const debut = contexteAudio.currentTime + debutMs / 1000;
  const oscillateur = contexteAudio.createOscillator();
  const gain = contexteAudio.createGain();
  oscillateur.type = forme;
  oscillateur.frequency.value = frequence;
  // Montée/descente rapides : pas de claquement en début et fin de bip.
  gain.gain.setValueAtTime(0.0001, debut);
  gain.gain.exponentialRampToValueAtTime(volume, debut + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, debut + dureeMs / 1000);
  oscillateur.connect(gain).connect(contexteAudio.destination);
  oscillateur.start(debut);
  oscillateur.stop(debut + dureeMs / 1000 + 0.02);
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
  try { amorcerRetourScan(); bip(1000, 0, 140); } catch { /* sans son */ }
  vibrer([80]);
}

/** Produit introuvable, code illisible ou lecteur indisponible. */
export function retourScanErreur() {
  try {
    amorcerRetourScan();
    bip(220, 0, 160, 'square', 0.25);
    bip(220, 230, 160, 'square', 0.25);
  } catch { /* sans son */ }
  vibrer([180, 80, 180]);
}
