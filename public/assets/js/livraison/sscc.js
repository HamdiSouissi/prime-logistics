// V1.7.0.4 — Code d'une palette (SSCC). Même règle qu'en PHP (`Services/Livraison/CodePalette`).

export function normaliserPalette(code) {
  // Certains lecteurs placent un caractère de contrôle (FNC1) devant le code.
  const brut = String(code ?? '').replace(/[\x00-\x1F\x7F]/g, '');
  const propre = brut.replace(/\s+/g, '').replace(/^\]C1/, '').replace(/^\(00\)/, '00');
  if (!/^\d+$/.test(propre)) return brut.trim();
  return propre.length === 20 && propre.startsWith('00') ? propre.slice(2) : propre;
}

/** « 0018 4531 » : les 8 derniers chiffres ; le code entier si un autre de la liste finit pareil. */
export function codeCourt(code, codes = []) {
  const texte = String(code ?? '');
  if (!/^\d{18}$/.test(texte)) return texte;
  const fin = texte.slice(-8);
  if (codes.some((c) => c !== texte && String(c).endsWith(fin))) return texte;
  return `${fin.slice(0, 4)} ${fin.slice(4)}`;
}
