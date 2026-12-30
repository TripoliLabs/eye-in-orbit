import type { Shape } from './data';

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** Longitude and latitude to a place on the picture, and back. */
export function grid([w, s, e, n]: number[], [width, height]: [number, number]) {
  const [low, high] = [mercator(s), mercator(n)];
  const at = (lon: number, lat: number): [number, number] => [((lon - w) / (e - w)) * width, ((high - mercator(lat)) / (high - low)) * height];
  const back = (x: number, y: number): [number, number] => [w + (x / width) * (e - w), (Math.atan(Math.exp(high - (y / height) * (high - low))) * 360) / Math.PI - 90];
  /** An outline, as the path of an SVG drawing. */
  const path = (shape: Shape) => {
    const parts = (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates) as number[][][][];
    return parts.map((p) => p.map((ring) => `M${ring.map(([lon, lat]) => at(lon, lat).map((v) => v.toFixed(1)).join(',')).join('L')}Z`).join('')).join('');
  };
  return { at, back, path, width, height };
}
export const metres = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 91800, (a[1] - b[1]) * 110940);
