import './overview.css';
import { $, brand, esc, facts, lang, links, recent, say, switcher, t } from './common';
import { file, load, type Data, type Shape } from './data';
import { FILES, get, type Pack } from './downloads';
import { grid, metres } from './geo';
import { ask, submit } from './form';
import { listen, signup } from './signup';
import { HELP, MAIL } from './ways';

type Layer = { url: string; box?: number[] };
interface Look { lon: number; lat: number; km: number; picture?: string; layers?: Layer[]; shapes?: [Shape, string][]; dots?: [number, number, string, string?][] }

function show(data: Data) {
  const { meta, pictures, sea, fires, flames, nights, land, heat, spots } = data;
  const f = facts(data);
  const g = grid(meta.bounds, meta.size);
  const picture = (i: number) => file(`pictures/${pictures[i].d}.webp`);

  /** A window cut out of the big picture, `km` wide, around one place. */
  const look = (o: Look) => {
    const [x, y] = g.at(o.lon, o.lat);
    const layers = (o.layers ?? []).map((l) => {
      const [x0, y0] = l.box ? g.at(l.box[0], l.box[3]) : [0, 0];
      const [x1, y1] = l.box ? g.at(l.box[2], l.box[1]) : [g.width, g.height];
      const share = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
      return `<img ${l.box ? 'class="blocks"' : ''} src="${l.url}" alt="" loading="lazy" style="left:${share(x0, g.width)};top:${share(y0, g.height)};width:${share(x1 - x0, g.width)};height:${share(y1 - y0, g.height)}">`;
    }).join('');
    const drawn = (o.shapes ?? []).map(([s, kind]) => `<path class="shape ${kind}" d="${g.path(s)}"/>`).join('');
    const dots = (o.dots ?? []).map(([lon, lat, kind, text]) => {
      const [a, b] = g.at(lon, lat);
      return `<span class="dot ${kind}" style="left:${((a / g.width) * 100).toFixed(2)}%;top:${((b / g.height) * 100).toFixed(2)}%">${text ?? ''}</span>`;
    }).join('');
    return `<span class="look" aria-hidden="true"><span style="width:${((g.width / 100 / o.km) * 100).toFixed(1)}%;transform:translate(${((-x / g.width) * 100).toFixed(2)}%,${((-y / g.height) * 100).toFixed(2)}%)">`
      + `${o.picture ? `<img src="${o.picture}" alt="" loading="lazy">` : ''}${layers}${drawn ? `<svg viewBox="0 0 ${g.width} ${g.height}">${drawn}</svg>` : ''}${dots}</span></span>`;
  };

  // ---- each part of the city, now ----
  const today = [...sea.days].reverse().find((d) => f.index(d.date) >= 0)!;
  const cloudy = today.murky - today.brown;
  const water = today.brown >= 3 ? t.home.brown(today.brown, say(today.date)) : cloudy >= 10 ? t.home.murky(cloudy, say(today.date)) : t.home.clean(say(today.date));
  const year = meta.latest.slice(0, 4);
  const hot = fires.rows.filter((r) => r.z === 'highway' && r.n);
  const thisYear = new Set(hot.filter((r) => r.d.startsWith(year)).map((r) => r.d)).size;
  const greens = Object.values(land.share_by_year);
  const warm = [...heat.hoods].sort((a, b) => b.delta - a.delta);
  const clear = picture(f.clearest);
  const night = (y: string) => `<span class="night">${look({ lon: 35.838, lat: 34.436, km: 7.2, picture: clear, layers: [{ url: file(`layers/night-${y}.webp`), box: nights.box }] })}<b>${y}</b></span>`;
  const best = spots.spots[0];

  const parts: [keyof typeof t.chapters, string, string][] = [
    ['sea', look({
      lon: 35.833, lat: 34.442, km: 9.4, picture: picture(f.index(today.date)),
      shapes: [...(today.murky_shape ? [[today.murky_shape, 'murky'] as [Shape, string]] : []), ...(today.brown_shape ? [[today.brown_shape, 'brown'] as [Shape, string]] : [])],
    }), water],
    ['night', `<span class="nights">${[...new Set([f.brightest[0], f.darkest[0], f.lastYear])].sort().map(night).join('')}</span>`, t.home.night(f.back, f.drop, f.darkest[0])],
    ['fires', look({ lon: 35.849, lat: 34.4535, km: 3.4, picture: clear, dots: hot.map((r) => [r.x, r.y, 'fire']) }), t.home.fires(year, thisYear, say(hot[hot.length - 1].d))],
    ['land', look({ lon: 35.8555, lat: 34.442, km: 5.2, picture: clear, shapes: [[land.lost, 'lost'], [land.new_land, 'fresh']] }), t.home.land(greens[greens.length - 1], land.lost_ha, land.from[0])],
    ['heat', look({ lon: 35.84, lat: 34.434, km: 6.2, picture: clear, layers: [{ url: file('layers/heat.webp') }] }), t.home.heat(f.name(warm[0].id), f.name(warm[warm.length - 1].id))],
    ['air', look({ lon: 35.846, lat: 34.438, km: 6.2, picture: clear, dots: [...spots.spots.map((s, i): [number, number, string, string] => [s.lon, s.lat, 'spot', String(i + 1)]), ...spots.nodes.map((s): [number, number, string] => [s.lon, s.lat, 'node'])] }),
      spots.nodes.length ? t.air.some(spots.nodes.length) : t.home.air(f.name(best.near))],
  ];

  // ---- what happened lately ----
  const since = new Date(Date.parse(meta.latest) - 60 * 864e5).toISOString().slice(0, 10);
  const close = (x: number, y: number) => f.name(meta.places.reduce((a, b) => (metres([a.lon, a.lat], [x, y]) <= metres([b.lon, b.lat], [x, y]) ? a : b)).id);
  const events = new Map<string, [string, string, string]>();
  for (const d of sea.days) if (d.date >= since && d.murky >= 20) events.set(`${d.date} sea`, [d.date, 'sea', d.brown >= 3 ? t.home.events.brown(d.brown) : t.home.events.murky(d.murky)]);
  for (const r of fires.rows) {
    if (r.d < since || r.z === 'plant') continue;
    const what = r.z === 'other' ? t.home.events.near(close(r.x, r.y), !!r.n) : t.home.events.zone(t.fires.zones[r.z], !!r.n);
    events.set(`${r.d} ${what}`, [r.d, 'fires', what]);
  }
  for (const r of flames.rows) if (r.d >= since) events.set(`${r.d} ${close(r.x, r.y)}`, [r.d, 'fires', t.home.events.flame(close(r.x, r.y))]);
  const list = [...events.values()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8);

  const rows: Record<Pack, number> = Object.fromEntries(Object.entries(FILES).map(([k, [csv]]) => [k, data.downloads.rows[csv]])) as Record<Pack, number>;
  const repo = 'https://github.com/TripoliLabs/eye-in-orbit';

  $('#app').innerHTML = `
    <div class="top">
      ${look({ lon: 35.811, lat: 34.4415, km: 12, picture: clear })}
      <header>${brand(true)}<nav><a href="${links.map}">${esc(t.map2)}</a><a href="#data">${esc(t.data.title)}</a>${switcher('')}</nav></header>
      <div class="hello"><h1>${esc(t.home.title)}</h1><p>${esc(t.home.text)}</p><a class="go" href="${links.map}">${esc(t.home.open)}</a></div>
      <p class="when">${esc(t.home.picture(say(pictures[f.clearest].d)))}</p>
    </div>
    <main>
      <ul class="parts">${parts.map(([id, art, words]) => `<li class="${id}"><a href="${links.map}#${id}">${art}<h2>${esc(t.chapters[id])}</h2></a><p>${esc(words)}</p></li>`).join('')}</ul>
      <section class="lately"><h2>${esc(t.home.lately)}</h2>${list.length ? `<ul>${list.map(([d, id, what]) => `<li><time datetime="${d}">${esc(recent(d))}</time><a href="${links.map}#${id}">${esc(what)}</a></li>`).join('')}</ul>` : `<p>${esc(t.home.quiet)}</p>`}</section>
    </main>
    ${signup()}
    <section class="sharper" id="sharper"><figure>${look({ lon: 35.842, lat: 34.4585, km: 1.3, picture: clear })}<figcaption>${esc(t.sharper.picture)}</figcaption></figure>
      <div><h2>${esc(t.sharper.title)}</h2><p>${esc(t.sharper.text)}</p>
        <form><label>${esc(t.sharper.message)}<textarea name="text" rows="3" required maxlength="3000">${esc(t.sharper.hello)}</textarea></label>
          ${ask(t.sharper.send)}<p role="status">${esc(t.sharper.note)}</p></form>
        <p class="small">${esc(t.sharper.mail)} <a href="mailto:${MAIL}" dir="ltr">${MAIL}</a></p></div></section>
    <section class="data" id="data">
      <div><h2>${esc(t.data.title)}</h2><p>${esc(t.data.text)}</p>
        <p><a class="go" href="${file('download/eye-in-orbit.zip')}" download>${esc(t.data.all)}</a> <span class="size">${esc(t.data.size(data.downloads.zip_kb))}</span></p>
        <p class="more"><a href="${repo}/blob/main/docs/method.md">${esc(t.data.how)}</a><a href="${repo}">${esc(t.data.code)}</a></p></div>
      <ul>${(Object.keys(FILES) as Pack[]).map((k) => `<li><div><h3>${esc(t.data.packs[k][0])}</h3><p>${esc(t.data.packs[k][1])}</p></div><span class="rows">${esc(t.data.rows(rows[k]))}</span><span class="files" dir="ltr">${get(k, t.data.packs[k][0])}</span></li>`).join('')}</ul>
    </section>
    <footer><p><a href="https://tripolilabs.com${lang === 'ar' ? '/ar/' : ''}">${esc(t.how.by)}</a></p>
      <p dir="ltr">Contains modified Copernicus Sentinel data ${meta.first.slice(0, 4)}–${year}. NASA FIRMS and Black Marble. Landsat, USGS. ERA5, Open-Meteo.</p></footer>`;
  document.body.classList.add('loaded');
  listen();
  submit(document.querySelector('.sharper form'), HELP, () => t.sharper.sent);
  if (/^#(data|alerts|sharper)$/.test(location.hash)) document.querySelector(location.hash)?.scrollIntoView();
}

document.title = `${t.title} | ${t.about}`;
load().then(show).catch((error) => {
  console.error(error);
  $('#app').innerHTML = `<p class="wait">${esc(t.broken)}</p>`;
});
