import { esc, lang, t } from './common';
import { file } from './data';
import { ask, submit } from './form';
import { EMAIL, TELEGRAM } from './ways';

const words = t.alerts;
/** From the button in our email: proof that the address belongs to whoever pressed it. */
const token = new URLSearchParams(location.search).get('alerts');

const form = token
  ? `<form><p>${esc(words.last)}</p><button class="go">${esc(words.confirm)}</button><p role="status"></p></form>`
  : `<form>${ask(words.join)}<p role="status">${esc(words.note)}</p></form>`;

/** The part of the overview where people sign up. Empty as long as no channel works. */
export const signup = () => !TELEGRAM && !EMAIL ? '' : `
  <section class="alerts" id="alerts"><div><h2>${esc(words.title)}</h2><p>${esc(words.text)}</p></div>
    <div>${TELEGRAM ? `<p><a class="go" href="https://t.me/${TELEGRAM}">${esc(words.telegram)}</a></p>` : ''}${EMAIL ? form : ''}
      <p><a href="${file(`alerts/${lang}.xml`)}">${esc(words.feed)}</a></p></div></section>`;

export function listen() {
  if (token) document.querySelector('#alerts')?.scrollIntoView();
  submit(document.querySelector('.alerts form'), EMAIL, () => {
    if (token) history.replaceState(null, '', `${location.pathname}#alerts`);
    return token ? words.done : words.sent;
  }, token ? { token } : {});
}
