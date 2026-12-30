// Ten years in one strip: a bar per picture, in the colour the sea had at the river mouth that day.
import type { Picture } from './data';

export class Strip {
  private bars = document.createElement('div');
  private grips: HTMLButtonElement[] = [];
  private at: number[] = [];
  onPick: (at: number[]) => void = () => {};

  constructor(private el: HTMLElement, private pictures: Picture[], private say: (d: string) => string, words: string[]) {
    this.bars.className = 'bars';
    this.bars.append(...pictures.map((p) => {
      const bar = document.createElement('i');
      if (p.s) bar.style.background = p.s;
      return bar;
    }));
    const years = document.createElement('div');
    years.className = 'years';
    years.setAttribute('aria-hidden', 'true');
    pictures.forEach((p, i) => {
      const y = p.d.slice(0, 4);
      if (i && pictures[i - 1].d.slice(0, 4) === y) return;
      const mark = document.createElement('span');
      mark.innerHTML = `<b>${y.slice(0, 2)}</b>${y.slice(2)}`;
      mark.style.left = `${(i / pictures.length) * 100}%`;
      // 2017 has only a few pictures, so on a phone its neighbour has no room
      const before = years.lastElementChild as HTMLElement | null;
      if (before && i / pictures.length - Number(before.dataset.at) < 0.05) mark.className = 'tight';
      mark.dataset.at = String(i / pictures.length);
      years.append(mark);
    });
    this.grips = words.map((word) => {
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'grip';
      grip.setAttribute('role', 'slider');
      grip.setAttribute('aria-label', word);
      grip.setAttribute('aria-valuemin', '0');
      grip.setAttribute('aria-valuemax', String(pictures.length - 1));
      const date = document.createElement('span');
      date.dir = 'auto';
      grip.append(date);
      return grip;
    });
    this.bars.append(...this.grips);
    el.append(this.bars, years);
    this.listen();
  }

  set(at: number[]) {
    this.at = at;
    this.el.classList.toggle('two', at.length > 1);
    this.grips.forEach((grip, i) => {
      grip.hidden = at[i] === undefined;
      if (grip.hidden) return;
      const share = (at[i] + 0.5) / this.pictures.length;
      grip.style.left = `${share * 100}%`;
      // The date leans inwards near the ends, and away from the other date.
      grip.style.setProperty('--lean', `${-share * 100}%`);
      grip.setAttribute('aria-valuenow', String(at[i]));
      grip.setAttribute('aria-valuetext', this.say(this.pictures[at[i]].d));
      grip.firstElementChild!.textContent = this.say(this.pictures[at[i]].d);
    });
    this.apart();
  }

  private apart() {
    if (this.at.length < 2) return;
    const [a, b] = this.grips.map((g) => g.firstElementChild as HTMLElement);
    [a, b].forEach((l) => l.style.removeProperty('margin-left'));
    const [first, second] = this.at[0] <= this.at[1] ? [a, b] : [b, a];
    const over = first.getBoundingClientRect().right + 6 - second.getBoundingClientRect().left;
    if (over <= 0) return;
    const box = this.el.getBoundingClientRect();
    const room = box.right - second.getBoundingClientRect().right;
    const push = Math.min(over, Math.max(0, room));
    second.style.marginLeft = `${push}px`;
    first.style.marginLeft = `${push - over}px`;
  }

  private listen() {
    const pick = (x: number, which: number) => {
      const box = this.bars.getBoundingClientRect();
      const i = Math.min(this.pictures.length - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * this.pictures.length)));
      if (this.at[which] === i) return;
      const at = [...this.at];
      at[which] = i;
      this.set(at);
      this.onPick(at);
    };
    this.bars.addEventListener('pointerdown', (e) => {
      const box = this.bars.getBoundingClientRect();
      const i = ((e.clientX - box.left) / box.width) * this.pictures.length;
      const which = this.at.length > 1 && Math.abs(this.at[1] - i) <= Math.abs(this.at[0] - i) ? 1 : 0;
      this.bars.setPointerCapture(e.pointerId);
      this.grips[which].focus({ preventScroll: true });
      pick(e.clientX, which);
      const move = (m: PointerEvent) => pick(m.clientX, which);
      this.bars.addEventListener('pointermove', move);
      this.bars.addEventListener('lostpointercapture', () => this.bars.removeEventListener('pointermove', move), { once: true });
      e.preventDefault();
    });
    this.grips.forEach((grip, which) => grip.addEventListener('keydown', (e) => {
      const last = this.pictures.length - 1;
      const to = { ArrowLeft: this.at[which] - 1, ArrowRight: this.at[which] + 1, PageDown: this.at[which] - 12, PageUp: this.at[which] + 12, Home: 0, End: last }[e.key];
      if (to === undefined) return;
      const at = [...this.at];
      at[which] = Math.min(last, Math.max(0, to));
      this.set(at);
      this.onPick(at);
      e.preventDefault();
    }));
    new ResizeObserver(() => this.apart()).observe(this.el);
  }
}
