// The map: satellite pictures stacked on one another, moved with a finger, a mouse or the
// keyboard. Two sides can be shown at once, with a line to drag between them.
import type { Shape } from './data';
import { grid } from './geo';

export interface Side { picture?: string; veil?: Veil | null; tag?: string }
export interface Veil { url: string; box?: [number, number, number, number]; blocks?: boolean }
export interface Mark { lon: number; lat: number; kind: string; size?: number; text?: string; title?: string; onPick?: () => void }
export interface Area { shape: Shape; kind: string }

const SVG = 'http://www.w3.org/2000/svg';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class View {
  private world = document.createElement('div');
  private sides = [0, 1].map(() => {
    const el = document.createElement('div');
    el.className = 'side';
    return el;
  });
  private shown: Side[] = [{}, {}];
  private shapes = document.createElementNS(SVG, 'svg');
  private pins = document.createElement('div');
  /** Fires are drawn, not placed as elements: there are hundreds, and a phone must move them all at once. */
  private dots = document.createElement('canvas');
  private fires: { x: number; y: number; kind: string; r: number }[] = [];
  private handle = document.createElement('button');
  private tags = [0, 1].map(() => {
    const el = document.createElement('span');
    el.className = 'tag';
    el.dir = 'auto';
    return el;
  });
  private x = 0; private y = 0; private k = 1; private least = 1;
  private split = 0.5; private comparing = false;
  private marks: { el: HTMLElement; x: number; y: number; w?: number; h?: number }[] = [];
  private touches = new Map<number, { x: number; y: number }>();
  private travelled = 0;
  private start = { x: 0, y: 0 };
  private trail: { x: number; y: number; t: number }[] = [];
  private tap = 0;
  private tapped = 0;
  private busy = [false, false];
  private frame = 0;
  private flight = 0;
  private wanted: { lon: number; lat: number; k: number } | null = null;
  readonly at; private back; private path;
  onTap: (lon: number, lat: number) => void = () => {};

  constructor(private el: HTMLElement, bounds: number[], private size: [number, number], words: { map: string; handle: string }) {
    const [w, h] = size;
    ({ at: this.at, back: this.back, path: this.path } = grid(bounds, size));
    this.world.className = 'world';
    this.world.style.cssText = `width:${w}px;height:${h}px`;
    this.shapes.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.shapes.classList.add('shapes');
    this.world.append(...this.sides, this.shapes);
    this.pins.className = 'pins';
    this.dots.className = 'dots';
    this.handle.className = 'handle';
    this.handle.type = 'button';
    this.handle.setAttribute('role', 'slider');
    this.handle.setAttribute('aria-label', words.handle);
    this.handle.setAttribute('aria-valuemin', '0');
    this.handle.setAttribute('aria-valuemax', '100');
    this.handle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6 3 12l6 6M15 6l6 6-6 6"/></svg>';
    el.tabIndex = 0;
    el.setAttribute('role', 'application');
    el.setAttribute('aria-label', words.map);
    el.append(this.world, this.dots, this.pins, ...this.tags, this.handle);
    this.listen();
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
  }

  // ---- what is drawn ----

  /** Shows one side, or two with the line between them. */
  show(first: Side, second?: Side) {
    this.comparing = !!second;
    this.el.classList.toggle('comparing', this.comparing);
    [first, second].forEach((side, i) => {
      if (side) this.fill(i, side);
      this.tags[i].textContent = (second && side?.tag) || '';
    });
    this.draw();
  }

  private fill(i: number, side: Side) {
    const old = this.shown[i];
    this.shown[i] = side;
    if (side.picture !== old.picture && side.picture) this.load(i);
    if (side.veil?.url !== old.veil?.url) {
      const before = [...this.sides[i].querySelectorAll('.veil')];
      if (!side.veil) return before.forEach((v) => v.remove());
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.className = `veil${side.veil.blocks ? ' blocks' : ''}`;
      if (side.veil.box) {
        const [w, s, e, n] = side.veil.box;
        const [x0, y0] = this.at(w, n);
        const [x1, y1] = this.at(e, s);
        img.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
      }
      img.src = side.veil.url;
      img.decode().catch(() => {}).then(() => {
        before.forEach((v) => v.remove());
        if (this.shown[i].veil?.url === side.veil!.url) this.sides[i].append(img);
      });
    }
  }

  /** One picture at a time. Sliding over ten years then loads the few it can show, not every one it passes. */
  private load(i: number) {
    const url = this.shown[i].picture;
    if (this.busy[i] || !url) return;
    this.busy[i] = true;
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    img.className = 'picture';
    img.src = url;
    // The old picture stays until the new one is ready, so nothing flashes.
    img.decode().then(() => true, () => false).then((good) => {
      this.busy[i] = false;
      const still = this.shown[i].picture === url;
      if (good || still) {
        this.sides[i].querySelectorAll('.picture').forEach((p) => p.remove());
        this.sides[i].prepend(img);
        this.el.classList.add('ready');
      }
      if (!still) this.load(i);
    });
  }

  areas(list: Area[]) {
    this.shapes.replaceChildren(...list.map(({ shape, kind }) => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', this.path(shape));
      path.setAttribute('class', `shape ${kind}`);
      return path;
    }));
  }

  pin(list: Mark[]) {
    const drawn = (m: Mark) => m.kind === 'fire' || m.kind === 'flame';
    this.fires = list.filter(drawn).map((m) => { const [x, y] = this.at(m.lon, m.lat); return { x, y, kind: m.kind, r: (m.size ?? 9) / 2 }; });
    for (const kind of ['fire', 'flame']) this.dots.dataset[kind] = String(this.fires.filter((f) => f.kind === kind).length);
    this.marks = list.filter((m) => !drawn(m)).map((m) => {
      const el = document.createElement(m.onPick ? 'button' : 'span');
      el.className = `pin ${m.kind}`;
      if (m.text) el.textContent = m.text;
      if (m.title) {
        el.title = m.title;
        if (m.onPick) el.setAttribute('aria-label', m.title);
      }
      if (m.onPick) el.addEventListener('click', m.onPick);
      const [x, y] = this.at(m.lon, m.lat);
      return { el, x, y } as (typeof this.marks)[number];
    });
    this.pins.replaceChildren(...this.marks.map((m) => m.el));
    for (const m of this.marks) if (/label|spot/.test(m.el.className)) [m.w, m.h] = [m.el.offsetWidth + 6, m.el.offsetHeight];
    this.draw();
  }

  // ---- moving ----

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.el;
    if (!w || !h) return;
    const middle = this.back((w / 2 - this.x) / this.k, (h / 2 - this.y) / this.k);
    this.least = Math.max(w / this.size[0], h / this.size[1]);
    if (this.wanted) this.go(this.wanted.lon, this.wanted.lat, this.wanted.k, false);
    else this.go(middle[0], middle[1], this.k / this.least, false);
  }

  /** Brings a place to the middle. A zoom of 1 is the whole picture. */
  go(lon: number, lat: number, zoom: number, glide = true) {
    this.wanted = { lon, lat, k: zoom };
    cancelAnimationFrame(this.flight);
    const { clientWidth: w, clientHeight: h } = this.el;
    const k = clamp(this.least * zoom, this.least, this.least * 14);
    const [px, py] = this.at(lon, lat);
    if (!glide || matchMedia('(prefers-reduced-motion: reduce)').matches || !this.el.classList.contains('ready')) {
      this.set(w / 2 - px * k, h / 2 - py * k, k);
      return;
    }
    const from = { k: this.k, x: (w / 2 - this.x) / this.k, y: (h / 2 - this.y) / this.k };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      const e = 1 - (1 - t) ** 3;
      const kk = from.k * (k / from.k) ** e;
      // Follows the zoom, so the place travels in a straight line on the screen.
      const f = Math.abs(k - from.k) < 1e-3 ? e : (1 / from.k - 1 / kk) / (1 / from.k - 1 / k);
      const x = from.x + (px - from.x) * f;
      const y = from.y + (py - from.y) * f;
      this.set(w / 2 - x * kk, h / 2 - y * kk, kk);
      if (t < 1) this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }

  private set(x: number, y: number, k: number) {
    const { clientWidth: w, clientHeight: h } = this.el;
    this.k = k;
    this.x = clamp(x, w - this.size[0] * k, 0);
    this.y = clamp(y, h - this.size[1] * k, 0);
    this.draw();
  }

  /** How far down a latitude is on the map now, in pixels. */
  height(lat: number) { return this.y + this.at(0, lat)[1] * this.k; }

  zoom(by: number, cx = this.el.clientWidth / 2, cy = this.el.clientHeight / 2) {
    cancelAnimationFrame(this.flight);
    this.wanted = null;
    const k = clamp(this.k * by, this.least, this.least * 14);
    this.set(cx - ((cx - this.x) * k) / this.k, cy - ((cy - this.y) * k) / this.k, k);
  }

  private draw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const { clientWidth: w } = this.el;
      this.world.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.k})`;
      this.world.style.setProperty('--k', String(this.k));
      const cut = this.split * w;
      this.sides[1].style.clipPath = this.comparing ? `inset(0 0 0 ${Math.max(0, (cut - this.x) / this.k)}px)` : '';
      this.handle.style.left = `${cut}px`;
      this.handle.setAttribute('aria-valuenow', String(Math.round(this.split * 100)));
      this.el.style.setProperty('--near', String(clamp((this.k / this.least - 1) / 2, 0, 1)));
      for (const m of this.marks) m.el.style.transform = `translate(${this.x + m.x * this.k}px,${this.y + m.y * this.k}px)`;
      this.paint();
      // Names that would run into a number or an earlier name wait until there is room.
      const taken: number[][] = [];
      for (const m of [...this.marks].sort((a, b) => Number(!!a.el.classList.contains('label')) - Number(!!b.el.classList.contains('label')))) {
        if (!m.w || m.el.classList.contains('zone')) continue;
        const x = m.x * this.k - m.w / 2, y = m.y * this.k - m.h! / 2;
        const free = !taken.some(([a, b, c, d]) => x < a + c && a < x + m.w! && y < b + d && b < y + m.h!);
        m.el.classList.toggle('waits', !free && m.el.classList.contains('label'));
        if (free) taken.push([x, y, m.w, m.h!]);
      }
    });
  }

  private paint() {
    const pen = this.dots.getContext('2d')!;
    const { clientWidth: w, clientHeight: h } = this.el;
    const sharp = Math.min(3, devicePixelRatio || 1);
    if (this.dots.width !== Math.round(w * sharp) || this.dots.height !== Math.round(h * sharp)) [this.dots.width, this.dots.height] = [Math.round(w * sharp), Math.round(h * sharp)];
    else pen.clearRect(0, 0, this.dots.width, this.dots.height);
    if (!this.fires.length) return;
    for (const f of this.fires) {
      const x = this.x + f.x * this.k, y = this.y + f.y * this.k;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const stamp = this.stamp(f.kind, f.r, sharp);
      pen.drawImage(stamp, Math.round(x * sharp - stamp.width / 2), Math.round(y * sharp - stamp.height / 2));
    }
  }

  private stamps = new Map<string, HTMLCanvasElement>();
  /** Each size of dot is drawn once and then copied, which is much less work. */
  private stamp(kind: string, r: number, sharp: number) {
    const id = `${kind} ${r} ${sharp}`;
    const known = this.stamps.get(id);
    if (known) return known;
    const el = document.createElement('canvas');
    el.width = el.height = Math.ceil((r * 2 + 4) * sharp);
    const pen = el.getContext('2d')!;
    pen.scale(sharp, sharp);
    const c = el.width / sharp / 2;
    if (kind === 'fire') {
      pen.arc(c, c, r, 0, 7);
      pen.fillStyle = 'rgb(255 92 40 / 0.42)';
      pen.fill();
      pen.strokeStyle = 'rgb(255 214 170 / 0.55)';
    } else {
      pen.rect(c - 3.5, c - 3.5, 7, 7);
      pen.lineWidth = 2;
      pen.strokeStyle = '#ffe08a';
    }
    pen.stroke();
    this.stamps.set(id, el);
    return el;
  }

  /** After a flick the map glides on and slows down, as people expect on a phone. */
  private glide() {
    const now = performance.now();
    const old = this.trail.find((p) => now - p.t < 90);
    const end = this.trail[this.trail.length - 1];
    if (!old || end.t - old.t < 8 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let [vx, vy] = [(end.x - old.x) / (end.t - old.t), (end.y - old.y) / (end.t - old.t)];
    let last = now;
    const step = (t: number) => {
      const dt = Math.min(40, Math.max(0, t - last));
      last = t;
      this.set(this.x + vx * dt, this.y + vy * dt, this.k);
      const slow = Math.exp(-dt / 260);
      [vx, vy] = [vx * slow, vy * slow];
      if (Math.hypot(vx, vy) > 0.02) this.flight = requestAnimationFrame(step);
    };
    if (Math.hypot(vx, vy) > 0.15) this.flight = requestAnimationFrame(step);
  }

  private listen() {
    const el = this.el;
    // a finger is never as still as a mouse
    const slack = (e: PointerEvent) => (e.pointerType === 'mouse' ? 4 : 11);
    const place = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    el.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('button, a')) return;
      el.setPointerCapture(e.pointerId);
      this.touches.set(e.pointerId, place(e));
      if (this.touches.size === 1) [this.travelled, this.start, this.trail] = [0, place(e), []];
      cancelAnimationFrame(this.flight);
      el.classList.add('held');
    });
    el.addEventListener('pointermove', (e) => {
      const before = this.touches.get(e.pointerId);
      if (!before) return;
      const now = place(e);
      if (this.touches.size === 1) {
        this.travelled = Math.max(this.travelled, Math.hypot(now.x - this.start.x, now.y - this.start.y));
        if (this.travelled < slack(e)) return void this.touches.set(e.pointerId, now);
        this.wanted = null;
        this.trail.push({ ...now, t: performance.now() });
        if (this.trail.length > 12) this.trail.shift();
        this.set(this.x + now.x - before.x, this.y + now.y - before.y, this.k);
      } else {
        const other = [...this.touches].find(([id]) => id !== e.pointerId)![1];
        const by = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
        this.zoom(by, (now.x + other.x) / 2, (now.y + other.y) / 2);
        this.set(this.x + (now.x - before.x) / 2, this.y + (now.y - before.y) / 2, this.k);
        [this.travelled, this.trail] = [99, []];
      }
      this.touches.set(e.pointerId, now);
    });
    const lift = (e: PointerEvent) => {
      if (!this.touches.delete(e.pointerId)) return;
      if (!this.touches.size) el.classList.remove('held');
      if (e.type !== 'pointerup' || this.touches.size) return;
      if (this.travelled >= slack(e)) return this.glide();
      const { x, y } = place(e);
      const tell = () => this.onTap(...this.back((x - this.x) / this.k, (y - this.y) / this.k));
      if (e.pointerType === 'mouse') return tell();
      // Two quick taps zoom in. One tap waits a moment, to see if a second one follows.
      clearTimeout(this.tap);
      if (e.timeStamp - this.tapped < 300) {
        this.tapped = 0;
        const to = this.back((x - this.x) / this.k, (y - this.y) / this.k);
        this.go(...to, (this.k / this.least) * 2);
      } else {
        this.tapped = e.timeStamp;
        this.tap = window.setTimeout(tell, 230);
      }
    };
    el.addEventListener('pointerup', lift);
    el.addEventListener('pointercancel', lift);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - box.left, e.clientY - box.top);
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const move: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
      if (move[e.key]) this.set(this.x + move[e.key][0], this.y + move[e.key][1], this.k);
      else if (e.key === '+' || e.key === '=') this.zoom(1.4);
      else if (e.key === '-') this.zoom(1 / 1.4);
      else return;
      this.wanted = null;
      e.preventDefault();
    });
    this.handle.addEventListener('pointerdown', (e) => {
      this.handle.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        this.split = clamp((m.clientX - el.getBoundingClientRect().left) / el.clientWidth, 0.03, 0.97);
        this.draw();
      };
      this.handle.addEventListener('pointermove', move);
      this.handle.addEventListener('lostpointercapture', () => this.handle.removeEventListener('pointermove', move), { once: true });
    });
    this.handle.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: -0.04, ArrowRight: 0.04 }[e.key];
      if (!by) return;
      this.split = clamp(this.split + by, 0.03, 0.97);
      this.draw();
      e.preventDefault();
    });
  }
}
