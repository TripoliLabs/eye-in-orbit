import './map.css';
import { columns, line, sides, table } from './charts';
import { $, brand, brief, esc, facts, lang, links, monthly, say, switcher, t } from './common';
import { file, load, type Data, type Place, type Zone } from './data';
import * as downloads from './downloads';
import { metres } from './geo';
import { Strip } from './strip';
import { View, type Area, type Mark, type Side } from './view';

const CHAPTERS = ['pictures', 'sea', 'fires', 'night', 'land', 'heat', 'air'] as const;
type Chapter = (typeof CHAPTERS)[number];

function start(data: Data) {
  const { meta, pictures, sea, fires, flames, nights, land, heat, spots } = data;
  const last = pictures.length - 1;
  const { near, index, name, clearest, plumes, darkest, brightest, lastYear, drop, back } = facts(data);
  const nearest = (lon: number, lat: number) => meta.places.reduce((a: Place, b) => (metres([a.lon, a.lat], [lon, lat]) <= metres([b.lon, b.lat], [lon, lat]) ? a : b));
  /** Mid-April of the newest year that has one: same season, same light, a fair comparison with 2018. */
  const spring = near(`${Number(meta.latest.slice(0, 4)) - (meta.latest.slice(5) < '04-20' ? 1 : 0)}-04-15`, 1);
  const spring2018 = near('2018-04-15', 1);

  const view = new View($('#map'), meta.bounds, meta.size, { map: t.map, handle: t.handle });
  const strip = new Strip($('#strip'), pictures, brief, [t.older, t.newer]);

  const state = {
    chapter: 'pictures' as Chapter,
    pair: [spring2018, spring] as [number, number],
    one: clearest,
    year: '' as string,
    small: false,
    night: [brightest[0], darkest[0]] as [string, string],
    land: { lost: true, gained: false, fresh: true },
  };

  // ---- the map for each chapter ----

  const picture = (i: number) => file(`pictures/${pictures[i].d}.webp`);
  const seaDay = (i: number) => sea.days.find((d) => d.date === pictures[i].d);

  function draw() {
    const c = state.chapter;
    const areas: Area[] = [];
    const marks: Mark[] = [];
    let first: Side = { picture: picture(state.one), veil: null };
    let second: Side | undefined;
    if (c === 'pictures') {
      const [a, b] = state.pair;
      first = { picture: picture(a), veil: null, tag: brief(pictures[a].d) };
      second = { picture: picture(b), veil: null, tag: brief(pictures[b].d) };
    }
    if (c === 'sea') {
      const day = seaDay(state.one);
      if (day?.murky_shape) areas.push({ shape: day.murky_shape, kind: 'murky' });
      if (day?.brown_shape) areas.push({ shape: day.brown_shape, kind: 'brown' });
    }
    if (c === 'fires') {
      for (const f of fires.rows) {
        if (state.year && f.d.slice(0, 4) !== state.year) continue;
        marks.push({ lon: f.x, lat: f.y, kind: 'fire', size: 7 + Math.min(9, Math.sqrt(f.p) * 2.4) });
      }
      if (state.small) for (const f of flames.rows) {
        if (!state.year || f.d.slice(0, 4) === state.year) marks.push({ lon: f.x, lat: f.y, kind: 'flame', title: brief(f.d) });
      }
      for (const z of ['highway', 'landfill', 'plant'] as const) marks.push({ lon: fires.zones[z][0], lat: fires.zones[z][1], kind: `label zone ${z}`, text: t.fires.zones[z] });
    }
    if (c === 'night') {
      const veil = (y: string) => ({ url: file(`layers/night-${y}.webp`), box: nights.box, blocks: true });
      first = { picture: picture(clearest), veil: veil(state.night[0]), tag: state.night[0] };
      second = { picture: picture(clearest), veil: veil(state.night[1]), tag: state.night[1] };
    }
    if (c === 'land') {
      first.veil = null;
      if (state.land.gained) areas.push({ shape: land.gained, kind: 'gained' });
      if (state.land.fresh) areas.push({ shape: land.new_land, kind: 'fresh' });
      if (state.land.lost) areas.push({ shape: land.lost, kind: 'lost' });
    }
    if (c === 'heat') first.veil = { url: file('layers/heat.webp') };
    if (c !== 'fires') for (const p of meta.places) marks.push({ lon: p.lon, lat: p.lat, kind: 'label', text: p[lang] });
    if (c === 'air') spots.spots.forEach((s, i) => marks.push({ lon: s.lon, lat: s.lat, kind: 'spot', text: String(i + 1), title: t.air.near(name(s.near)), onPick: () => fly(s.lon, s.lat, 4) }));
    for (const s of spots.nodes) marks.push({ lon: s.lon, lat: s.lat, kind: 'node', title: s.name || 'Atrigrid', onPick: () => tell(s.lon, s.lat) });
    if (told) marks.push({ lon: told[0], lat: told[1], kind: 'told' });
    view.show(first, second);
    view.areas(areas);
    view.pin(marks);
    strip.set(c === 'pictures' ? [...state.pair] : [state.one]);
    $('#time').hidden = c === 'night';
    document.body.dataset.chapter = c;
  }

  const fly = (lon: number, lat: number, zoom: number) => view.go(lon, lat, zoom);
  const home = () => {
    const map = $('#map');
    const wide = map.clientWidth > map.clientHeight * 1.3;
    view.go(35.838, wide ? 34.4385 : 34.4455, wide ? 1.06 : 1.25);
  };

  strip.onPick = (at) => {
    if (state.chapter === 'pictures') state.pair = at as [number, number];
    else state.one = at[0];
    draw();
    if (state.chapter === 'sea') today();
  };

  // ---- the words for each chapter ----

  const note = (s: string) => `<p class="note">${esc(s)}</p>`;
  const scale = (kind: string, [a, b]: string[]) => `<div class="scale" dir="ltr"><i class="${kind}"></i><span dir="auto">${esc(a)}</span><span dir="auto">${esc(b)}</span></div>`;
  const swatch = (kind: string, word: string) => `<span class="swatch ${kind}">${esc(word)}</span>`;

  const pages: Record<Chapter, () => string> = {
    pictures: () => {
      const w = t.pictures.list;
      const both = t.pictures.both(brief(pictures[spring2018].d), brief(pictures[spring].d));
      const moments = [['plume', w.plume, say(plumes[0].date)], ['smoke', w.smoke, say('2022-09-22')], ['strip', w.strip, both], ['cover', w.cover, both]];
      return `<h1>${esc(t.pictures.title)}</h1><p>${esc(t.pictures.text(pictures.length))}</p>
        <h2>${esc(t.pictures.moments)}</h2>
        <ul class="moments">${moments.map(([id, what, when]) => `<li><button type="button" data-moment="${id}"><b>${esc(what)}</b><span>${esc(when)}</span></button></li>`).join('')}</ul>`;
    },
    sea: () => {
      const top = plumes[0];
      const wet = sea.days.filter((d) => d.rain5 >= 10), dry = sea.days.filter((d) => d.rain5 < 1);
      const many = (list: typeof wet) => list.filter((d) => d.murky >= 20).length;
      const years = [...new Set(sea.days.map((d) => d.date.slice(0, 4)))];
      const shown = sea.days.filter((d) => d.murky >= 5);
      // Every looked-at day keeps its place, so the gaps between the bars are the clear days.
      const bars = sea.days.map((d) => {
        const y = d.date.slice(0, 4);
        return { id: d.date, label: '', parts: [{ value: d.brown, kind: 'brown' }, { value: Math.max(0, d.murky - d.brown), kind: 'murky' }], tip: t.sea.tip(brief(d.date), d.brown, d.murky - d.brown), y };
      });
      return `<h1>${esc(t.sea.title(top.brown, say(top.date)))}</h1><p>${esc(t.sea.text(top.brown / 0.714))}</p>
        <p class="today" id="today" aria-live="polite"></p>
        <figure><figcaption>${esc(t.sea.chart)}<span class="key">${swatch('brown', t.sea.brown)}${swatch('murky', t.sea.murky)}</span></figcaption>
        ${columns(bars, { pick: 'sea', gap: 0, height: 150 })}
        <div class="under" dir="ltr">${years.map((y) => `<span style="flex:${bars.filter((b) => b.y === y).length}">${bars.filter((b) => b.y === y).length / bars.length > 0.06 ? y.slice(2) : ''}</span>`).join('')}</div>
        <p class="hint">${esc(t.sea.rare)}</p></figure>
        <p>${esc(t.sea.rain(many(wet), wet.length, many(dry), dry.length))}</p>${note(t.sea.note)}
        ${table(t.table, [t.day, t.sea.brown, t.sea.murky], [...shown].reverse().map((d) => [brief(d.date), d.brown, Math.round((d.murky - d.brown) * 10) / 10]))}`;
    },
    fires: () => {
      const years = Object.keys(fires.days_by_year);
      const count = new Set(fires.rows.filter((f) => f.z === 'highway' && f.n).map((f) => f.d)).size;
      const most = Object.entries(fires.smoke.hoods).sort((a, b) => b[1] - a[1])[0];
      const top = Math.max(...years.flatMap((y) => (['highway', 'landfill', 'plant'] as Zone[]).map((z) => fires.days_by_year[y][z])));
      const small = (z: Zone) => `<h3>${esc(t.fires.zones[z])}</h3>${z === 'plant' ? `<p class="hint">${esc(t.fires.plant)}</p>` : ''}
        ${columns(years.map((y) => ({ id: y, label: `’${y.slice(2)}`, parts: [{ value: fires.days_by_year[y][z], kind: z === 'plant' ? 'quiet' : 'ember' }], tip: t.fires.tip(y, fires.days_by_year[y][z]) })), { height: 92, top: Math.ceil(top / 10) * 10, every: 2, pick: 'fires', chosen: state.year })}`;
      return `<h1>${esc(t.fires.title(count))}</h1><p>${esc(t.fires.text)}</p>
        <figure><figcaption>${esc(t.fires.chart)}</figcaption>
        <p class="filter"><span id="year">${esc(state.year ? t.fires.from(state.year) : t.fires.all)}</span>${state.year ? `<button type="button" data-pick="fires" data-id="">${esc(t.fires.all)}</button>` : ''}</p>
        ${small('highway')}${small('landfill')}${small('plant')}</figure>
        <p>${esc(t.fires.wind(fires.smoke.events, fires.smoke.to_sea, name(most[0]), most[1]))}</p>
        <label class="switch"><input type="checkbox" data-small ${state.small ? 'checked' : ''}><span><b>${esc(t.fires.small)}</b>${esc(t.fires.smallText(flames.rows.length))}</span></label>
        ${note(t.fires.note)}
        ${table(t.table, [t.year, t.fires.zones.highway, t.fires.zones.landfill, t.fires.zones.plant, t.fires.zones.other], years.map((y) => [y, ...(['highway', 'landfill', 'plant', 'other'] as Zone[]).map((z) => fires.days_by_year[y][z])]))}`;
    },
    night: () => {
      const m = nights.months;
      const low = m.reduce((a, b, i) => (b.light < m[a].light ? i : a), 0);
      const high = m.reduce((a, b, i) => (b.light > m[a].light ? i : a), 0);
      const choose = (side: 0 | 1, word: string) => `<label>${esc(word)}<select data-night="${side}">${nights.years.map((y) => `<option ${y === state.night[side] ? 'selected' : ''}>${y}</option>`).join('')}</select></label>`;
      const when = monthly;
      return `<h1>${esc(t.night.title(darkest[0], drop, brightest[0]))}</h1><p>${esc(t.night.text(lastYear, back))}</p>
        <div class="pair" dir="ltr">${choose(0, t.night.first)}${choose(1, t.night.second)}</div>
        ${scale('lights', t.night.scale)}
        <figure><figcaption>${esc(t.night.chart)}</figcaption>
        ${line(m.map((p) => ({ label: p.month, value: p.light, tip: t.night.tip(when(p.month), p.light) })), { top: 40 }, [{ i: high, text: when(m[high].month) }, { i: low, text: when(m[low].month), below: true }])}
        <p class="hint">${esc(t.night.unit)}</p></figure>${note(t.night.note)}
        ${table(t.table, [t.month, t.night.unit], [...m].reverse().map((p) => [when(p.month), p.light]))}`;
    },
    land: () => {
      const toggle = (id: 'lost' | 'gained' | 'fresh', word: string, text: string) =>
        `<label class="switch ${id}"><input type="checkbox" data-land="${id}" ${state.land[id] ? 'checked' : ''}><span><b>${esc(word)}</b>${esc(text)}</span></label>`;
      const years = Object.entries(land.share_by_year);
      return `<h1>${esc(t.land.title(land.lost_ha, land.from[0]))}</h1><p>${esc(t.land.text)}</p>
        ${toggle('lost', t.land.lost, t.land.lostSay(land.lost_ha))}${toggle('fresh', t.land.fresh, t.land.freshSay(land.new_land_ha, land.sea_from))}${toggle('gained', t.land.gained, t.land.gainedSay(land.gained_ha))}
        <figure><figcaption>${esc(t.land.chart)}</figcaption>
        ${columns(years.map(([y, v]) => ({ id: y, label: y, parts: [{ value: v, kind: 'leaf' }], tip: t.land.tip(y, v) })), { top: 60, ticks: [0, 20, 40, 60] })}</figure>${note(t.land.note)}
        ${table(t.table, [t.year, '%'], years)}`;
    },
    heat: () => {
      const rows = [...heat.hoods].sort((a, b) => b.delta - a.delta);
      const reach = Math.ceil(Math.max(...rows.map((r) => Math.abs(r.delta))) * 2) / 2;
      const [from, to] = [heat.years[0], heat.years[heat.years.length - 1]];
      return `<h1>${esc(t.heat.title(name(rows[0].id), name(rows[rows.length - 1].id)))}</h1><p>${esc(t.heat.text)}</p>
        ${scale('hot', t.heat.scale)}
        <figure><figcaption>${esc(t.heat.chart)}</figcaption>${sides(rows.map((r) => ({ id: r.id, name: name(r.id), value: r.delta, say: t.heat.tip(r.delta) })), reach)}</figure>
        ${note(t.heat.note(heat.pictures, `${from}–${to}`))}
        ${table(t.table, [t.place, '°C', `${t.heat.green}, %`], rows.map((r) => [name(r.id), r.delta, r.green]))}`;
    },
    air: () => `<h1>${esc(t.air.title)}</h1><p>${esc(t.air.text)}</p>
      <p class="today">${esc(spots.nodes.length ? t.air.some(spots.nodes.length) : t.air.none)}</p>
      <ol class="spots">${spots.spots.map((s, i) => `<li><button type="button" data-spot="${i}"><span class="top"><b>${esc(t.air.near(name(s.near)))}</b><span title="${esc(t.air.score)}">${s.score}</span></span>
        <span class="parts">${(['people', 'heat', 'bare', 'fires'] as const).map((k) => `<span><i style="--v:${s[k]}%"></i>${esc(t.air[k])}</span>`).join('')}</span></button></li>`).join('')}</ol>
      ${note(t.air.note)}<p><a class="go" href="https://atrigrid.com">${esc(t.air.visit)}</a></p>`,
  };

  function today() {
    const box = document.querySelector('#today');
    if (!box) return;
    const p = pictures[state.one];
    box.textContent = p.m >= 10 ? t.sea.here(say(p.d), p.m) : `${say(p.d)}: ${t.sea.none}`;
  }

  function write(keep = false) {
    const page = $('#page');
    const top = page.scrollTop;
    page.innerHTML = pages[state.chapter]() + downloads.line(state.chapter) + foot;
    page.scrollTop = keep ? top : 0;
    if (state.chapter === 'sea') today();
  }

  const foot = `<details class="how"><summary>${esc(t.how.title)}</summary><p>${esc(t.how.text)}</p><dl>${t.how.list.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl><p>${esc(t.how.made(say(meta.latest)))} <span dir="ltr">Contains modified Copernicus Sentinel data ${meta.first.slice(0, 4)}–${meta.latest.slice(0, 4)}.</span></p></details>
    <p class="by"><a href="https://tripolilabs.com${lang === 'ar' ? '/ar/' : ''}">${esc(t.how.by)}</a></p>`;

  function open(c: Chapter, moved = true) {
    stop();
    state.chapter = c;
    document.querySelectorAll<HTMLElement>('#tabs button').forEach((b) => {
      const on = b.dataset.open === c;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) b.parentElement!.scrollTo({ left: b.offsetLeft + b.offsetWidth / 2 - b.parentElement!.clientWidth / 2 });
    });
    $('#page').setAttribute('aria-labelledby', `tab-${c}`);
    if (c === 'sea') state.one = index(plumes[0].date) >= 0 ? index(plumes[0].date) : last;
    else if (c !== 'pictures') state.one = clearest;
    tell();
    write();
    draw();
    if (c === 'fires') fly(35.853, 34.4535, 2);
    else home();
    if (moved) {
      history.replaceState(null, '', c === 'pictures' ? location.pathname : `#${c}`);
      // On a phone the words are below the map, so a new chapter starts at its first line.
      // The map stays small and the chapter names stay under the thumb.
      const stage = $('#stage');
      const read = $('header').offsetHeight + stage.offsetHeight - parseFloat(getComputedStyle($('#tabs')).top);
      if (onPhone() && scrollY > read) scrollTo({ top: read });
    }
  }

  // ---- what we know about a place ----

  let told: [number, number] | null = null;
  const ground = new Image();
  let read: ((x: number, y: number) => Uint8ClampedArray) | null = null;
  ground.onload = () => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [ground.width, ground.height];
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(ground, 0, 0);
    read = (x, y) => pen.getImageData(x, y, 1, 1).data;
  };
  ground.src = file('layers/facts.png');

  const onPhone = () => getComputedStyle($('#stage')).position === 'sticky';

  /** Marks a place, and says what we know about it unless `quiet`. */
  function tell(lon?: number, lat?: number, quiet = false) {
    const card = $('#card');
    const had = !!told;
    told = lon === undefined || lat === undefined ? null : [lon, lat];
    card.hidden = !told || quiet;
    if (!told || !read) {
      if (had) draw();
      return;
    }
    const [x, y] = view.at(told[0], told[1]);
    const v = read(Math.floor(x / 3), Math.floor(y / 3));
    const close = `<button type="button" class="close" aria-label="${esc(t.spot.close)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
    if (!v[3]) card.innerHTML = `${close}<p>${esc(t.spot.sea)}</p>`;
    else {
      const here = told;
      const hot = new Set(fires.rows.filter((f) => f.n && metres([f.x, f.y], here) <= 1000).map((f) => f.d)).size;
      const link = `https://livingatlas.arcgis.com/wayback/#mapCenter=${here[0].toFixed(5)}%2C${here[1].toFixed(5)}%2C17&mode=explore`;
      card.innerHTML = `${close}<h2>${esc(t.spot.title(nearest(here[0], here[1])[lang]))}</h2>
        <dl><dt>${esc(t.spot.green)}</dt><dd>${v[0]}%</dd><dt>${esc(t.spot.heat)}</dt><dd>${esc(t.spot.heatSay((v[1] - 128) / 10))}</dd>
        <dt>${esc(t.spot.night)}</dt><dd>${esc(t.spot.nightSay(v[2]))}</dd><dt>${esc(t.spot.fires)}</dt><dd>${hot}</dd></dl>
        <a href="${link}" target="_blank" rel="noopener" title="${esc(t.spot.waybackNote)}">${esc(t.spot.wayback)}</a>`;
    }
    // On a phone the card covers half the map: it goes to the half without the finger.
    const [sky, gone] = [$('.sky').offsetHeight, Math.max(0, -$('#stage').getBoundingClientRect().top)];
    card.classList.toggle('high', onPhone() && view.height(told[1]) + gone / 2 > (sky + gone) / 2);
    draw();
  }
  view.onTap = (lon, lat) => tell(lon, lat);
  $('#card').addEventListener('click', (e) => {
    if ((e.target as Element).closest('.close')) {
      tell();
      $('#map').focus({ preventScroll: true });
    }
  });

  // ---- playing the ten years ----

  let playing = 0;
  const button = $('#play');
  function stop() {
    clearTimeout(playing);
    playing = 0;
    button.classList.remove('on');
    button.setAttribute('aria-label', t.play);
  }
  button.addEventListener('click', () => {
    if (playing) return stop();
    button.classList.add('on');
    button.setAttribute('aria-label', t.pause);
    // Only the clear pictures, so the city does not flicker behind clouds.
    const clear = pictures.flatMap((p, i) => (p.c <= 3 ? [i] : []));
    const which = state.chapter === 'pictures' ? 1 : 0;
    const now = which ? state.pair[1] : state.one;
    let at = clear.findIndex((i) => i > now);
    if (at < 0) at = 0;
    const step = async () => {
      const next = new Image();
      next.src = picture(clear[at]);
      await next.decode().catch(() => {});
      if (!playing) return;
      if (which) state.pair = [state.pair[0], clear[at]];
      else state.one = clear[at];
      draw();
      if (state.chapter === 'sea') today();
      at += 1;
      if (at >= clear.length) return stop();
      playing = window.setTimeout(step, 420);
    };
    playing = window.setTimeout(step, 0);
  });

  // ---- buttons ----

  const moments: Record<string, () => void> = {
    plume: () => { state.pair = [near(`${Number(plumes[0].date.slice(0, 4))}-08-15`, 1), Math.max(0, index(plumes[0].date))]; view.go(35.8335, 34.4415, 1.45); },
    smoke: () => { state.pair = [near('2022-08-15', 1), Math.max(0, index('2022-09-22'))]; view.go(35.8425, 34.4605, 5); },
    strip: () => { state.pair = [spring2018, spring]; view.go(35.8395, 34.462, 4.5); },
    cover: () => { state.pair = [spring2018, spring]; view.go(35.8375, 34.4565, 6); },
  };
  document.addEventListener('click', (e) => {
    if (e.timeStamp - touched < 700 && (e.target as Element).closest('.chart')) return; // the finger already chose, below
    const el = (e.target as Element).closest<HTMLElement>('[data-open],[data-moment],[data-pick],[data-fly],[data-spot],[data-zoom]');
    if (el) act(el);
  });
  function act(el: HTMLElement | SVGElement) {
    const d = el.dataset;
    if (d.open) open(d.open as Chapter);
    if (d.moment) { stop(); moments[d.moment](); draw(); }
    if (d.zoom) d.zoom === 'home' ? home() : view.zoom(d.zoom === 'in' ? 1.6 : 1 / 1.6);
    if (d.pick === 'sea') { const i = index(d.id!); state.one = i >= 0 ? i : near(d.id!, 100); draw(); today(); }
    if (d.pick === 'fires') { state.year = state.year === d.id ? '' : d.id!; write(true); draw(); }
    if (d.fly) { const p = meta.places.find((q) => q.id === d.fly)!; fly(p.lon, p.lat, 3.5); }
    if (d.spot) { const s = spots.spots[Number(d.spot)]; fly(s.lon, s.lat, 4); tell(s.lon, s.lat, onPhone()); }
  }
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    if ((e.key === 'Enter' || e.key === ' ') && el instanceof SVGElement && el.dataset.pick) { e.preventDefault(); act(el); }
    if (e.key === 'Escape' && told) tell();
    if (el.matches?.('#tabs button') && /^Arrow(Left|Right)$/.test(e.key)) {
      const step = (e.key === 'ArrowRight' ? 1 : -1) * (t.dir === 'rtl' ? -1 : 1);
      const to = CHAPTERS[(CHAPTERS.indexOf(state.chapter) + step + CHAPTERS.length) % CHAPTERS.length];
      open(to);
      $(`#tab-${to}`).focus();
    }
  });
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if ('small' in el.dataset) state.small = el.checked;
    else if (el.dataset.night) state.night[Number(el.dataset.night)] = el.value;
    else if (el.dataset.land) state.land[el.dataset.land as 'lost'] = el.checked;
    else return;
    draw();
  });

  // One note that follows the pointer over any chart.
  const tip = $('#tip');
  const over = (e: Event) => {
    if (e.timeStamp - touched < 700 && (e.target as Element).closest?.('.chart')) return;
    hint((e.target as Element).closest?.('[data-tip]') ?? null);
  };
  const hint = (el: Element | null) => {
    document.querySelectorAll('.chart .at').forEach((g) => g !== el && g.classList.remove('at'));
    tip.hidden = !el;
    if (!el) return;
    tip.textContent = el.getAttribute('data-tip');
    const box = el.getBoundingClientRect();
    const half = tip.offsetWidth / 2 + 6;
    tip.style.left = `${Math.min(innerWidth - half, Math.max(half, box.left + box.width / 2))}px`;
    tip.style.top = `${box.top - 6}px`;
  };
  // A finger is wider than a bar. It gets the tallest bar near it, and can slide along the chart.
  let touched = -1e4;
  const aim = (chart: Element, x: number) => {
    const bars = [...chart.querySelectorAll<SVGGElement>('[data-tip]')];
    const box = chart.getBoundingClientRect();
    const hit = bars[0]?.querySelector('.hit');
    if (!hit) return null;
    const [from, wide] = [Number(hit.getAttribute('x')), Number(hit.getAttribute('width'))];
    const at = Math.min(bars.length - 1, Math.max(0, Math.floor((((x - box.left) / box.width) * 360 - from) / wide)));
    const reach = wide < 8 ? Math.ceil(8 / wide) : 0;
    return bars.slice(Math.max(0, at - reach), at + reach + 1).reduce((a, b) => (Number(b.dataset.v ?? 0) > Number(a.dataset.v ?? 0) ? b : a), bars[at]);
  };
  const finger = (e: PointerEvent) => {
    const chart = e.pointerType === 'mouse' ? null : (e.target as Element).closest?.('.chart');
    if (!chart) return;
    touched = e.timeStamp;
    const el = aim(chart, e.clientX);
    if (e.type === 'pointerup' && el?.dataset.pick) act(el);
    else if (el) { el.classList.add('at'); hint(el); }
  };
  for (const kind of ['pointerdown', 'pointermove', 'pointerup'] as const) document.addEventListener(kind, finger);
  document.addEventListener('pointerover', over);
  document.addEventListener('focusin', over);
  addEventListener('scroll', () => { tip.hidden = true; }, { passive: true, capture: true });
  addEventListener('hashchange', () => { const c = location.hash.slice(1) as Chapter; if (CHAPTERS.includes(c)) open(c); });

  // On phones the map shrinks while you read, and stays centred. Browsers that can't do that in CSS get it here.
  if (!CSS.supports('animation-timeline: scroll()')) {
    const sink = () => $('#stage').style.setProperty('--off', `${Math.max(0, -$('#stage').getBoundingClientRect().top)}px`);
    addEventListener('scroll', sink, { passive: true });
  }

  const asked = location.hash.slice(1) as Chapter;
  open(CHAPTERS.includes(asked) ? asked : 'pictures', false);
  document.body.classList.add('loaded');
}

document.title = `${t.map2} | ${t.title}`;
$('#app').innerHTML = `
  <header>${brand()}<nav><a href="${links.home}">${esc(t.overview)}</a>${switcher('map/')}</nav></header>
  <section id="stage">
    <div class="sky"><div id="map" dir="ltr"></div>
    <div class="zooms"><button type="button" data-zoom="in" aria-label="${esc(t.closer)}"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" data-zoom="out" aria-label="${esc(t.further)}"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button><button type="button" data-zoom="home" aria-label="${esc(t.whole)}"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div>
    <aside id="card" hidden></aside></div>
    <div id="time"><button type="button" id="play" aria-label="${esc(t.play)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p" d="M8 5v14l11-7z"/><path class="s" d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button><div id="strip" dir="ltr"></div><p>${esc(t.strip)}</p></div>
  </section>
  <nav id="tabs" role="tablist" aria-label="${esc(t.about)}">${CHAPTERS.map((c) => `<button type="button" role="tab" id="tab-${c}" aria-controls="page" data-open="${c}">${esc(t.chapters[c])}</button>`).join('')}</nav>
  <main id="page" role="tabpanel" tabindex="-1"><p class="wait">${esc(t.loading)}</p></main>
  <div id="tip" hidden></div>`;
load().then(start).catch((error) => {
  console.error(error);
  $('#page').innerHTML = `<p class="wait">${esc(t.broken)}</p>`;
});
