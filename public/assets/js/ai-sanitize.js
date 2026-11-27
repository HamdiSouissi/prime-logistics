// Nettoyage local, avant même l'envoi à notre API : aucune donnée personnelle ne quitte le téléphone.

const SANITIZERS = [
  /[\p{L}0-9._%+-]+@[\p{L}0-9.-]+\.[\p{L}]{2,}/gu,
  /(?:\+33[\s.\-]?)?(?:0[1-9](?:[\s.\-]?\d{2}){4})\b/gu,
  /(?:\+39[\s.\-]?)?(?:3\d{2}[\s.\-]?\d{6,7}|0\d{1,4}[\s.\-]?\d{5,8})\b/gu,
  /\b(?:code|digicode|interphone)\b[^,;]*/giu,
  /\b(?:Mme|M\.?|Mlle|Monsieur|Madame|Dr|Prof)\s+[A-ZÀ-Ÿ][\p{L}'-]*(?:\s+[A-ZÀ-Ÿ][\p{L}'-]*)?/gu,
  /\b(?:livraisons?|destinataire|client|pour)\s*[:\-]?/giu,
];

const STREET = /\b(rues?|avenues?|av|crs|cours?|boulevard|bd|places?|route|chemin|impasse|all[ée]es?|quai|voie|square|gare|halle|mus[ée]e|parc|port|dock|zone|cit[ée])\b/iu;
const POSTAL_CODE = /\b\d{5}\b/u;
const HOUSE_NUMBER = /\b\d{1,5}\b/u;
const CITY = /\b(?:lyon|paris|marseille|lille|bordeaux|toulouse|nantes|rennes|nice|milano|roma|torino)\b/iu;

function hasAddressPart(line) {
  return POSTAL_CODE.test(line)
    || STREET.test(line)
    || (HOUSE_NUMBER.test(line) && CITY.test(line));
}

/** Retire courriels, téléphones, codes d'accès et noms de personnes d'une ligne. */
export function stripPersonalInfo(line) {
  return SANITIZERS.reduce((text, pattern) => text.replace(pattern, ' '), line);
}

/** Conserve uniquement les lignes contenant un élément d'adresse. */
export function sanitizePastedText(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  const kept = [];

  for (const segment of normalized.split(/\n+|;|\s\/\s|\s+-\s+/u)) {
    const line = stripPersonalInfo(segment)
      .replace(/\s+/gu, ' ')
      .trim()
      .replace(/^[,;:\-]+|[,;:\-]+$/g, '');

    if (line !== '' && hasAddressPart(line) && !kept.includes(line)) {
      kept.push(line);
    }
  }

  return kept.join('\n');
}
