import { esc, lang, t } from './common';

/** The email box and its button. The second box is for machines: people don't see it. */
export const ask = (button: string) =>
  `<div class="ask"><input type="email" name="email" required maxlength="254" autocomplete="email" dir="ltr" placeholder="name@example.com" aria-label="${esc(t.alerts.email)}"><button class="go">${esc(button)}</button></div>
      <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">`;

/** Sends a form without leaving the page. `done` gives the words to show once it has arrived. */
export function submit(form: HTMLFormElement | null, url: string, done: () => string, more: Record<string, string> = {}) {
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const [button, status] = [form.querySelector('button')!, form.querySelector('[role=status]')!];
    button.disabled = true;
    let error = '';
    try {
      const answer = await fetch(url, { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), lang, ...more }) });
      if (!answer.ok) error = (await answer.json()).error || 'failed';
    } catch { error = 'failed'; }
    button.disabled = false;
    form.classList.toggle('wrong', !!error);
    status.textContent = error ? t.alerts.errors[error] ?? t.alerts.errors.failed : done();
    if (!error) form.querySelectorAll('button, .ask, label, p:not([role])').forEach((x) => x.remove());
  });
}
