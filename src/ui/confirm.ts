import { escapeHtml } from './theme';

export interface Question {
  title: string;
  /** Paragraphs under the title. */
  text: string[];
  /** The button that goes ahead, named after what it does. */
  yes: string;
  no?: string;
}

/**
 * Ask before doing something that can't simply be taken back. Never use the browser's own
 * `confirm()`: in the desktop app it returns a promise, which counts as "yes" without asking anyone.
 * The dialog sits outside the app's root, so a live update redrawing the page underneath leaves it alone.
 */
export function ask(q: Question): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal confirm';
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.innerHTML = `
      <h2 id="confirm-title" class="modal-title">${escapeHtml(q.title)}</h2>
      ${q.text.map((t) => `<p class="muted">${escapeHtml(t)}</p>`).join('')}
      <form method="dialog" class="confirm-buttons">
        <button class="btn" value="no">${escapeHtml(q.no ?? 'Cancel')}</button>
        <button class="btn primary" value="yes">${escapeHtml(q.yes)}</button>
      </form>`;
    // Keys pressed here are for the dialog, not the game's shortcuts.
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close('no'); // the backdrop
    });
    // Closed by a button, by Escape or by a tap outside: only "yes" goes ahead.
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
