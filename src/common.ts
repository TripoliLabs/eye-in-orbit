import '@fontsource-variable/readex-pro';
import './base.css';
import { ar, en } from './copy';
import { root, type Data, type Lang } from './data';

export const lang = document.documentElement.lang as Lang;
export const t = lang === 'ar' ? ar : en;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

const format = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(t.locale, { ...o, timeZone: 'UTC' });
  return (d: string) => f.format(new Date(`${d.length === 7 ? `${d}-01` : d}T00:00Z`));
};
export const say = format({ day: 'numeric', month: 'long', year: 'numeric' });
export const brief = format({ day: 'numeric', month: 'short', year: 'numeric' });
/** For days of the last weeks, where the year goes without saying. */
export const recent = format({ day: 'numeric', month: 'long' });
export const monthly = format({ month: 'long', year: 'numeric' });

const here = lang === 'ar' ? 'ar/' : '';
export const links = { home: `${root}${here}`, map: `${root}${here}map/`, other: (page: string) => `${root}${lang === 'ar' ? '' : 'ar/'}${page}` };

/** The name with the logo: on its dark tile, or without it where the page itself is dark. */
export const brand = (dark = false) => `<a class="name" href="${links.home}"><img src="${root}${dark ? 'logo/mark-white.svg' : 'favicon.svg'}" alt="" width="${dark ? 47 : 36}" height="36">${esc(t.title)}</a>`;
export const switcher = (page: string) => `<a class="lang" lang="${lang === 'ar' ? 'en' : 'ar'}" href="${links.other(page)}">${esc(t.other)}</a>`;

/** What several pages need to know about the results. */
export function facts(data: Data) {
  const { meta, pictures, nights, sea } = data;
  /** The kept picture closest to a day, clear ones first. */
  const near = (d: string, clear = 5) => {
    const far = (i: number) => Math.abs(Date.parse(pictures[i].d) - Date.parse(d)) + (pictures[i].c > clear ? 90 * 864e5 : 0);
    return pictures.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0);
  };
  // A year that has only just begun can't be the darkest or the brightest one.
  const months = (y: string) => nights.months.filter((m) => m.month.slice(0, 4) === y).length;
  const lights = Object.entries(nights.yearly).filter(([y]) => months(y) >= 10).sort((a, b) => a[1] - b[1]);
  const lastYear = nights.years.filter((y) => months(y) >= 6).pop()!;
  const [darkest, brightest] = [lights[0], lights[lights.length - 1]];
  return {
    near, darkest, brightest, lastYear,
    index: (d: string) => pictures.findIndex((p) => p.d === d),
    name: (id: string) => meta.places.find((p) => p.id === id)![lang],
    clearest: near(meta.latest),
    plumes: [...sea.days].sort((a, b) => b.brown - a.brown),
    drop: Math.round((1 - darkest[1] / brightest[1]) * 100),
    back: Math.round((nights.yearly[lastYear] / brightest[1]) * 100),
  };
}
