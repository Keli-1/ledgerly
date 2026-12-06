const { api, html, toast, modal, formData, authView, actions, shell, requireUser, date } = UI;
const fmt = (minor) => new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS' }).format((minor || 0) / 100);
const amt = (minor) => html`<span class="num ${minor < 0 ? 'neg' : ''}">${fmt(minor)}</span>`;
const pill = (minor) => html`<span class="pill ${minor > 0 ? 'pos' : minor < 0 ? 'neg' : 'zero'}">${fmt(minor)}</span>`;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const shift = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const monthName = (m) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const guard = () => { if (!UI.user) { location.hash = '#/welcome'; throw new Error('Please log in'); } };

function welcome() {
  if (UI.user) { location.hash = '#/'; return ''; }
  return html`<section class="landing"><div><h1 style="font-size:clamp(2.2rem,5vw,3.6rem)">Give every cedi a job.</h1>
    <p class="muted" style="font-size:1.1rem">Ledgerly is envelope budgeting for real life: plan this month's money before you spend it, track every account in one place, and see where it all goes.</p>
    <div class="row"><a class="btn primary" href="#/register">Start budgeting free</a><a class="btn" href="#/login">Log in</a></div></div><img src="/img/hero.jpg?w=900" alt="Green hills"></section>`;
}

async function budget(_, q, el) {
  guard(); const m = q.m || thisMonth(); const b = await api('/budget/' + m);
  if (!b.groups.length) { await api.post('/setup'); return budget(_, q, el); }
  el.innerHTML = String(html`<div class="row between mb"><div class="monthnav"><a class="btn sm" href="#/budget?m=${shift(m, -1)}" aria-label="Previous month">‹</a><b>${monthName(m)}</b><a class="btn sm" href="#/budget?m=${shift(m, 1)}" aria-label="Next month">›</a>${m !== thisMonth() ? html`<a class="btn sm ghost" href="#/budget">Today</a>` : ''}</div>
    <div class="row"><button class="btn sm" data-act="copy">Copy last month</button><button class="btn sm" data-act="goals">Fill from goals</button><button class="btn sm" data-act="addCat">+ Category</button></div></div>
  <div class="tbb ${b.toBudget < 0 ? 'over' : ''}"><div><div style="opacity:.85">${b.toBudget < 0 ? 'Overbudgeted' : 'Ready to assign'}</div><b>${fmt(b.toBudget)}</b></div>
    <div class="small" style="opacity:.9">Income this month ${fmt(b.income)} · Assigned ${fmt(b.budgeted)}${b.overspent ? ` · Overspent ${fmt(b.overspent)}` : ''}</div></div>
  ${b.uncategorized ? html`<p class="card small" style="border-color:var(--accent)">${fmt(-b.uncategorized)} of spending this month has no category. <a href="#/transactions?uncategorized=1&month=${m}">Categorise it</a></p>` : ''}
  <div class="card flush table-wrap"><table class="budget"><thead><tr><th>Category</th><th class="num">Assigned</th><th class="num">Activity</th><th class="num">Available</th></tr></thead><tbody>
  ${b.groups.filter((g) => !g.is_income).map((g) => html`<tr class="grp"><td>${g.name}</td><td class="num">${fmt(g.categories.reduce((s, c) => s + (c.budgeted || 0), 0))}</td><td class="num">${fmt(g.categories.reduce((s, c) => s + (c.activity || 0), 0))}</td><td class="num">${fmt(g.categories.reduce((s, c) => s + (c.available || 0), 0))}</td></tr>
    ${g.categories.map((c) => html`<tr><td><a href="#" data-act="editCat" data-id="${c.id}" style="color:inherit">${c.name}</a>${c.goal ? html`<div class="goal" title="Goal ${fmt(c.goal)}"><i style="width:${Math.min(100, ((c.budgeted || 0) / c.goal) * 100)}%"></i></div>` : ''}</td>
      <td><input inputmode="decimal" data-cat="${c.id}" value="${((c.budgeted || 0) / 100).toFixed(2)}" aria-label="Assigned to ${c.name}"></td>
      <td class="num"><a href="#/transactions?category=${c.id}&month=${m}" style="color:inherit">${fmt(c.activity)}</a></td><td class="num">${pill(c.available)}</td></tr>`)}`)}
  ${b.groups.filter((g) => g.is_income).map((g) => html`<tr class="grp"><td>${g.name}</td><td></td><td class="num">${fmt(g.categories.reduce((s, c) => s + (c.activity || 0), 0))}</td><td></td></tr>${g.categories.map((c) => html`<tr><td>${c.name}</td><td></td><td class="num">${amt(c.activity)}</td><td></td></tr>`)}`)}
  </tbody></table></div><p class="muted small mt">Tip: type an amount and press Enter or Tab. Money left in a category rolls over to next month; overspending is taken from next month's "Ready to assign".</p>`);
  el.querySelectorAll('input[data-cat]').forEach((i) => {
    i.addEventListener('focus', () => i.select());
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
    i.addEventListener('change', async () => { try { await api.put(`/budget/${m}/${i.dataset.cat}`, { amount: i.value || 0 }); budget(_, q, el); } catch (err) { toast(err.message, 'err'); } });
  });
  const cats = await api('/categories');
  actions(el, {
    copy: async () => { const r = await api.post(`/budget/${m}/copy-last`); toast(`Copied ${r.copied} amounts from last month`); budget(_, q, el); },
    goals: async () => { const r = await api.post(`/budget/${m}/fill-goals`); toast(`Filled ${r.filled} categories from goals`); budget(_, q, el); },
    addCat: () => modal(String(html`<form id="cf" class="stack"><h2>New category</h2><label>Group<select name="group_id">${cats.filter((g) => !g.is_income).map((g) => html`<option value="${g.id}">${g.name}</option>`)}</select></label>
      <label>Name<input name="name" required></label><label>Monthly goal (optional)<input name="goal" inputmode="decimal"></label><button class="btn primary">Add</button><button type="button" class="btn ghost" id="ng">+ New group instead</button></form>`),
    { onMount: (md, close) => {
      md.querySelector('#cf').onsubmit = async (e) => { e.preventDefault(); try { await api.post('/categories', formData(e.target)); close(); budget(_, q, el); } catch (err) { toast(err.message, 'err'); } };
      md.querySelector('#ng').onclick = async () => { const name = prompt('Group name'); if (name) { await api.post('/groups', { name }); close(); toast('Group added — now add categories to it'); budget(_, q, el); } };
    } }),
    editCat: (a) => { const c = cats.flatMap((g) => g.categories).find((x) => x.id === +a.dataset.id);
      modal(String(html`<form id="ef" class="stack"><h2>Edit category</h2><label>Name<input name="name" value="${c.name}" required></label><label>Monthly goal<input name="goal" inputmode="decimal" value="${c.goal ? c.goal / 100 : ''}"></label>
        <label class="row" style="font-weight:500"><input type="checkbox" name="hidden"> Hide this category</label><button class="btn primary">Save</button></form>`),
      { onMount: (md, close) => md.querySelector('#ef').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); d.hidden = !!d.hidden; await api.put('/categories/' + c.id, d); close(); budget(_, q, el); } }); },
  });
}

async function dashboard(_, __, el) {
  guard(); const m = thisMonth(); const u = UI.user;
  let b = await api('/budget/' + m); if (!b.groups.length) { await api.post('/setup'); b = await api('/budget/' + m); }
  const [accts, tx, rep] = await Promise.all([api('/accounts'), api('/transactions?month=' + m), api('/reports?months=1')]);
  const open = accts.filter((a) => !a.closed);
  const spent = tx.filter((t) => t.amount < 0 && !t.transfer_id).reduce((s, t) => s - t.amount, 0);
  const income = tx.filter((t) => t.amount > 0 && !t.transfer_id && t.payee !== 'Starting balance').reduce((s, t) => s + t.amount, 0);
  const total = spent + income || 1; const pct = Math.round((income / total) * 100);
  const status = (t) => (t.transfer_id ? ['Transfer', 'proc'] : t.amount > 0 ? ['Income', 'ok'] : !t.category_id ? ['No category', 'fail'] : ['Paid', 'proc']);
  const ini = (n) => (n || '?').trim().slice(0, 1).toUpperCase();
  el.innerHTML = String(html`<div class="dhead"><div class="greet"><span class="gav">${UI.avatar(u, 44)}</span><div><b>Greetings! 👋</b><small>Start your day with ${u.name.split(' ')[0]}</small></div></div>
    <form class="dsearch" onsubmit="event.preventDefault();location.hash='#/transactions?q='+encodeURIComponent(this.q.value)"><span>⌕</span><input name="q" placeholder="Search payees" aria-label="Search transactions"></form>
    <a class="btn acct" href="#/accounts">👤 My accounts ▾</a></div>
  <div class="dgrid"><section>
    <div class="row between"><h3>Accounts</h3><a class="muted small" href="#/accounts">See all</a></div>
    <div class="bcards">${open.slice(0, 2).map((a, i) => html`<a class="bcard ${i ? 'light' : 'dark'}" href="#/transactions?account=${a.id}"><div class="row between"><b>${fmt(a.balance)}</b><span>⋮</span></div>
      <div class="bcard__no">**** ${String(1000 + a.id * 137).slice(-4)} ◡</div><div class="row between"><span>${a.name}</span><span class="bcard__brand">${i ? html`<i class="tog"></i>` : a.type.toUpperCase()}</span></div></a>`)}
      ${open.length ? '' : html`<a class="bcard light" href="#/accounts"><b>Add an account</b><span>Start tracking your money</span></a>`}</div>
    <div class="qact"><a class="on" href="#/transactions"><i>⇄</i>Transactions</a><a href="#/budget"><i>▤</i>Budget</a><a href="#/accounts"><i>⌂</i>Accounts</a><a href="#/reports"><i>◔</i>Reports</a></div>
    <h3>Recent activity</h3>
    <div class="rtable"><div class="rhead"><span>Payee</span><span>Date</span><span>Status</span><span class="num">Amount</span></div>
      ${tx.slice(0, 6).map((t) => { const [l, c] = status(t); return html`<a class="rrow" href="#/transactions?account=${t.account_id}"><span class="row" style="gap:12px;flex-wrap:nowrap"><i class="ava">${ini(t.payee)}</i><b>${t.payee || 'Transfer'}</b></span><span class="muted small">${date(t.date)}</span><span><em class="st ${c}">● ${l}</em></span>${amt(t.amount)}</a>`; })}
      ${tx.length ? '' : html`<p class="muted small" style="padding:12px">No transactions this month yet.</p>`}</div>
  </section>
  <aside class="statp"><div class="row between"><h3>Statistic ⓘ</h3><span class="chip">This month</span></div>
    <div class="donut" style="--p:${pct}"><div><small>Total</small><b>${fmt(spent + income)}</b></div><span class="tipb">${fmt(income)}</span></div>
    <div class="legend"><span><i class="a"></i>Income</span><span><i class="b"></i>Spending</span></div>
    <div class="plist">${rep.topPayees.slice(0, 5).map((p, i) => html`<a href="#/transactions?q=${encodeURIComponent(p.payee || '')}"><i class="pic ${i % 2 ? 'dk' : ''}">${ini(p.payee)}</i><div><b>${p.payee}</b><small>${p.n} ${p.n === 1 ? 'payment' : 'payments'} this month</small></div><span class="num">-${fmt(p.spent)}</span></a>`)}
      ${rep.topPayees.length ? '' : html`<p class="muted small">Spending will show up here.</p>`}</div>
    <div class="tbmini ${b.toBudget < 0 ? 'over' : ''}"><small>${b.toBudget < 0 ? 'Overbudgeted' : 'Ready to assign'}</small><b>${fmt(b.toBudget)}</b><a href="#/budget">Open budget →</a></div>
  </aside></div>`);
}

function txForm(accounts, cats, t = {}, defaults = {}) {
  const today = new Date().toISOString().slice(0, 10); const isTransfer = !!t.transfer_id;
  return html`<form id="tf" class="stack"><h2>${t.id ? 'Edit transaction' : 'Add transaction'}</h2>
    ${t.id ? '' : html`<div class="tabs" style="margin:0"><button type="button" class="on" data-kind="out">Expense</button><button type="button" data-kind="in">Income</button><button type="button" data-kind="transfer">Transfer</button></div>`}
    <div class="row"><label class="grow">Date<input name="date" type="date" required value="${t.date || today}"></label><label class="grow">Account<select name="account_id" ${isTransfer ? 'disabled' : ''}>${accounts.filter((a) => !a.closed).map((a) => html`<option value="${a.id}" ${(t.account_id || defaults.account) == a.id ? 'selected' : ''}>${a.name}</option>`)}</select></label></div>
    <label data-for="transfer" hidden>To account<select name="transfer_to"><option value="">—</option>${accounts.filter((a) => !a.closed).map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select></label>
    ${isTransfer ? '' : html`<label data-for="normal">Payee<input name="payee" list="payees" value="${t.payee || ''}" autocomplete="off"></label><datalist id="payees"></datalist>
    <label data-for="normal">Category<select name="category_id"><option value="">Uncategorized</option>${cats.map((g) => html`<optgroup label="${g.name}">${g.categories.map((c) => html`<option value="${c.id}" ${t.category_id === c.id ? 'selected' : ''}>${c.name}</option>`)}</optgroup>`)}</select></label>`}
    <label>Amount (GHS)<input name="amount" inputmode="decimal" required value="${t.id ? Math.abs(t.amount) / 100 : ''}" placeholder="0.00"></label>
    <label>Notes<input name="notes" value="${t.notes || ''}"></label><label class="row" style="font-weight:500"><input type="checkbox" name="cleared" ${t.cleared ? 'checked' : ''}> Cleared (shows on bank statement)</label>
    <input type="hidden" name="kind" value="${t.id ? (t.amount < 0 ? 'out' : 'in') : 'out'}"><button class="btn primary">Save</button></form>`;
}
function openTx(accounts, cats, t, defaults, done) {
  modal(String(txForm(accounts, cats, t, defaults)), { onMount: async (m, close) => {
    const f = m.querySelector('#tf');
    const payees = await api('/payees').catch(() => []);
    const dl = m.querySelector('#payees'); if (dl) dl.innerHTML = payees.map((p) => `<option value="${UI.esc(p.payee)}">`).join('');
    f.payee?.addEventListener('change', () => { const p = payees.find((x) => x.payee === f.payee.value); if (p?.category_id && !f.category_id.value) f.category_id.value = p.category_id; });
    m.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => {
      m.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x === b)); f.kind.value = b.dataset.kind;
      m.querySelectorAll('[data-for="transfer"]').forEach((x) => (x.hidden = b.dataset.kind !== 'transfer')); m.querySelectorAll('[data-for="normal"]').forEach((x) => (x.hidden = b.dataset.kind === 'transfer'));
    });
    f.onsubmit = async (e) => {
      e.preventDefault(); const d = formData(f); const v = Math.abs(parseFloat(String(d.amount).replace(/,/g, '')));
      if (!(v >= 0)) return toast('Enter an amount', 'err');
      const body = { ...d, cleared: !!d.cleared, amount: d.kind === 'in' ? v : -v, account_id: d.account_id || t.account_id };
      if (d.kind !== 'transfer') delete body.transfer_to; else if (!d.transfer_to) return toast('Choose the account to transfer to', 'err');
      try { t.id ? await api.put('/transactions/' + t.id, body) : await api.post('/transactions', body); close(); toast('Saved'); done(); } catch (err) { toast(err.message, 'err'); }
    };
  } });
}

async function transactions(_, q, el) {
  guard();
  const [accounts, cats, list] = await Promise.all([api('/accounts'), api('/categories'), api('/transactions?' + new URLSearchParams(q))]);
  const acct = accounts.find((a) => String(a.id) === q.account);
  el.innerHTML = String(html`<div class="layout"><aside class="card accts" style="align-self:start"><a class="${!q.account ? 'on' : ''}" href="#/transactions"><b>All accounts</b><span>${amt(accounts.filter((a) => !a.closed).reduce((s, a) => s + a.balance, 0))}</span></a>
    ${accounts.filter((a) => !a.closed).map((a) => html`<a class="${q.account == a.id ? 'on' : ''}" href="#/transactions?account=${a.id}"><span>${a.name}</span>${amt(a.balance)}</a>`)}<a href="#/accounts" class="muted small">Manage accounts →</a></aside>
  <section><div class="row between mb"><h1 style="margin:0">${acct ? acct.name : 'All transactions'}${q.uncategorized ? ' · uncategorised' : ''}</h1>
    <div class="row"><form id="s"><input name="q" placeholder="Search payee or notes" value="${q.q || ''}" aria-label="Search"></form>${acct ? html`<button class="btn" data-act="import">Import CSV</button>` : ''}<button class="btn primary" data-act="add">+ Add</button></div></div>
  ${acct ? html`<p class="small muted">Cleared balance ${fmt(acct.cleared_balance)} · Uncleared ${fmt(acct.balance - acct.cleared_balance)}</p>` : ''}
  <div class="card flush table-wrap"><table><thead><tr><th>Date</th>${acct ? '' : html`<th>Account</th>`}<th>Payee</th><th>Category</th><th class="num">Amount</th><th title="Cleared">✓</th></tr></thead><tbody>
  ${list.map((t) => html`<tr data-act="edit" data-id="${t.id}" style="cursor:pointer"><td class="small">${date(t.date)}</td>${acct ? '' : html`<td class="small">${t.account}</td>`}<td>${t.payee}${t.notes ? html`<div class="muted small">${t.notes}</div>` : ''}</td>
    <td>${t.transfer_id ? html`<span class="badge info">Transfer</span>` : t.category ? t.category : t.amount < 0 ? html`<span class="badge warn">Uncategorized</span>` : html`<span class="muted small">—</span>`}</td><td class="num">${amt(t.amount)}</td>
    <td><input type="checkbox" data-clear="${t.id}" ${t.cleared ? 'checked' : ''} aria-label="Cleared"></td></tr>`)}</tbody></table>${list.length ? '' : html`<div class="empty">No transactions.</div>`}</div></section></div>`);
  const reload = () => transactions(_, q, el);
  el.querySelector('#s').onsubmit = (e) => { e.preventDefault(); location.hash = '#/transactions?' + new URLSearchParams({ ...q, q: e.target.q.value }); };
  el.querySelectorAll('[data-clear]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => api.put('/transactions/' + c.dataset.clear, { cleared: c.checked }); });
  actions(el, {
    add: () => openTx(accounts, cats, {}, { account: q.account }, reload),
    edit: (row, e) => { if (e.target.matches('input')) return; const t = list.find((x) => x.id === +row.dataset.id);
      openTx(accounts, cats, t, {}, reload);
      setTimeout(() => { const m = document.querySelector('.modal'); if (!m) return; m.insertAdjacentHTML('beforeend', '<button class="btn ghost danger block mt" id="delTx">Delete transaction</button>');
        m.querySelector('#delTx').onclick = async () => { if (!confirm('Delete this transaction?')) return; await api.del('/transactions/' + t.id); document.querySelector('.modal-bg').remove(); toast('Deleted'); reload(); }; }, 30); },
    import: () => modal(`<h2>Import CSV into ${UI.esc(acct.name)}</h2><p class="small muted">Your file needs columns for <b>date</b>, <b>payee</b> (or description) and <b>amount</b> (or separate debit / credit). Duplicates are skipped and known payees are categorised automatically.</p><input type="file" id="csv" accept=".csv,text/csv"><div id="prev" class="mt"></div>`,
      { onMount: (m, close) => m.querySelector('#csv').onchange = async (e) => {
        const rows = parseCsv(await e.target.files[0].text());
        if (!rows.length) return toast("Couldn't read any rows from that file", 'err');
        m.querySelector('#prev').innerHTML = String(html`<p><b>${rows.length}</b> rows found. First few:</p><table class="small"><tbody>${rows.slice(0, 5).map((r) => html`<tr><td>${r.date}</td><td>${r.payee}</td><td class="num">${r.amount}</td></tr>`)}</tbody></table><button class="btn primary mt" id="go">Import ${rows.length} rows</button>`);
        m.querySelector('#go').onclick = async () => { const r = await api.post('/import', { account_id: acct.id, rows }); close(); toast(`Imported ${r.added}, skipped ${r.skipped}`); reload(); };
      } }),
  });
}
// Minimal CSV parser with header detection
function parseCsv(text) {
  const lines = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (inQ) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inQ = false; else cell += ch; }
    else if (ch === '"') inQ = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); lines.push(row); row = []; cell = ''; } else cell += ch; }
  if (cell || row.length) { row.push(cell); lines.push(row); }
  const head = (lines.shift() || []).map((h) => h.trim().toLowerCase()); const col = (...n) => head.findIndex((h) => n.some((x) => h.includes(x)));
  const d = col('date'), p = col('payee', 'description', 'narration', 'details', 'name'), a = col('amount'), dr = col('debit', 'withdrawal'), cr = col('credit', 'deposit'), n = col('note', 'memo', 'reference');
  return lines.filter((r) => r.some((x) => x.trim())).map((r) => {
    const num = (i) => (i >= 0 ? parseFloat(String(r[i] || '').replace(/[^0-9.\-]/g, '')) || 0 : 0);
    const amount = a >= 0 ? num(a) : num(cr) - num(dr);
    return { date: (r[d] || '').trim(), payee: (r[p] || '').trim(), amount, notes: n >= 0 ? r[n] : '' };
  }).filter((r) => r.date);
}

async function accounts(_, __, el) {
  guard(); const list = await api('/accounts');
  const on = list.filter((a) => a.on_budget && !a.closed), off = list.filter((a) => !a.on_budget && !a.closed), closed = list.filter((a) => a.closed);
  const table = (rows) => html`<div class="card flush table-wrap mb"><table><tbody>${rows.map((a) => html`<tr><td><a href="#/transactions?account=${a.id}"><b>${a.name}</b></a><div class="muted small">${a.type}</div></td><td class="num">${amt(a.balance)}</td>
    <td class="right"><button class="btn sm" data-act="rename" data-id="${a.id}">Rename</button> <button class="btn sm ghost" data-act="close" data-id="${a.id}" data-v="${a.closed ? 0 : 1}">${a.closed ? 'Reopen' : 'Close'}</button></td></tr>`)}</tbody></table></div>`;
  el.innerHTML = String(html`<div class="row between mb"><h1 style="margin:0">Accounts</h1><button class="btn primary" data-act="add">+ Add account</button></div>
    <div class="grid mb" style="--min:200px"><div class="card stat"><span>Net worth</span><b>${fmt(list.reduce((s, a) => s + a.balance, 0))}</b></div><div class="card stat"><span>On budget</span><b>${fmt(on.reduce((s, a) => s + a.balance, 0))}</b></div></div>
    <h3>Budget accounts</h3>${table(on)}${off.length ? html`<h3>Tracking only (not in the budget)</h3>${table(off)}` : ''}${closed.length ? html`<h3 class="muted">Closed</h3>${table(closed)}` : ''}`);
  const reload = () => accounts(_, __, el);
  actions(el, {
    add: () => modal(`<form id="af" class="stack"><h2>Add account</h2><label>Name<input name="name" required placeholder="e.g. Ecobank, Vodafone Cash"></label><label>Type<select name="type"><option>checking</option><option>savings</option><option>mobile money</option><option>cash</option><option>credit card</option><option>investment</option><option>loan</option></select></label><label>Current balance (GHS)<input name="balance" inputmode="decimal" placeholder="0.00"></label><p class="small muted" style="margin:0">Investment and loan accounts are tracked for net worth but kept out of the budget.</p><button class="btn primary">Add account</button></form>`,
      { onMount: (m, close) => m.querySelector('#af').onsubmit = async (e) => { e.preventDefault(); try { await api.post('/accounts', formData(e.target)); close(); toast('Account added'); reload(); } catch (err) { toast(err.message, 'err'); } } }),
    rename: async (b) => { const a = list.find((x) => x.id === +b.dataset.id); const name = prompt('Account name', a.name); if (name) { await api.put('/accounts/' + a.id, { name }); reload(); } },
    close: async (b) => { await api.put('/accounts/' + b.dataset.id, { closed: b.dataset.v === '1' }); reload(); },
  });
}

async function reports(_, q, el) {
  guard(); const r = await api('/reports?months=' + (q.months || 6));
  const max = Math.max(1, ...r.cashflow.flatMap((c) => [c.income, c.spent])); const catMax = Math.max(1, ...r.byCategory.map((c) => c.spent));
  const nwMax = Math.max(1, ...r.netWorth.map((n) => Math.abs(n.total)));
  el.innerHTML = String(html`<div class="row between mb"><h1 style="margin:0">Reports</h1><div class="row">${[3, 6, 12].map((n) => html`<a class="chip ${(+q.months || 6) === n ? 'on' : ''}" href="#/reports?months=${n}">${n} months</a>`)}</div></div>
  <div class="cols-2"><div class="card"><div class="row between"><h3 style="margin:0">Income vs spending</h3><span class="small"><span class="pill pos">income</span> <span class="pill" style="background:#ca8a0422">spending</span></span></div>
    <div class="chart mt" style="margin-bottom:30px">${r.cashflow.map((c) => html`<div title="${monthName(c.m)}: in ${fmt(c.income)}, out ${fmt(c.spent)}"><i class="in" style="height:${(c.income / max) * 100}%"></i><i class="out" style="height:${(c.spent / max) * 100}%"></i><span>${c.m.slice(5)}/${c.m.slice(2, 4)}</span></div>`)}</div>
    <table class="small"><tbody>${r.cashflow.map((c) => html`<tr><td>${monthName(c.m)}</td><td class="num pos">${fmt(c.income)}</td><td class="num neg">${fmt(-c.spent)}</td><td class="num"><b>${fmt(c.income - c.spent)}</b></td></tr>`)}</tbody></table></div>
  <div class="card"><h3>Net worth</h3><div class="chart" style="height:140px;margin-bottom:30px">${r.netWorth.map((n) => html`<div title="${fmt(n.total)}"><i class="in" style="height:${(Math.abs(n.total) / nwMax) * 100}%;${n.total < 0 ? 'background:var(--err)' : ''}"></i><span>${n.m.slice(5)}</span></div>`)}</div>
    <p class="stat"><span>Now</span><b>${fmt(r.netWorth.at(-1)?.total)}</b></p></div></div>
  <div class="cols-2 mt"><div class="card"><h3>Spending by category</h3>${r.byCategory.map((c) => html`<div class="row between small"><span>${c.name}</span><b>${fmt(c.spent)}</b></div><div class="bar mb" style="margin-top:4px"><i style="width:${(c.spent / catMax) * 100}%"></i></div>`)}</div>
  <div class="card"><h3>Top payees</h3><table class="small"><tbody>${r.topPayees.map((p) => html`<tr><td>${p.payee}</td><td class="muted">${p.n}×</td><td class="num">${fmt(p.spent)}</td></tr>`)}</tbody></table></div></div>`);
}

UI.router({
  '/': dashboard, '/budget': budget, '/welcome': welcome, '/transactions': transactions, '/accounts': accounts, '/reports': reports,
  '/profile': () => { const u = requireUser(); return html`<section class="auth-card card row">${UI.avatar(u, 56)}<div><h2 style="margin:0">${u.name}</h2><span class="muted">${u.email}</span></div></section>`; },
  '/login': () => authView({ title: 'Log in to Ledgerly', demo: [{ label: 'Demo budget', email: 'demo@ledgerly.test' }], onDone: () => (location.hash = '#/') }),
  '/register': () => authView({ mode: 'register', onDone: async () => { await api.post('/setup'); location.hash = '#/accounts'; toast('Add your first account to get started'); } }),
}, { before: shell });
