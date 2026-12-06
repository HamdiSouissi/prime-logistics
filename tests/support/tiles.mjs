// Tuiles de carte locales pour les suites Playwright (recette M4c).
// Le CDN CARTO s'avère lent/instable depuis le navigateur de test et peut
// bloquer le chargeur de démarrage plus de 45 s ; chaque suite sert donc une
// tuile grise locale (couleur du fond de carte CARTO Positron, token
// --color-map-land), identique pour toutes les captures. Zlib (Node) suffit :
// PNG 256 × 256 uni, sans dépendance.

import { deflateSync } from 'node:zlib';

function crc32(buffer) {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  let crc = -1;
  for (const octet of buffer) crc = table[(crc ^ octet) & 0xFF] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

let tilePng = null;

/** PNG 256 × 256 un (RGB), couleur du fond Positron. */
function tuileGrise() {
  if (tilePng) return tilePng;
  const width = 256;
  const height = 256;
  const scanline = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x += 1) {
    scanline[1 + x * 3] = 0xF2; // R
    scanline[2 + x * 3] = 0xEF; // G
    scanline[3 + x * 3] = 0xE9; // B
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => scanline));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 2; // couleur RGB
  tilePng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return tilePng;
}

/**
 * Route les deux fonds de carte possibles (CARTO Positron avec clé, repli
 * OSM) vers la tuile grise locale ; les autres URLs passent sans filtre.
 */
export function installerTuilesLocales(page) {
  if (process.env.PRIME_TILES_REELS === '1') return;
  page.route(/basemaps\.cartocdn\.com|tile\.openstreetmap\.org/, (route) => route.fulfill({
    status: 200, contentType: 'image/png', body: tuileGrise(),
  }));
}
