import { esc, t } from './common';
import { file } from './data';

/** The files behind each part of the site: a table, and a map or the raw results. */
export const FILES = {
  sea: ['sea.csv', 'download/sea-outlines.geojson'], fires: ['fires.csv', 'fires.json'], small: ['small-fires.csv', 'flames.json'],
  night: ['night-lights.csv', 'nights.json'], land: ['green.csv', 'download/land.geojson'], heat: ['heat.csv', 'heat.json'],
  air: ['sensor-places.csv', 'spots.json'], pictures: ['pictures.csv', 'pictures.json'],
} as const;
export type Pack = keyof typeof FILES;

const link = (path: string, word: string, what: string) => `<a href="${file(path)}" download aria-label="${esc(`${what}, ${word}`)}">${word}</a>`;
export const get = (pack: Pack, what: string) => {
  const [table, raw] = FILES[pack];
  return `${link(`download/${table}`, 'CSV', what)} ${link(raw, raw.endsWith('.geojson') ? 'GeoJSON' : 'JSON', what)}`;
};
export const line = (pack: Pack) => `<p class="take">${esc(t.data.these)} <span dir="ltr">${get(pack, t.data.packs[pack][0])}</span></p>`;
