// Sun Dispatch v1 front end. No framework, no external requests.
const app = document.getElementById('app');
let META = null;

// ---------- helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const fmtInt = (n) => (n === null || n === undefined || n === '' ? '–' : Number(n).toLocaleString());
const fmtPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };
const telLink = (p) => (p ? h('a', { href: `tel:${String(p).replace(/[^0-9+]/g, '')}`, class: 'nowrap' }, fmtPhone(p)) : '–');
const fmtUsd = (n) => (n ? '$' + Number(n).toLocaleString() : null);
const titleCase = (s) => (s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const fmtDate = (d) => {
  if (!d) return '–';
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};
const today = () => new Date().toISOString().slice(0, 10);

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || 'loads';
  const [pathPart, qs] = raw.split('?');
  const [tab, ...rest] = pathPart.split('/');
  return { tab, args: rest.map(decodeURIComponent), params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function setHash(tab, params = {}, replace = true) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
  const next = '#' + tab + (qs ? '?' + qs : '');
  if (replace) history.replaceState(null, '', next); else location.hash = next;
}

function stateOptions(selected, { blank = 'Any state' } = {}) {
  const opts = [h('option', { value: '' }, blank)];
  const states = META?.states?.length ? META.states.map(([s]) => s) : [];
  for (const s of states) opts.push(h('option', { value: s, selected: s === selected }, s));
  return opts;
}
function select(name, options, value, attrs = {}) {
  return h('select', { name, id: attrs.id || `f-${name}`, ...attrs },
    options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(value ?? '') }, label)));
}
function field(label, control, hint) {
  return h('label', {}, h('span', {}, label, hint ? h('span', { class: 'hint' }, ` ${hint}`) : null), control);
}
function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.checked) out[el.name] = el.value; }
    else if (el.value.trim() !== '') out[el.name] = el.value.trim();
  }
  return out;
}
function showErrors(form, errors = {}) {
  form.querySelectorAll('.field-error').forEach((e) => e.remove());
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  let first = null;
  for (const [name, msg] of Object.entries(errors)) {
    const el = form.elements[name];
    if (!el) continue;
    el.setAttribute('aria-invalid', 'true');
    const id = `err-${name}`;
    el.setAttribute('aria-describedby', id);
    el.closest('label')?.append(h('span', { class: 'field-error', id }, msg));
    first ||= el;
  }
  first?.focus();
}
function liveClearErrors(form) {
  form.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid') === 'true') {
      e.target.removeAttribute('aria-invalid');
      e.target.closest('label')?.querySelector('.field-error')?.remove();
    }
  });
}
function notice(kind, ...content) { return h('div', { class: `notice ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, ...content); }
function skeleton(n = 4) { return h('div', { 'aria-busy': 'true', 'aria-label': 'Loading' }, Array.from({ length: n }, () => h('div', { class: 'skeleton' }))); }
function authBadge(a) { return h('span', { class: `badge ${a.level}`, title: a.detail }, a.label); }
async function withBusy(btn, label, fn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = label;
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
}
function censusMissing() {
  return h('div', { class: 'card empty' }, h('h2', {}, 'The carrier database is not built yet'),
    h('p', {}, 'Run these two commands in the project folder, then reload this page:'),
    h('p', {}, h('span', { class: 'code' }, 'npm run fetch-data'), ' then ', h('span', { class: 'code' }, 'npm run build-db')));
}

// ---------- views ----------
const views = {};

// Driver view: browse loads
views.loads = async ({ params }) => {
  const form = h('form', { class: 'card grid', role: 'search', 'aria-label': 'Filter loads' },
    field('Pickup state', h('select', { name: 'originState', id: 'f-originState' }, stateOptions(params.originState))),
    field('Pickup city', h('input', { name: 'originCity', value: params.originCity || '', autocomplete: 'off' })),
    field('Delivery state', h('select', { name: 'destState', id: 'f-destState' }, stateOptions(params.destState))),
    field('Equipment', select('equipment', [['', 'Any equipment'], ...META.equipment.map((e) => [e, e])], params.equipment)),
    field('Pickup from', h('input', { type: 'date', name: 'pickupFrom', value: params.pickupFrom || '' })),
    field('Minimum pay ($)', h('input', { type: 'number', name: 'minRate', min: 0, step: 50, value: params.minRate || '' })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'verifiedOnly', value: '1', checked: params.verifiedOnly === '1' }), 'Verified posters only'),
    h('div', { class: 'row' }, h('button', { class: 'btn-primary', type: 'submit' }, 'Find loads'),
      h('button', { class: 'btn-secondary', type: 'reset' }, 'Clear')));
  const list = h('div', { class: 'loads', 'aria-live': 'polite' });
  async function run() {
    const f = formData(form);
    setHash('loads', f);
    list.replaceChildren(skeleton(3));
    try {
      const data = await api('/api/loads?' + new URLSearchParams(f));
      const errs = data.errors.map((e) => notice('error', `Load source "${e.source}" is unavailable: ${e.error}`));
      if (!data.results.length) {
        list.replaceChildren(...errs, h('div', { class: 'card empty' }, h('h2', {}, 'No open loads match'),
          h('p', {}, Object.keys(f).length ? 'Widen the filters, or check back soon.' : 'No loads have been posted yet.'),
          h('a', { class: 'btn btn-primary', href: '#post' }, 'Post a load')));
        return;
      }
      list.replaceChildren(...errs, h('p', { class: 'muted small' }, `${data.results.length} open load${data.results.length === 1 ? '' : 's'}`),
        ...data.results.map(loadCard));
    } catch (e) { list.replaceChildren(notice('error', `Could not load the board: ${e.message}`)); }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  form.addEventListener('reset', () => setTimeout(run, 0));
  app.replaceChildren(
    h('h1', {}, 'Find loads'),
    h('p', { class: 'lede' }, 'Loads posted directly by brokers, owners and shippers. Call the poster to book, or send your details so they can call you. No booking fees.'),
    form, list);
  run();
};

function loadCard(l) {
  const p = l.poster;
  return h('article', { class: 'load', 'aria-label': `Load ${l.id}` },
    h('div', {},
      h('div', { class: 'lane' }, `${titleCase(l.origin.city)}, ${l.origin.state} → ${titleCase(l.dest.city)}, ${l.dest.state}`),
      h('div', { class: 'meta' },
        h('span', {}, `Pickup ${fmtDate(l.pickupDate)}`),
        l.deliveryDate ? h('span', {}, `Deliver ${fmtDate(l.deliveryDate)}`) : null,
        h('span', {}, l.equipment + (l.fullPartial === 'partial' ? ' (partial)' : '')),
        l.weightLbs ? h('span', {}, `${fmtInt(l.weightLbs)} lb`) : null,
        l.lengthFt ? h('span', {}, `${l.lengthFt} ft`) : null,
        l.miles ? h('span', {}, `${fmtInt(l.miles)} mi`) : null,
        l.commodity ? h('span', {}, l.commodity) : null),
      l.notes ? h('p', { class: 'small' }, l.notes) : null),
    h('div', { class: 'price' },
      h('strong', {}, fmtUsd(l.rateUsd) || 'Call for rate'),
      l.ratePerMile ? h('span', { class: 'muted small' }, `$${l.ratePerMile.toFixed(2)}/mi`) : null),
    h('div', { class: 'actions' },
      h('span', {}, h('strong', {}, p.company || p.name), ' ', h('span', { class: 'muted small' }, `(${p.role})`)),
      p.verified ? h('span', { class: 'badge ok', title: 'USDOT/MC is active in the FMCSA census' }, 'Verified ' + (p.mc || `USDOT ${p.dot}`))
        : h('span', { class: 'badge neutral', title: 'No active USDOT/MC matched' }, 'Unverified'),
      p.dot ? h('a', { href: `#company/${p.dot}`, class: 'small' }, 'Check authority') : null,
      h('span', { class: 'muted small' }, `Posted ${l.postedAt.slice(0, 10)}`),
      h('span', { class: 'spacer' }),
      h('a', { class: 'btn btn-secondary', href: `tel:${p.phone.replace(/[^0-9+]/g, '')}` }, `Call ${p.phone}`),
      h('button', { class: 'btn-primary', type: 'button', onclick: () => interestDialog(l) }, 'Send my details')));
}

function interestDialog(l) {
  const form = h('form', { method: 'dialog', novalidate: true },
    h('div', { class: 'dlg-body' },
      h('h2', {}, `Request load #${l.id}`),
      h('p', { class: 'muted small' }, `${titleCase(l.origin.city)}, ${l.origin.state} → ${titleCase(l.dest.city)}, ${l.dest.state}. The poster sees your name and phone and calls you back.`),
      h('div', { class: 'grid wide' },
        field('Your name', h('input', { name: 'driverName', required: true, autocomplete: 'name' })),
        field('Phone', h('input', { name: 'driverPhone', required: true, type: 'tel', autocomplete: 'tel' })),
        field('USDOT', h('input', { name: 'driverDot', inputmode: 'numeric' }), '(optional)'),
        field('MC', h('input', { name: 'driverMc' }), '(optional)'),
        field('Where is your truck now?', h('input', { name: 'truckLocation' }), '(optional)')),
      field('Message', h('textarea', { name: 'message', maxlength: 500 }), '(optional)')),
    h('div', { class: 'dlg-actions' },
      h('button', { class: 'btn-secondary', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn-primary', type: 'submit' }, 'Send details')));
  const dlg = h('dialog', { 'aria-label': `Request load ${l.id}` }, form);
  liveClearErrors(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    await withBusy(btn, 'Sending…', async () => {
      try {
        const r = await api(`/api/loads/${l.id}/interest`, { method: 'POST', body: formData(form) });
        form.replaceChildren(h('div', { class: 'dlg-body' },
          notice('success', 'Sent. The poster can now see your details and call you.'),
          r.verification?.verified ? h('p', {}, 'Your authority checked out as active.') : h('p', { class: 'muted small' }, 'Tip: add your USDOT or MC so posters see a Verified badge next to your name.')),
          h('div', { class: 'dlg-actions' }, h('button', { class: 'btn-primary', type: 'button', onclick: () => dlg.close() }, 'Done')));
      } catch (err) {
        if (err.data?.errors) showErrors(form, err.data.errors);
        else form.querySelector('.dlg-body').prepend(notice('error', err.message));
      }
    });
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Post a load
views.post = async () => {
  const draftKey = 'sd-post-draft';
  const draft = JSON.parse(localStorage.getItem(draftKey) || '{}');
  const d = (k, fallback = '') => draft[k] ?? fallback;
  const form = h('form', { novalidate: true },
    h('section', { class: 'card' }, h('h2', {}, 'About you'),
      h('div', { class: 'grid wide' },
        field('I am a', select('posterRole', [['broker', 'Broker'], ['owner', 'Truck owner / carrier'], ['shipper', 'Shipper']], d('posterRole', 'broker'))),
        field('Your name', h('input', { name: 'posterName', autocomplete: 'name', value: d('posterName') })),
        field('Company', h('input', { name: 'posterCompany', autocomplete: 'organization', value: d('posterCompany') }), '(optional)'),
        field('Phone for drivers', h('input', { name: 'posterPhone', type: 'tel', autocomplete: 'tel', value: d('posterPhone') })),
        field('MC number', h('input', { name: 'posterMc', placeholder: 'MC-123456', value: d('posterMc') }), '(required for brokers)'),
        field('USDOT number', h('input', { name: 'posterDot', inputmode: 'numeric', value: d('posterDot') }), '(optional)'))),
    h('section', { class: 'card' }, h('h2', {}, 'The load'),
      h('div', { class: 'grid wide' },
        field('Pickup city', h('input', { name: 'originCity' })),
        field('Pickup state', h('select', { name: 'originState', id: 'p-originState' }, stateOptions('', { blank: 'Choose state' }))),
        field('Pickup ZIP', h('input', { name: 'originZip', inputmode: 'numeric' }), '(optional)'),
        field('Delivery city', h('input', { name: 'destCity' })),
        field('Delivery state', h('select', { name: 'destState', id: 'p-destState' }, stateOptions('', { blank: 'Choose state' }))),
        field('Delivery ZIP', h('input', { name: 'destZip', inputmode: 'numeric' }), '(optional)'),
        field('Pickup date', h('input', { type: 'date', name: 'pickupDate', min: today(), value: today() })),
        field('Delivery date', h('input', { type: 'date', name: 'deliveryDate', min: today() }), '(optional)'),
        field('Equipment', select('equipment', META.equipment.map((e) => [e, e]), 'Dry Van')),
        field('Full or partial', select('fullPartial', [['full', 'Full truckload'], ['partial', 'Partial / LTL']], 'full')),
        field('Weight (lb)', h('input', { type: 'number', name: 'weightLbs', min: 1, max: 200000 }), '(optional)'),
        field('Length (ft)', h('input', { type: 'number', name: 'lengthFt', min: 1, max: 100 }), '(optional)'),
        field('Miles', h('input', { type: 'number', name: 'miles', min: 1, max: 6000 }), '(optional)'),
        field('Pay ($, all-in)', h('input', { type: 'number', name: 'rateUsd', min: 1, step: 25 }), '(optional)'),
        field('Commodity', h('input', { name: 'commodity' }), '(optional)')),
      field('Notes for drivers', h('textarea', { name: 'notes', maxlength: 1000, placeholder: 'Appointment times, tarps, lumper, detention…' }), '(optional)')),
    h('div', { class: 'row' }, h('button', { class: 'btn-primary', type: 'submit' }, 'Post load')));
  liveClearErrors(form);
  form.addEventListener('input', () => {
    const f = formData(form);
    localStorage.setItem(draftKey, JSON.stringify(Object.fromEntries(['posterRole', 'posterName', 'posterCompany', 'posterPhone', 'posterMc', 'posterDot'].map((k) => [k, f[k] || '']))));
  });
  const out = h('div', { 'aria-live': 'polite' });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    out.replaceChildren();
    await withBusy(form.querySelector('button[type=submit]'), 'Posting…', async () => {
      try {
        const r = await api('/api/loads', { method: 'POST', body: formData(form) });
        const codes = JSON.parse(localStorage.getItem('sd-manage') || '{}');
        codes[r.load.id] = r.manageToken; localStorage.setItem('sd-manage', JSON.stringify(codes));
        app.replaceChildren(h('h1', {}, `Load #${r.load.id} is live on the board`),
          notice('success', 'Drivers can see it now on Find loads.'),
          r.verification.verified ? notice('success', `Verified: ${r.verification.name} (${r.verification.mc || 'USDOT ' + r.verification.dot}) is active in the FMCSA census. Your load shows a Verified badge.`)
            : notice('', 'Your USDOT/MC did not match an active record, so the load shows as Unverified. Drivers trust verified posts more.'),
          h('div', { class: 'card' }, h('h2', {}, 'Save your manage code'),
            h('p', {}, 'You need this code to see which drivers asked for the load and to mark it covered. This browser remembers it, but write it down too.'),
            h('p', {}, h('span', { class: 'code' }, r.manageToken)),
            h('div', { class: 'row' }, h('a', { class: 'btn btn-primary', href: `#manage/${r.load.id}` }, 'Manage this load'),
              h('a', { class: 'btn btn-secondary', href: '#post', onclick: () => setTimeout(() => views.post(), 0) }, 'Post another load'))),
          loadCard(r.load));
      } catch (err) {
        if (err.data?.errors) showErrors(form, err.data.errors);
        else out.replaceChildren(notice('error', `Could not post the load: ${err.message}`));
      }
    });
  });
  app.replaceChildren(h('h1', {}, 'Post a load'),
    h('p', { class: 'lede' }, 'Free during preview. Your load goes straight to drivers. We check your MC/USDOT against the FMCSA census and show a Verified badge when it is active.'),
    out, form);
};

// Manage a posted load
views.manage = async ({ args }) => {
  const id = args[0];
  const codes = JSON.parse(localStorage.getItem('sd-manage') || '{}');
  const form = h('form', { class: 'card row' },
    field('Load number', h('input', { name: 'id', value: id || '', inputmode: 'numeric', required: true })),
    field('Manage code', h('input', { name: 'token', value: (id && codes[id]) || '', required: true })),
    h('button', { class: 'btn-primary', type: 'submit' }, 'Open load'));
  const out = h('div', { 'aria-live': 'polite' });
  async function open(loadId, token) {
    out.replaceChildren(skeleton(3));
    try {
      const r = await api(`/api/loads/${loadId}/manage`, { headers: { 'X-Manage-Token': token } });
      codes[loadId] = token; localStorage.setItem('sd-manage', JSON.stringify(codes));
      const setStatus = async (status) => {
        await api(`/api/loads/${loadId}/status`, { method: 'POST', headers: { 'X-Manage-Token': token }, body: { status } });
        open(loadId, token);
      };
      out.replaceChildren(
        h('div', { class: 'results-head' }, h('h2', {}, `Load #${r.load.id}: `, h('span', { class: `badge ${r.load.status === 'open' ? 'ok' : 'neutral'}` }, r.load.status)),
          h('div', { class: 'row' },
            r.load.status !== 'covered' ? h('button', { class: 'btn-secondary', onclick: () => setStatus('covered') }, 'Mark covered') : null,
            r.load.status !== 'open' ? h('button', { class: 'btn-secondary', onclick: () => setStatus('open') }, 'Reopen') : null,
            r.load.status === 'open' ? h('button', { class: 'btn-danger', onclick: () => { if (confirm(`Cancel load #${r.load.id}? Drivers will no longer see it.`)) setStatus('cancelled'); } }, `Cancel load #${r.load.id}`) : null)),
        loadCard(r.load),
        h('h2', {}, `Drivers who asked (${r.interest.length})`),
        r.interest.length ? h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ['When', 'Driver', 'Phone', 'Authority', 'Truck at', 'Message'].map((t) => h('th', {}, t)))),
          h('tbody', {}, r.interest.map((i) => h('tr', {},
            h('td', {}, i.at), h('td', {}, i.name), h('td', {}, h('a', { href: `tel:${i.phone.replace(/[^0-9+]/g, '')}` }, i.phone)),
            h('td', {}, i.verified ? h('span', { class: 'badge ok' }, 'Verified ' + (i.mc || 'USDOT ' + i.dot)) : h('span', { class: 'badge neutral' }, i.mc || i.dot || 'Not given'),
              i.dot ? [' ', h('a', { href: `#company/${i.dot}`, class: 'small' }, 'Details')] : null),
            h('td', {}, i.truckLocation || '–'), h('td', {}, i.message || '–'))))))
          : h('div', { class: 'card empty' }, h('p', {}, 'No drivers have asked yet. Interested drivers appear here with their phone number.')));
    } catch (e) { out.replaceChildren(notice('error', e.message)); }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const f = formData(form); history.replaceState(null, '', `#manage/${f.id}`); open(f.id, f.token); });
  app.replaceChildren(h('h1', {}, 'Manage a load'), h('p', { class: 'lede' }, 'See which drivers asked for your load and mark it covered when it is booked.'), form, out);
  if (id && codes[id]) open(id, codes[id]);
};

// Authority lookup
views.lookup = async ({ args }) => {
  const input = h('input', { name: 'q', id: 'lookup-q', value: args[0] || '', placeholder: 'USDOT 1234567 or MC-123456', autocomplete: 'off', 'aria-label': 'USDOT or MC number' });
  const form = h('form', { class: 'lookup-bar', role: 'search' }, input, h('button', { class: 'btn-primary', type: 'submit' }, 'Check authority'));
  const out = h('div', { 'aria-live': 'polite' });
  async function run(q) {
    if (!q) return;
    history.replaceState(null, '', `#lookup/${encodeURIComponent(q)}`);
    out.replaceChildren(skeleton(4));
    try {
      const r = await api('/api/lookup?q=' + encodeURIComponent(q));
      if (!r.matches.length) {
        out.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, `Nothing found for "${q}"`),
          h('p', {}, 'Check the number. A bare number is tried as both a USDOT and an MC number.')));
        return;
      }
      out.replaceChildren(...r.matches.map((c) => companyCard(c, { matchedOn: c.matchedOn })));
    } catch (e) { out.replaceChildren(notice('error', e.message)); }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); run(input.value.trim()); });
  app.replaceChildren(h('h1', {}, 'Check a carrier or broker'),
    h('p', { class: 'lede' }, 'Look up any USDOT or MC number in the FMCSA census: who they are, whether their USDOT and docket are active, fleet size and contact details.'),
    h('div', { class: 'card' }, form), out);
  if (META.census) input.focus(); else out.replaceChildren(censusMissing());
  if (args[0]) run(args[0]);
};

function companyCard(c, { matchedOn } = {}) {
  const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value ?? '–'));
  return h('article', { class: 'card' },
    h('div', { class: 'results-head' },
      h('div', {}, h('h2', {}, c.name || '(no name)'), c.dba ? h('div', { class: 'muted' }, `DBA ${c.dba}`) : null),
      matchedOn ? h('span', { class: 'badge neutral' }, `Matched on ${matchedOn}`) : null),
    h('div', { class: `verdict ${c.authority.level}` },
      h('div', {}, h('strong', {}, c.authority.label), h('span', {}, c.authority.detail))),
    h('dl', { class: 'facts' },
      fact('USDOT', c.dot), fact('MC / docket', c.dockets?.length ? c.dockets.map((d) => `${d.docket} (${d.status})`).join(', ') : 'None on file'),
      fact('USDOT status', c.usdotStatus), fact('Type', c.types?.join(', ') || '–'),
      fact('Operation', c.operation), fact('Power units', fmtInt(c.powerUnits)), fact('Drivers', fmtInt(c.drivers)),
      fact('Phone', telLink(c.phone)),
      fact('Officers', c.officers?.join(', ') || '–'), fact('Address', c.address), fact('Mailing address', c.mailing || '–'),
      fact('Hazmat', c.hazmat ? 'Yes' : 'No'), fact('Safety rating', c.safetyRating ? `${c.safetyRating} (${c.safetyRatingDate})` : 'Not rated'),
      fact('Registered', c.added), fact('Last MCS-150 update', c.mcs150Date),
      fact('Cargo', c.cargo?.length ? c.cargo.join(', ') : '–')),
    h('p', { class: 'small muted' }, 'Census data does not include insurance on file. ',
      h('a', { href: c.saferUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open the FMCSA SAFER snapshot'), ' to confirm before you tender freight.'));
}

views.company = async ({ args }) => {
  app.replaceChildren(skeleton(6));
  if (!META.census) { app.replaceChildren(censusMissing()); return; }
  try {
    const c = await api('/api/companies/' + encodeURIComponent(args[0]));
    app.replaceChildren(h('p', {}, h('button', { class: 'btn-secondary', type: 'button', onclick: () => history.back() }, '← Back')), companyCard(c));
  } catch (e) { app.replaceChildren(notice('error', e.message)); }
};

// Shared directory filter form (used by Directory and Leads)
function directoryFilters(params, { leads = false } = {}) {
  const cityList = h('datalist', { id: 'city-list' });
  const stateSel = h('select', { name: 'state', id: 'f-state' }, stateOptions(params.state));
  const cityInput = h('input', { name: 'city', list: 'city-list', value: params.city || '', autocomplete: 'off', disabled: !params.state });
  let cityTimer;
  async function loadCities() {
    if (!stateSel.value) return;
    const rows = await api(`/api/cities?state=${stateSel.value}&prefix=${encodeURIComponent(cityInput.value)}`).catch(() => []);
    cityList.replaceChildren(...rows.map((r) => h('option', { value: r.city }, `${fmtInt(r.n)} active`)));
  }
  stateSel.addEventListener('change', () => { cityInput.disabled = !stateSel.value; if (!stateSel.value) cityInput.value = ''; loadCities(); });
  cityInput.addEventListener('input', () => { clearTimeout(cityTimer); cityTimer = setTimeout(loadCities, 200); });
  if (params.state) loadCities();
  return h('form', { class: 'card grid', role: 'search', 'aria-label': 'Filter companies' },
    field('Name', h('input', { name: 'q', value: params.q || '', placeholder: 'Company name' })),
    field('State', stateSel),
    field('City', cityInput, params.state ? null : '(pick a state)'), cityList,
    field('Type', select('type', [['', 'Carriers and brokers'], ['carrier', 'Carriers'], ['carrier-only', 'Carriers (not brokers)'], ['broker', 'Brokers']], params.type)),
    field('USDOT status', select('status', [['active', 'Active'], ['inactive', 'Inactive'], ['any', 'Any']], params.status || 'active')),
    field('Authority (MC docket)', select('authority', [['', 'Any'], ['active', 'Active docket'], ['inactive', 'Inactive docket'], ['none', 'No docket']], params.authority)),
    field('Operation', select('operation', [['', 'Any'], ['interstate', 'Interstate'], ['intrastate', 'Intrastate']], params.operation)),
    field('Fleet size (power units)', select('fleet', [['', 'Any size'], ...META.fleetBuckets.map((b) => [b, b + (b === '1' ? ' truck' : ' trucks')])], params.fleet)),
    field('Hauls', select('cargo', [['', 'Any cargo'], ...META.cargo.map((c) => [c.key, c.label])], params.cargo)),
    field('Registered since', h('input', { type: 'date', name: 'addedSince', value: params.addedSince || '' })),
    field('Sort by', select('sort', [['fleet', 'Largest fleet'], ['newest', 'Newest registration'], ['name', 'Name A–Z']], params.sort || (leads ? 'newest' : 'fleet'))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'hasPhone', value: '1', checked: params.hasPhone === '1' }), 'Has phone'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'hazmat', value: '1', checked: params.hazmat === '1' }), 'Hazmat'),
    h('div', { class: 'row' }, h('button', { class: 'btn-primary', type: 'submit' }, leads ? 'Build list' : 'Search'),
      h('a', { class: 'btn btn-secondary', href: leads ? '#leads' : '#search', onclick: () => setTimeout(route, 0) }, 'Clear')));
}

function resultsTable(results) {
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Company'), h('th', {}, 'USDOT'), h('th', {}, 'MC'), h('th', {}, 'Type'),
      h('th', {}, 'Authority'), h('th', {}, 'Location'), h('th', { class: 'num' }, 'Trucks'), h('th', {}, 'Phone'), h('th', {}, 'Registered'))),
    h('tbody', {}, results.map((c) => h('tr', { class: 'clickable', onclick: (e) => { if (e.target.tagName !== 'A') location.hash = `#company/${c.dot}`; } },
      h('td', {}, h('a', { href: `#company/${c.dot}` }, c.name || '(no name)'), c.dba ? h('div', { class: 'muted small' }, c.dba) : null),
      h('td', { class: 'nowrap' }, c.dot), h('td', { class: 'nowrap' }, c.mc || '–'), h('td', {}, c.types.join(', ') || '–'),
      h('td', {}, authBadge(c.authority)), h('td', {}, [titleCase(c.city), c.state].filter(Boolean).join(', ')),
      h('td', { class: 'num' }, fmtInt(c.powerUnits)), h('td', {}, telLink(c.phone)),
      h('td', { class: 'nowrap' }, c.added || '–'))))));
}

async function runDirectory(form, out, tab, extra = () => null) {
  const f = formData(form);
  const page = Number(parseHash().params.page) || 1;
  setHash(tab, { ...f, page: page > 1 ? page : '' });
  out.replaceChildren(skeleton(6));
  try {
    const r = await api('/api/search?' + new URLSearchParams({ ...f, page }));
    if (!r.results.length) {
      out.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, 'No companies match these filters'), h('p', {}, 'Try a wider fleet size, another city, or USDOT status "Any".')));
      return;
    }
    const pages = Math.ceil(r.total / r.limit);
    const go = (p) => { setHash(tab, { ...f, page: p }); runDirectory(form, out, tab, extra); window.scrollTo(0, 0); };
    out.replaceChildren(
      h('div', { class: 'results-head' }, h('strong', {}, `${fmtInt(r.total)}${r.totalCapped ? '+' : ''} companies`), extra(f, r)),
      resultsTable(r.results),
      h('div', { class: 'pager' },
        h('button', { class: 'btn-secondary', disabled: page <= 1, onclick: () => go(page - 1) }, '← Previous'),
        h('span', { class: 'muted small' }, `Page ${page} of ${fmtInt(pages)}${r.totalCapped ? '+' : ''}`),
        h('button', { class: 'btn-secondary', disabled: page >= pages, onclick: () => go(page + 1) }, 'Next →')));
  } catch (e) { out.replaceChildren(notice('error', `Search failed: ${e.message}`)); }
}

views.search = async ({ params }) => {
  if (!META.census) { app.replaceChildren(h('h1', {}, 'Carrier and broker directory'), censusMissing()); return; }
  const form = directoryFilters(params);
  const out = h('div', { 'aria-live': 'polite' });
  form.addEventListener('submit', (e) => { e.preventDefault(); setHash('search', { ...formData(form) }); runDirectory(form, out, 'search'); });
  app.replaceChildren(h('h1', {}, 'Carrier and broker directory'),
    h('p', { class: 'lede' }, `Search ${fmtInt(META.census.active)} active USDOT registrations from the FMCSA census by state, city, type, fleet size and authority status.`),
    form, out);
  runDirectory(form, out, 'search');
};

// Leads
const LEAD_PRESETS = [
  { name: 'New authorities, last 90 days', why: 'Fresh carriers need loads and a dispatcher.', f: () => ({ type: 'carrier', authority: 'active', addedSince: new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), hasPhone: '1', sort: 'newest' }) },
  { name: 'Owner-operators (1 truck)', why: 'The biggest group of drivers looking for loads.', f: () => ({ type: 'carrier-only', authority: 'active', fleet: '1', hasPhone: '1', operation: 'interstate' }) },
  { name: 'Small fleets (2–10 trucks)', why: 'Growing fleets that buy dispatch and lead services.', f: () => ({ type: 'carrier-only', authority: 'active', fleet: '2-5', hasPhone: '1' }) },
  { name: 'Active brokers', why: 'Brokers who post loads and pay to reach carriers.', f: () => ({ type: 'broker', authority: 'active', hasPhone: '1', sort: 'name' }) },
  { name: 'Reefer carriers', why: 'Refrigerated food haulers.', f: () => ({ type: 'carrier', authority: 'active', cargo: 'coldfood', hasPhone: '1' }) },
];

views.leads = async ({ params }) => {
  if (!META.census) { app.replaceChildren(h('h1', {}, 'Lead lists'), censusMissing()); return; }
  const out = h('div', { 'aria-live': 'polite' });
  const listsBox = h('div');
  const form = directoryFilters(params, { leads: true });
  const exportBtns = (f, r) => h('div', { class: 'row' },
    h('a', { class: 'btn btn-secondary', href: '/api/leads.csv?' + new URLSearchParams({ ...f, max: 5000 }), download: true },
      `Download CSV (${fmtInt(Math.min(r.total, 5000))} rows)`),
    h('button', { class: 'btn-primary', type: 'button', onclick: () => saveList(f) }, 'Save list'));
  async function saveList(f) {
    const name = prompt('Name this lead list', 'My lead list');
    if (!name) return;
    try { await api('/api/lists', { method: 'POST', body: { name, filters: f } }); renderLists(); }
    catch (e) { alert(e.data?.errors?.name || e.message); }
  }
  async function renderLists() {
    const lists = await api('/api/lists').catch(() => []);
    listsBox.replaceChildren(...(lists.length ? [ h('div', { class: 'card' }, h('h2', {}, 'Saved lists'),
      h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {}, lists.map((l) => h('tr', {},
        h('td', {}, h('a', { href: '#leads?' + new URLSearchParams(l.filters), onclick: () => setTimeout(route, 0) }, l.name)),
        h('td', { class: 'muted small' }, Object.entries(l.filters).map(([k, v]) => `${k}: ${v}`).join(' · ')),
        h('td', {}, h('a', { href: '/api/leads.csv?' + new URLSearchParams({ ...l.filters, max: 5000 }), download: true }, 'CSV')),
        h('td', {}, h('button', { class: 'btn-danger', type: 'button', onclick: async () => { if (confirm(`Delete the list "${l.name}"?`)) { await api(`/api/lists/${l.id}`, { method: 'DELETE' }); renderLists(); } } }, `Delete`))))))))] : []));
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); setHash('leads', formData(form)); runDirectory(form, out, 'leads', exportBtns); });
  app.replaceChildren(h('h1', {}, 'Lead lists'),
    h('p', { class: 'lede' }, 'Build call lists of carriers and brokers from the FMCSA census, save them, and export to CSV. The census has phone numbers and officer names but no email addresses.'),
    h('div', { class: 'card' }, h('h2', {}, 'Start from a preset'),
      h('div', { class: 'row' }, LEAD_PRESETS.map((p) => h('a', { class: 'btn btn-secondary', title: p.why,
        href: '#leads?' + new URLSearchParams(p.f()), onclick: () => setTimeout(route, 0) }, p.name)))),
    listsBox, form, out);
  renderLists();
  if (Object.keys(params).length) runDirectory(form, out, 'leads', exportBtns);
};

// Get found: owners and brokers pay to be found (requests only in v1)
views.found = async () => {
  const form = h('form', { class: 'card', novalidate: true },
    h('h2', {}, 'Request early access'),
    h('p', { class: 'muted small' }, 'Preview only. No payment is taken and nothing is charged. We record your request so Sun Marketing can call you.'),
    h('div', { class: 'grid wide' },
      field('USDOT number', h('input', { name: 'dot', inputmode: 'numeric' })),
      field('Plan', select('plan', [['featured', 'Featured listing'], ['leads', 'Lead access']], 'featured')),
      field('Your name', h('input', { name: 'contactName', autocomplete: 'name' })),
      field('Phone', h('input', { name: 'contactPhone', type: 'tel', autocomplete: 'tel' }))),
    field('Anything we should know?', h('textarea', { name: 'note', maxlength: 500 }), '(optional)'),
    h('div', { class: 'row' }, h('button', { class: 'btn-primary', type: 'submit' }, 'Request access')));
  liveClearErrors(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy(form.querySelector('button[type=submit]'), 'Sending…', async () => {
      try { await api('/api/listing-requests', { method: 'POST', body: formData(form) }); form.replaceChildren(notice('success', 'Request saved. Thanks, we will call you.')); }
      catch (err) { if (err.data?.errors) showErrors(form, err.data.errors); else form.prepend(notice('error', err.message)); }
    });
  });
  const plan = (name, price, items) => h('div', { class: 'card plan' }, h('h2', {}, name), h('div', { class: 'price' }, price), h('ul', {}, items.map((i) => h('li', {}, i))));
  app.replaceChildren(h('h1', {}, 'Get found by drivers and carriers'),
    h('p', { class: 'lede' }, 'Drivers use Sun Dispatch free. Truck owners and brokers pay a flat monthly price to stand out and to get leads, not a fee for every truck.'),
    h('div', { class: 'plans' },
      plan('Free', '$0', ['Post unlimited loads', 'Verified badge when your MC/USDOT is active', 'See drivers who ask for your loads']),
      plan('Featured listing', 'Price to be set', ['Your loads pinned at the top for your lanes', 'Featured badge in the directory', 'Shown to drivers searching your states']),
      plan('Lead access', 'Price to be set', ['Saved lead lists with CSV export', 'New-authority alerts by state', 'Driver interest across all your loads'])),
    form);
};

// ---------- router ----------
async function route() {
  const r = parseHash();
  const tab = views[r.tab] ? r.tab : 'loads';
  document.querySelectorAll('#nav a').forEach((a) => {
    const active = a.dataset.tab === tab || (tab === 'company' && a.dataset.tab === 'lookup') || (tab === 'manage' && a.dataset.tab === 'post');
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  try { await views[tab](r); } catch (e) { app.replaceChildren(notice('error', `This page failed to load: ${e.message}`)); console.error(e); }
}

async function boot() {
  try { META = await api('/api/meta'); }
  catch (e) { app.replaceChildren(notice('error', `Cannot reach the Sun Dispatch server: ${e.message}`)); return; }
  if (!META.states.length) {
    META.states = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ').map((s) => [s, 0]);
  }
  const banner = document.getElementById('banner');
  if (!META.census) { banner.hidden = false; banner.textContent = 'Carrier database not built yet: load posting works, but lookups and search need `npm run fetch-data` then `npm run build-db`.'; }
  else {
    document.getElementById('census-meta').textContent =
      `${fmtInt(META.census.rows)} records loaded${META.census.fetched_at ? `, pulled ${META.census.fetched_at.slice(0, 10)}` : ''}.`;
  }
  window.addEventListener('hashchange', route);
  route();
}
boot();
