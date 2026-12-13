// V1.4 — Lecteur de codes-barres hors ligne (zxing-wasm) avec repli saisie manuelle.
import { el } from '../ui/dom.js';
import { trapFocus } from '../ui/focus-trap.js';
import { formaterCode, normaliserCode } from './ui.js';

export { formaterCode, normaliserCode };

const FORMATS_AUTORISES = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128', 'Code39', 'ITF'];
let chargementZxing = null;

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

/**
 * Ouvre le scanner plein écran noir et résout avec le code lu/saisi, ou null.
 * @returns {Promise<string|null>}
 */
export function ouvrirScanner() {
  return new Promise((resolve) => {
    let resolu = false;
    let stream = null;
    let timer = null;
    let releaseFocus = null;

    const racine = el('div', {
      style: {
        position: 'fixed',
        inset: '0',
        background: '#000',
        zIndex: '505',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        color: '#fff',
        overflow: 'hidden',
      },
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Scanner un code-barres' },
    });

    const terminer = (valeur) => {
      if (resolu) return;
      resolu = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
      }
      releaseFocus?.();
      racine.remove();
      resolve(valeur ? normaliserCode(valeur) : null);
    };

    const afficherSaisieManuelle = (messageErreur = null) => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
      }

      const input = el('input', {
        attrs: {
          type: 'text',
          inputmode: 'numeric',
          placeholder: '13 chiffres',
          'aria-label': 'Code-barres',
          maxlength: '32',
        },
      });
      const btnValider = el('button', {
        type: 'button',
        className: 'lv-pill k',
        style: { flex: 'none', padding: '0 20px' },
        text: 'Valider',
        on: {
          click: () => {
            const val = normaliserCode(input.value);
            if (val.length >= 4) terminer(val);
            else input.focus();
          },
        },
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          btnValider.click();
        }
      });

      const zone = el('div', {
        style: {
          margin: 'auto 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          width: 'calc(100% - 32px)',
          maxWidth: '400px',
          alignSelf: 'center',
        },
      }, [
        messageErreur ? el('p', { style: { margin: '0', fontSize: '13px', color: '#fff', textAlign: 'center' }, text: messageErreur }) : null,
        el('label', { style: { fontSize: '13px', fontWeight: '600', color: '#fff' }, text: 'Code-barres' }),
        el('div', { className: 'lv-field', style: { flex: 'none' } }, [input]),
        el('div', { style: { display: 'flex', gap: '8px' } }, [
          el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: () => terminer(null) } }),
          btnValider,
        ]),
      ]);

      racine.replaceChildren(zone);
      input.focus();
    };

    const video = el('video', {
      style: { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' },
      attrs: { playsinline: '', muted: '', autoplay: '' },
    });

    const consigne = el('div', {
      style: {
        position: 'relative',
        marginTop: 'calc(16px + env(safe-area-inset-top))',
        textAlign: 'center',
        fontSize: '15px',
        fontWeight: '600',
        color: '#fff',
        zIndex: '2',
      },
      text: 'Visez le code-barres',
    });

    const viseur = el('div', {
      style: {
        position: 'relative',
        alignSelf: 'center',
        width: '260px',
        height: '160px',
        borderRadius: '18px',
        boxShadow: '0 0 0 3px #fff, 0 0 0 9999px rgba(0,0,0,.45)',
        zIndex: '1',
        pointerEvents: 'none',
      },
    });

    const barreBas = el('div', {
      style: {
        position: 'relative',
        marginBottom: 'calc(24px + env(safe-area-inset-bottom))',
        marginLeft: '16px',
        marginRight: '16px',
        display: 'flex',
        gap: '8px',
        zIndex: '2',
      },
    }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Saisir le code', on: { click: () => afficherSaisieManuelle() } }),
      el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: () => terminer(null) } }),
    ]);

    racine.append(video, consigne, viseur, barreBas);
    racine.addEventListener('dialogclose', () => terminer(null));
    document.body.append(racine);
    releaseFocus = trapFocus(racine);

    if (!navigator.mediaDevices?.getUserMedia) {
      afficherSaisieManuelle('Caméra indisponible : saisissez le code.');
      return;
    }

    Promise.all([
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }),
      chargerZxing().catch(() => null),
    ]).then(([mediaStream, zxing]) => {
      if (resolu) {
        for (const t of mediaStream.getTracks()) t.stop();
        return;
      }
      stream = mediaStream;
      video.srcObject = mediaStream;
      video.play().catch(() => {});

      if (!zxing) {
        afficherSaisieManuelle('Caméra indisponible : saisissez le code.');
        return;
      }

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let enCours = false;

      timer = setInterval(async () => {
        if (resolu || enCours || !video.videoWidth || !video.videoHeight) return;
        enCours = true;
        try {
          const echelle = Math.min(1, 960 / video.videoWidth);
          const w = Math.max(1, Math.round(video.videoWidth * echelle));
          const h = Math.max(1, Math.round(video.videoHeight * echelle));
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const res = await zxing.readBarcodes(imageData, {
            formats: FORMATS_AUTORISES,
            tryHarder: true,
            maxNumberOfSymbols: 1,
          });
          if (Array.isArray(res) && res.length > 0 && res[0]?.text) {
            navigator.vibrate?.(40);
            terminer(res[0].text);
          }
        } catch {
          // Lecture ignorée sur une image floue.
        } finally {
          enCours = false;
        }
      }, 250);
    }).catch(() => {
      if (!resolu) afficherSaisieManuelle('Caméra indisponible : saisissez le code.');
    });
  });
}
