// Small charts, drawn as plain SVG. Every chart can also be read as a table.
export interface Bar { label: string; parts: { value: number; kind: string }[]; tip: string; id: string }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const nice = (top: number) => {
  const p = 10 ** Math.floor(Math.log10(top || 1));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((v) => v >= top)!;
};

interface Options { height?: number; top?: number; every?: number; unit?: string; ticks?: number[]; pick?: string; chosen?: string; gap?: number }

/** Columns standing on one line. `pick` makes them buttons that report their id. */
export function columns(bars: Bar[], { height = 132, top, every = 1, ticks, pick, chosen, gap = 2 }: Options = {}) {
  const W = 360, left = 30, foot = 20, head = 8;
  const max = top ?? nice(Math.max(...bars.map((b) => b.parts.reduce((s, p) => s + p.value, 0))));
  const step = (W - left) / bars.length;
  const width = Math.min(24, Math.max(1.6, step - gap));
  const y = (v: number) => head + (1 - v / max) * (height - foot - head);
  const lines = (ticks ?? [0, max / 2, max]).map((v) => `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join('');
  const body = bars.map((b, i) => {
    const x = left + i * step + (step - width) / 2;
    let base = 0;
    const live = b.parts.filter((p) => p.value > 0);
    const marks = live.map((p, n) => {
      const y1 = y(base), y0 = y((base += p.value));
      const r = n === live.length - 1 ? Math.min(3, width / 2, y1 - y0) : 0;
      return `<path class="${p.kind}" d="M${x},${y1}V${y0 + r}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}V${y1}Z"/>`;
    }).join('');
    const word = i % every === 0 ? `<text x="${x + width / 2}" y="${height - 5}" text-anchor="middle">${esc(b.label)}</text>` : '';
    return `<g data-tip="${esc(b.tip)}" data-v="${base}" ${pick ? `data-pick="${pick}" data-id="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.tip)}" aria-pressed="${b.id === chosen}"` : ''}>`
      + `<rect class="hit" x="${left + i * step}" y="0" width="${step}" height="${height - foot + 2}"/>${marks}${word}</g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${height}" direction="ltr">${`<g class="axis">${lines}</g>`}${body}</svg>`;
}

/** One line over time, with its high and low points named. */
export function line(points: { label: string; value: number; tip: string }[], { height = 150, top, unit = '' }: Options, named: { i: number; text: string; below?: boolean }[]) {
  const W = 360, left = 30, foot = 20, head = 22;
  const max = top ?? nice(Math.max(...points.map((p) => p.value)));
  const x = (i: number) => left + 4 + (i / (points.length - 1)) * (W - left - 8);
  const y = (v: number) => head + (1 - v / max) * (height - foot - head);
  const lines = [0, max / 2, max].map((v) => `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}${unit}</text>`).join('');
  let last = '';
  const years = points.map((p, i) => {
    const year = p.label.slice(0, 4);
    if (year === last) return '';
    last = year;
    return Number(year) % 2 ? '' : `<text x="${x(i)}" y="${height - 5}">${year}</text>`;
  }).join('');
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const step = (W - left - 8) / (points.length - 1);
  const hits = points.map((p, i) => `<g data-tip="${esc(p.tip)}"><rect class="hit" x="${x(i) - step / 2}" y="0" width="${step}" height="${height - foot}"/><line class="cross" x1="${x(i)}" x2="${x(i)}" y1="${head}" y2="${y(0)}"/><circle class="dot" cx="${x(i)}" cy="${y(p.value)}" r="4"/></g>`).join('');
  const names = named.map(({ i, text, below }) => {
    const cx = x(i);
    const side = cx > W - 60 ? 'end' : cx < 80 ? 'start' : 'middle';
    return `<circle class="dot on" cx="${cx}" cy="${y(points[i].value)}" r="4"/><text class="name" x="${cx}" y="${y(points[i].value) + (below ? 17 : -9)}" text-anchor="${side}">${esc(text)}</text>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${height}" direction="ltr"><g class="axis">${lines}${years}</g><path class="run" d="${path}"/>${hits}${names}</svg>`;
}

/** Rows to either side of a middle line. */
export function sides(rows: { id: string; name: string; value: number; say: string }[], reach: number) {
  return `<ul class="sides">${rows.map((r) => {
    const w = (Math.abs(r.value) / reach) * 50;
    return `<li><button type="button" data-fly="${r.id}"><span>${esc(r.name)}</span><span class="track" dir="ltr"><i class="${r.value < 0 ? 'cool' : 'warm'}" style="width:${w}%;${r.value < 0 ? 'right' : 'left'}:50%"></i></span><b dir="ltr">${esc(r.say)}</b></button></li>`;
  }).join('')}</ul>`;
}

export const table = (word: string, head: string[], rows: (string | number)[][]) =>
  `<details class="table"><summary>${esc(word)}</summary><div><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(String(c))}</td>` : `<th scope="row">${esc(String(c))}</th>`)).join('')}</tr>`).join('')}</tbody></table></div></details>`;
