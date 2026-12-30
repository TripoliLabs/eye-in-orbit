export type Lang = 'en' | 'ar';
export type Shape = { type: 'MultiPolygon' | 'Polygon'; coordinates: number[][][][] | number[][][] };
export interface Picture { d: string; s: string | null; c: number; b: number; m: number; r: number }
export interface SeaDay { date: string; murky: number; brown: number; rain5: number; murky_shape?: Shape; brown_shape?: Shape }
export interface Fire { d: string; t: string; x: number; y: number; p: number; n: 0 | 1; z: Zone; s: string }
export type Zone = 'highway' | 'landfill' | 'plant' | 'other';
export interface Spot { lon: number; lat: number; score: number; near: string; people: number; heat: number; bare: number; fires: number }
export interface Node { id: string; name?: string; lat: number; lon: number }
export interface Place { id: string; en: string; ar: string; lon: number; lat: number }

export interface Data {
  meta: {
    bounds: [number, number, number, number]; size: [number, number]; latest: string; first: string; usable: number;
    places: Place[]; mouths: Record<string, [number, number]>;
  };
  pictures: Picture[];
  sea: { days: SeaDay[] };
  fires: {
    rows: Fire[]; days_by_year: Record<string, Record<Zone, number>>;
    zones: Record<string, [number, number, number]>; smoke: { since: number; events: number; to_sea: number; hoods: Record<string, number> };
  };
  flames: { rows: { d: string; x: number; y: number; n: number }[] };
  nights: { box: [number, number, number, number]; months: { month: string; light: number }[]; yearly: Record<string, number>; years: string[] };
  land: {
    from: number[]; to: number[]; sea_from: number; share_by_year: Record<string, number>;
    lost_ha: number; gained_ha: number; new_land_ha: number; lost: Shape; gained: Shape; new_land: Shape;
  };
  heat: { years: string[]; pictures: number; hoods: { id: string; delta: number; green: number }[] };
  spots: { nodes: Node[]; spots: Spot[] };
  downloads: { zip_kb: number; rows: Record<string, number> };
}

// Found from where this file is served, so the site works at any address without a setting.
export const root = import.meta.env.DEV ? '/' : new URL('..', import.meta.url).href;
export const file = (path: string) => `${root}data/${path}`;

export async function load(): Promise<Data> {
  const names = ['meta', 'pictures', 'sea', 'fires', 'flames', 'nights', 'land', 'heat', 'spots', 'downloads'] as const;
  const parts = await Promise.all(names.map(async (name) => {
    const answer = await fetch(file(`${name}.json`));
    if (!answer.ok) throw new Error(`${name}.json: ${answer.status}`);
    return answer.json();
  }));
  return Object.fromEntries(names.map((name, i) => [name, parts[i]])) as unknown as Data;
}
