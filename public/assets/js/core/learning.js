// Apprentissage local (PREDICTION §4) : aucune donnée n'est envoyée au serveur.
// Les durées réelles sont rangées dans le carnet et dans le store `learning`.

import { getPlaces, getRecord, putPlace, putRecord } from '../storage.js';

const LEARNING_ID = 'local';
const MAX_SERVICE_SAMPLES = 30;
const MAX_LEG_SAMPLES = 20;

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function bucket(date) {
  const day = date.getDay() === 0 || date.getDay() === 6 ? 'weekend' : 'weekday';
  return `${day}-${String(date.getHours()).padStart(2, '0')}:00`;
}

function defaultRecord() {
  return { id: LEARNING_ID, serviceSamples: [], legFactors: {}, tours: 0 };
}

async function readRecord() {
  const record = await getRecord('learning', LEARNING_ID);
  return record && typeof record === 'object' ? { ...defaultRecord(), ...record } : defaultRecord();
}

/** Durée d'arrêt retenue : lieu (3 passages), puis livreur (10 arrêts), puis réglage. */
export function serviceDuration(place, record, defaultS) {
  const localSamples = Array.isArray(place?.serviceSamples) ? place.serviceSamples.slice(-10) : [];
  if (localSamples.length >= 3) {
    const local = median(localSamples);
    if (local !== null) return { seconds: Math.round(local), source: 'place' };
  }
  const driverSamples = Array.isArray(record?.serviceSamples)
    ? record.serviceSamples.slice(-MAX_SERVICE_SAMPLES) : [];
  if (driverSamples.length >= 10) {
    const global = median(driverSamples);
    if (global !== null) return { seconds: Math.round(global), source: 'driver' };
  }
  return { seconds: Math.max(300, Number(defaultS) || 1200), source: 'default' };
}

/** Données transmises à la planification : durées par arrêt et facteurs appris. */
export async function predictionInputs(settings, stops) {
  const [places, record] = await Promise.all([getPlaces(), readRecord()]);
  const factors = {};
  for (const [key, samples] of Object.entries(record.legFactors ?? {})) {
    const factor = median(Array.isArray(samples) ? samples.slice(-MAX_LEG_SAMPLES) : []);
    if (factor !== null) factors[key] = Math.round(factor * 1000) / 1000;
  }
  const defaultS = Number(settings?.serviceS) || 1200;
  return {
    serviceS: stops.map((stop) => {
      const place = places.find((item) => item.id === stop.placeId)
        ?? places.find((item) => Math.abs(item.lat - stop.lat) < 0.0005 && Math.abs(item.lng - stop.lng) < 0.0005);
      return serviceDuration(place, record, defaultS).seconds;
    }),
    legFactors: factors,
    learnedTours: Number(record.tours) || 0,
  };
}

/** Enregistre les durées et les écarts de conduite après une tournée terminée. */
export async function learnFromTour(tour, places = null) {
  if (!tour || tour.status !== 'completed' || !Array.isArray(tour.stops)) return null;
  const record = await readRecord();
  const knownPlaces = places ?? await getPlaces();

  for (const stop of tour.stops) {
    if (stop.status !== 'done' || !Number.isFinite(Number(stop.serviceS)) || stop.serviceS <= 0) continue;
    const place = knownPlaces.find((item) => item.id === stop.placeId)
      ?? knownPlaces.find((item) => Math.abs(item.lat - stop.lat) < 0.0005
        && Math.abs(item.lng - stop.lng) < 0.0005);
    if (place) {
      const samples = [...(Array.isArray(place.serviceSamples) ? place.serviceSamples : []), stop.serviceS].slice(-10);
      await putPlace({ ...place, serviceSamples: samples });
    }
    record.serviceSamples = [...record.serviceSamples, stop.serviceS].slice(-MAX_SERVICE_SAMPLES);
  }

  if (typeof tour.startedAt === 'string') {
    const legs = Array.isArray(tour.plan?.legs) ? tour.plan.legs : [];
    for (let index = 0; index < tour.stops.length; index += 1) {
      const stop = tour.stops[index];
      const previous = index === 0 ? tour.startedAt : tour.stops[index - 1].doneAt;
      if (!stop.arrivedAt || !previous || !legs[index]) continue;
      const actual = (Date.parse(stop.arrivedAt) - Date.parse(previous)) / 1000;
      const planned = Number(legs[index].durationS ?? legs[index].duration_s);
      if (!Number.isFinite(actual) || !Number.isFinite(planned) || planned <= 0) continue;
      const ratio = actual / planned;
      if (ratio < 0.5 || ratio > 3) continue;
      const key = bucket(new Date(stop.arrivedAt));
      const samples = Array.isArray(record.legFactors[key]) ? record.legFactors[key] : [];
      record.legFactors[key] = [...samples, ratio].slice(-MAX_LEG_SAMPLES);
    }
  }
  record.tours = (Number(record.tours) || 0) + 1;

  return putRecord('learning', record);
}
