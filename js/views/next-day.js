// Folgetag-Check – see docs/SPEC.md §4.2 step 6, §5.1 (WP-Session-flow).
// Next-day check-in for ALL done sessions of the most recent training day without `nextDay` (strength +
// rowing on the same day are answered by one check, H.pendingNextDay / applyNextDayGroup) → finalizeWithNextDay
// (final light), updated recommendations (accept/dismiss), +XP.nextDayCheckIn, encouraging message.
// v2: rowing (cardio) sessions get the same knee check; post-op sessions also ask redness + fever
// and show „Arzt kontaktieren“ prominently when the final light says so (SPEC §12.10).
import { html, raw, render as paint } from '../render.js';
import { LIGHT_LABELS, worst } from '../logic/traffic-light.js';
import { formatDE } from '../util/date.js';
import { confetti } from '../components/celebrate.js';
import { shapeSvg } from '../components/shapes.js';
import * as H from './session-helpers.js';
import { pageHeader, badgeTile } from './ui.js';

export const title = 'Folgetag-Check';

const MESSAGES = {
  green: { title: 'Top erholt!', text: 'Dein Knie hat das Training gut weggesteckt. Genau so baut man Belastbarkeit auf.' },
  yellow: { title: 'Gut, dass du hinhörst.', text: 'Stufe halten und sauber weitertrainieren – Qualität vor Quantität.' },
  red: { title: 'Danke für deine Ehrlichkeit.', text: 'Nächstes Mal etwas leichter – so geht es sicher voran. Rückschritte gehören dazu.' },
  stop: { title: 'Bitte abklären lassen.', text: 'Lass das Knie ärztlich oder physiotherapeutisch anschauen. Oberkörper-Training bleibt möglich – du entscheidest.' },
  doctor: { title: 'Bitte Arzt kontaktieren.', text: 'In der Entlastungsphase sind das Warnzeichen. Bitte melde dich heute noch bei deinem Arzt bzw. in der Klinik – bei hohem Fieber oder starken Beschwerden sofort.' },
};

const FLAGS = [['nightPain', 'Nachtschmerz'], ['locking', 'Knie blockiert oder hakt'], ['givingWay', 'Knie knickt weg oder gibt nach']];
const POSTOP_FLAGS = [['redness', 'Rötung oder Überwärmung am Knie'], ['fever', 'Fieber (über 38 °C)']];

/** Empty answers; sessions after the operation also ask for redness and fever. */
export const emptyDraft = (postOp = false) => ({
  pain: null, swelling: 0, stiffness: 0, nightPain: false, locking: false, givingWay: false, ...H.withPostOpFlags({}, postOp),
});

const seg = (name, labels, value, label) => html`<div class="segmented" role="radiogroup" aria-label="${label}">
  ${labels.map((l, i) => html`<label><input type="radio" name="${name}" value="${i}" ${i === value ? 'checked' : ''}><span>${l}</span></label>`)}</div>`;

/** The question itself, used on Heute and on #/folgetag: pain grid, swelling, everything else behind one line. */
export function nextDayFields(draft, { postOp = false, open = false } = {}) {
  const check = ([key, label]) => html`<label class="check-row"><input type="checkbox" data-f="${key}" ${draft[key] ? 'checked' : ''}><span>${label}</span></label>`;
  const more = open || draft.stiffness > 0 || FLAGS.some(([k]) => draft[k]);
  return html`<div class="nd">
    <pt-pain-scale label="Schmerz heute" ${draft.pain != null ? html`value="${draft.pain}"` : ''}></pt-pain-scale>
    <div class="nd-field"><span class="nd-label">Schwellung</span>${seg('nd-swelling', H.SWELLING_LABELS, draft.swelling, 'Schwellung')}</div>
    ${postOp ? html`<div class="nd-flags">${POSTOP_FLAGS.map(check)}</div>` : ''}
    <details class="fold" ${more ? 'open' : ''}><summary>Steif, blockiert oder nachts wach?</summary>
      <div class="nd-field"><span class="nd-label">Steifigkeit</span>${seg('nd-stiffness', H.SWELLING_LABELS, draft.stiffness, 'Steifigkeit')}</div>
      <div class="nd-flags">${FLAGS.map(check)}</div></details></div>`;
}

/** Takes one change event into the draft. @returns {boolean} true when the field belongs to the question */
export function readNextDayField(t, draft, e) {
  if (t.tagName === 'PT-PAIN-SCALE') draft.pain = e.detail?.value ?? t.value;
  else if (t.name === 'nd-swelling') draft.swelling = Number(t.value);
  else if (t.name === 'nd-stiffness') draft.stiffness = Number(t.value);
  else if (t.dataset?.f) draft[t.dataset.f] = t.checked;
  else return false;
  return true;
}

/** Stores the answer for all units of that day. @returns {ReturnType<typeof H.applyNextDayGroup>} */
export function saveNextDay(store, pending, draft, content) {
  const group = pending.sessions?.length ? pending.sessions : [pending.session];
  const out = H.applyNextDayGroup(store.get(), group.map((x) => x.id), { ...draft }, content);
  if (out) store.update(() => out.data);
  return out;
}

/** Title and text for the result. */
export function nextDayMessage(out) {
  const { traffic, reasons } = out.result;
  return traffic === 'stop' && H.needsDoctor(reasons) ? MESSAGES.doctor : MESSAGES[traffic];
}

/** @param {HTMLElement} root @param {import('../types.js').ViewContext} ctx */
export function render(root, { store, content, navigate }) {
  H.ensureStyles();
  let draft = emptyDraft();
  let draftFor = null; // session id the draft belongs to (post-op flags are added per session)
  let actions = {};
  let resultFor = null; // session ids after submit

  const onClick = (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.('[data-act]');
    if (!b || !root.contains(b)) return;
    actions[b.dataset.act]?.(b);
  };
  const onChange = (e) => { readNextDayField(/** @type {any} */ (e.target), draft, e); };
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);

  const header = () => pageHeader({ title: 'Folgetag-Check', back: '#/heute', backLabel: 'Zurück zu Heute' });

  function drawForm() {
    const p = H.pendingNextDay(store.getSessions(), new Date());
    if (!p) {
      document.body.classList.remove('has-cta');
      paint(root, html`${header()}
        <div class="empty"><h2 class="empty__title">Alles erledigt</h2>
          <p class="empty__text">Gerade ist kein Folgetag-Check offen. Am Tag nach dem nächsten Training fragt Heute kurz nach.</p>
          <a class="btn btn--strong" href="#/heute">Zu Heute</a></div>`);
      actions = {};
      return;
    }
    const s = p.session;
    const group = p.sessions?.length ? p.sessions : [s];
    const postOp = group.some((x) => !!x.postOp);
    if (draftFor !== s.id) { draftFor = s.id; draft = emptyDraft(postOp); }
    const titles = group.map((x) => H.sessionTitle(x, content, store.getState()).title);
    const phase = content.phases.find((x) => x.id === s.phaseId);
    const day = formatDE(H.sessionDay(s));
    const dueTime = new Date(p.dueAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const prov = group.map((x) => x.traffic?.provisional).filter(Boolean).reduce((a, b) => (a ? worst(a, b) : b), null);
    const prePain = group.find((x) => typeof x.pre?.pain === 'number')?.pre?.pain ?? 0;
    paint(root, html`${header()}
      <p class="hd-why">${titles.join(' und ')}, ${day}. Vor dem Training war der Schmerz ${prePain} von 10.</p>
      ${prov ? html`<p class="nd-light">Vorläufig <span class="traffic traffic--${prov}">${LIGHT_LABELS[prov]}</span></p>` : ''}
      ${p.due ? '' : html`<p class="nd-early">Am aussagekräftigsten ist die Antwort am Morgen danach, ab ${dueTime} Uhr. Eintragen geht trotzdem.</p>`}
      ${nextDayFields(draft, { postOp, open: true })}
      ${postOp && phase?.redFlagNote ? html`<p class="hd-warn"><span aria-hidden="true">${raw(shapeSvg('stop', 26))}</span><span>${phase.redFlagNote}</span></p>` : ''}
      <div class="sticky-cta"><button type="button" class="btn btn--primary btn--block btn--session" data-act="submit">Speichern</button></div>`);
    document.body.classList.add('has-cta');
    actions = {
      submit: () => {
        if (draft.pain == null) {
          root.querySelector('pt-pain-scale')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          H.toast('Bitte zuerst den Schmerz wählen.', { kind: 'accent' });
          return;
        }
        const out = saveNextDay(store, p, draft, content);
        if (!out) return;
        resultFor = group.map((x) => x.id);
        drawResult(out);
        window.scrollTo(0, 0);
      },
    };
  }

  function drawResult(out) {
    const list = (resultFor || []).map((id) => store.getSessions().find((x) => x.id === id)).filter(Boolean);
    const s = list[list.length - 1];
    if (!s) return drawForm();
    const light = list.map((x) => x.traffic?.final).filter(Boolean).reduce((a, b) => (a ? worst(a, b) : b), null) ?? out?.result?.traffic ?? 'green';
    const reasons = [...new Set(list.flatMap((x) => x.traffic?.reasons || []))];
    const doctor = light === 'stop' && H.needsDoctor(reasons);
    const multi = list.length > 1;
    const recsOf = (x) => html`<div class="stack stack--sm" data-recs-for="${x.id}">${multi ? html`<p class="field__label mb-0">${H.sessionTitle(x, content, store.getState()).title}</p>` : ''}${H.recCardsHtml(x, content)}</div>`;
    const m = doctor ? MESSAGES.doctor : MESSAGES[light];
    const badges = (out?.badges || []).map((id) => content.badges.find((b) => b.id === id)).filter(Boolean);
    const recs = list.some((x) => H.visibleRecommendations(x).length);
    paint(root, html`${header()}
      <section class="nd-result${doctor ? ' is-doctor' : ''}" ${doctor ? raw('role="alert"') : ''}>
        <span class="traffic traffic--${light} traffic--lg">${LIGHT_LABELS[light]}</span>
        <h2>${m.title}</h2><p>${m.text}</p>
        ${out ? html`<p class="muted">+${out.xpGained} Punkte</p>` : ''}
      </section>
      <section class="card"><h3 class="card__title">Begründung</h3><ul class="ses-reasons mb-0">${reasons.map((r) => html`<li>${r}</li>`)}</ul></section>
      ${badges.length ? html`<section class="card"><h3 class="card__title">Neue Abzeichen</h3><ul class="badge-grid">${badges.map((b) => badgeTile(b, { hint: 'heute' }))}</ul></section>` : ''}
      ${recs ? html`<h2 class="section-title">Vorschläge</h2>` : ''}
      <div data-slot="recs">${list.map(recsOf)}</div>
      <div class="sticky-cta"><button type="button" class="btn btn--primary btn--block btn--session" data-act="home">Zu Heute</button></div>`);
    document.body.classList.add('has-cta');
    const decide = (b, accept) => {
      const i = Number(b.dataset.i);
      const sid = b.closest('[data-recs-for]')?.dataset.recsFor || s.id;
      const d = H.decideRecommendation(store.get(), sid, i, accept);
      store.update(() => d);
      const fresh = store.getSessions().find((x) => x.id === sid);
      const box = root.querySelector(`[data-recs-for="${CSS.escape(sid)}"]`);
      if (box && fresh) box.outerHTML = String(recsOf(fresh));
      if (accept && fresh?.recommendations?.[i]?.action !== 'consult') H.toast('Übernommen');
    };
    actions = {
      home: () => navigate('/heute'),
      'rec-accept': (b) => decide(b, true),
      'rec-dismiss': (b) => decide(b, false),
    };
    if (out && light === 'green') setTimeout(() => confetti({ particles: 90 }), 250);
    if (out && badges.length) H.toast(`Neues Abzeichen: ${badges[0].name}`, { kind: 'gold', ms: 3200 });
  }

  drawForm();
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    document.body.classList.remove('has-cta');
  };
}
