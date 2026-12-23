// Sheets and dialogs as history layers (SPEC §23.4): the Android back button closes the sheet first, never the page.
// Opening pushes one history entry with the same URL; closing by a button takes it back again.

let seq = 0;
/** @type {Promise<void>|null} resolves when the browser has removed the entry of a closed layer */
let settling = null;

/** Waits until closed layers are gone from the history (router.navigate uses it). */
export const layersSettled = () => settling ?? Promise.resolve();
export const layersBusy = () => settling != null;

/** Is a sheet or dialog open? */
export const layerOpen = () => typeof document !== 'undefined' && !!document.querySelector('dialog[open]');

/**
 * Show a <dialog> as a layer. `after(…)` runs once it is closed and the history is clean again.
 * @param {HTMLDialogElement} dlg @param {() => void} [after]
 */
export function showLayer(dlg, after) {
  const id = `layer-${Date.now().toString(36)}-${++seq}`;
  const opener = document.activeElement;
  const mine = () => history.state?.layer === id;
  let popped = false;
  const onPop = () => {
    if (!dlg.open || mine()) return;
    // a sheet on top of this one closed: its own entry went away, this one is on top again (handled by mine())
    popped = true;
    dlg.close();
  };
  // links inside the sheet take the place of the layer entry, so „back“ leads to the page below
  dlg.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || !mine()) return;
    e.preventDefault();
    const url = a.getAttribute('href');
    popped = true;
    dlg.close();
    if (location.hash === url) { history.replaceState(null, '', url); window.dispatchEvent(new HashChangeEvent('hashchange')); }
    else location.replace(url);
  });
  dlg.addEventListener('close', () => {
    window.removeEventListener('popstate', onPop);
    dlg.remove();
    const done = () => {
      if (opener instanceof HTMLElement && opener.isConnected && !layerOpen()) opener.focus({ preventScroll: true });
      after?.();
    };
    if (popped || !mine()) { done(); return; }
    const p = new Promise((resolve) => {
      const fin = () => { window.removeEventListener('popstate', fin); clearTimeout(t); resolve(); };
      const t = setTimeout(fin, 400);
      window.addEventListener('popstate', fin);
      history.back();
    });
    settling = p;
    p.then(() => { if (settling === p) settling = null; done(); });
  });
  history.pushState({ layer: id }, '');
  window.addEventListener('popstate', onPop);
  dlg.showModal();
}
