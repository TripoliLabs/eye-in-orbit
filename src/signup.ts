import { esc, lang, t } from './common';
import { file } from './data';
import { EMAIL, TELEGRAM } from './ways';

const words = t.alerts;
/** From the button in our email: proof that the address belongs to whoever pressed it. */
const token = new URLSearchParams(location.search).get('alerts');

const form = token
  ? `<form><p>${esc(words.last)}</p><button class="go">${esc(words.confirm)}</button><p role="status"></p></form>`
  : `<form><div class="ask"><input type="email" name="email" required maxlength="254" autocomplete="email" dir="ltr" placeholder="name@example.com" aria-label="${esc(words.email)}"><button class="go">${esc(words.join)}</button></div>
      <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><p role="status">${esc(words.note)}</p></form>`;

/** The part of the overview where people sign up. Empty as long as no channel works. */
export const signup = () => !TELEGRAM && !EMAIL ? '' : `
  <section class="alerts" id="alerts"><div><h2>${esc(words.title)}</h2><p>${esc(words.text)}</p></div>
    <div>${TELEGRAM ? `<p><a class="go" href="https://t.me/${TELEGRAM}">${esc(words.telegram)}</a></p>` : ''}${EMAIL ? form : ''}
      <p><a href="${file(`alerts/${lang}.xml`)}">${esc(words.feed)}</a></p></div></section>`;

export function listen() {
  const el = document.querySelector<HTMLFormElement>('.alerts form');
  if (token) document.querySelector('#alerts')?.scrollIntoView();
  el?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const [button, status] = [el.querySelector('button')!, el.querySelector('[role=status]')!];
    button.disabled = true;
    let error = '';
    try {
      const answer = await fetch(EMAIL, { method: 'POST', body: JSON.stringify(token ? { token } : { ...Object.fromEntries(new FormData(el)), lang }) });
      if (!answer.ok) error = (await answer.json()).error || 'failed';
    } catch { error = 'failed'; }
    button.disabled = false;
    status.textContent = error ? words.errors[error] ?? words.errors.failed : token ? words.done : words.sent;
    el.classList.toggle('wrong', !!error);
    if (error) return;
    el.querySelectorAll('button, .ask, p:not([role])').forEach((x) => x.remove());
    if (token) history.replaceState(null, '', `${location.pathname}#alerts`);
  });
}
