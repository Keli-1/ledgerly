// Ledgerly — personal envelope budgeting (inspired by Actual Budget): accounts, transactions, monthly budgets, reports, CSV import. Run: node server.js
const { createApp, openDb, USERS_SQL, mountAuth, seedUser, need, fail } = require('./lib/core');
const images = require('./images.json');

const db = openDb(__dirname, USERS_SQL + `
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'checking', on_budget INTEGER DEFAULT 1, closed INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS groups_ (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, is_income INTEGER DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, group_id INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  name TEXT NOT NULL, goal REAL, sort INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date TEXT NOT NULL, payee TEXT, category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, amount INTEGER NOT NULL, notes TEXT, cleared INTEGER DEFAULT 0,
  transfer_id INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS tx_user_date ON transactions(user_id, date);
CREATE TABLE IF NOT EXISTS budgets (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  month TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, category_id, month));
`);
const app = createApp({ dir: __dirname, name: 'Ledgerly', port: 3009, images });
mountAuth(app, db, { roles: ['user'] });
// Money is stored in pesewas (integer minor units) to avoid rounding errors.
const toMinor = (v) => { const n = Math.round(Number(String(v).replace(/[^0-9.\-]/g, '')) * 100); if (!Number.isFinite(n)) fail(400, 'Invalid amount'); return n; };
const MONTH = /^\d{4}-\d{2}$/;
const own = (table, id, uid) => db.get(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, id, uid) || fail(404, 'Not found');

function setupUser(uid) {
  const groups = [['Income', 1, [['Salary'], ['Side income']]], ['Bills', 0, [['Rent', 1500], ['Electricity (ECG)', 300], ['Water', 80], ['Internet & data', 250]]],
    ['Everyday', 0, [['Groceries', 900], ['Transport', 500], ['Eating out', 300], ['Personal care', 150]]], ['Goals', 0, [['Emergency fund', 1000], ['Laptop upgrade', 500], ['Courses & certs', 400]]], ['Giving & family', 0, [['Family support', 400], ['Church / charity', 200]]]];
  groups.forEach(([g, inc, cats], gi) => {
    const gid = db.run('INSERT INTO groups_ (user_id, name, is_income, sort) VALUES (?,?,?,?)', uid, g, inc, gi).lastInsertRowid;
    cats.forEach(([c, goal], ci) => db.run('INSERT INTO categories (user_id, group_id, name, goal, sort) VALUES (?,?,?,?,?)', uid, gid, c, goal ? goal * 100 : null, ci));
  });
}
// new accounts get a starter category set
app.post('/setup', app.auth(), (req) => { if (!db.get('SELECT 1 FROM groups_ WHERE user_id = ?', req.user.id)) setupUser(req.user.id); return { ok: true }; });

// ----- accounts -----
app.get('/accounts', app.auth(), (req) => db.all(`SELECT a.*, COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.account_id = a.id),0) balance,
  COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.account_id = a.id AND cleared = 1),0) cleared_balance FROM accounts a WHERE user_id = ? ORDER BY closed, on_budget DESC, name`, req.user.id));
app.post('/accounts', app.auth(), (req) => {
  need(req.body, ['name']); const type = ['checking', 'savings', 'mobile money', 'cash', 'credit card', 'investment', 'loan'].includes(req.body.type) ? req.body.type : 'checking';
  return db.tx(() => {
    const id = db.run('INSERT INTO accounts (user_id, name, type, on_budget) VALUES (?,?,?,?)', req.user.id, req.body.name, type, ['investment', 'loan'].includes(type) ? 0 : 1).lastInsertRowid;
    const start = req.body.balance ? toMinor(req.body.balance) : 0;
    if (start) db.run("INSERT INTO transactions (user_id, account_id, date, payee, amount, cleared, notes) VALUES (?,?,date('now'),'Starting balance',?,1,'')", req.user.id, id, start);
    return app.created({ id: Number(id) });
  });
});
app.put('/accounts/:id', app.auth(), (req) => {
  const a = own('accounts', req.params.id, req.user.id);
  db.run('UPDATE accounts SET name = ?, closed = ? WHERE id = ?', req.body.name || a.name, req.body.closed !== undefined ? (req.body.closed ? 1 : 0) : a.closed, a.id); return { ok: true };
});
app.del('/accounts/:id', app.auth(), (req) => { own('accounts', req.params.id, req.user.id); db.run('DELETE FROM accounts WHERE id = ?', req.params.id); return { ok: true }; });

// ----- categories -----
app.get('/categories', app.auth(), (req) => db.all('SELECT * FROM groups_ WHERE user_id = ? ORDER BY is_income DESC, sort, id', req.user.id)
  .map((g) => ({ ...g, categories: db.all('SELECT * FROM categories WHERE group_id = ? AND hidden = 0 ORDER BY sort, id', g.id) })));
app.post('/groups', app.auth(), (req) => { need(req.body, ['name']); db.run('INSERT INTO groups_ (user_id, name, sort) VALUES (?,?,99)', req.user.id, req.body.name); return app.created({ ok: true }); });
app.post('/categories', app.auth(), (req) => {
  need(req.body, ['name', 'group_id']); own('groups_', req.body.group_id, req.user.id);
  db.run('INSERT INTO categories (user_id, group_id, name, goal, sort) VALUES (?,?,?,?,99)', req.user.id, req.body.group_id, req.body.name, req.body.goal ? toMinor(req.body.goal) : null); return app.created({ ok: true });
});
app.put('/categories/:id', app.auth(), (req) => {
  const c = own('categories', req.params.id, req.user.id);
  db.run('UPDATE categories SET name = ?, goal = ?, hidden = ? WHERE id = ?', req.body.name || c.name, req.body.goal !== undefined ? (req.body.goal === '' || req.body.goal === null ? null : toMinor(req.body.goal)) : c.goal, req.body.hidden ? 1 : 0, c.id);
  return { ok: true };
});

// ----- transactions -----
const TX = `SELECT t.*, a.name account, c.name category, ta.name transfer_account FROM transactions t JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN transactions tt ON tt.id = t.transfer_id LEFT JOIN accounts ta ON ta.id = tt.account_id`;
app.get('/transactions', app.auth(), (req) => {
  const q = req.query; const w = ['t.user_id = ?']; const a = [req.user.id];
  if (q.account) { w.push('t.account_id = ?'); a.push(q.account); }
  if (q.category) { w.push('t.category_id = ?'); a.push(q.category); }
  if (q.month && MONTH.test(q.month)) { w.push("strftime('%Y-%m', t.date) = ?"); a.push(q.month); }
  if (q.uncategorized) w.push('t.category_id IS NULL AND t.transfer_id IS NULL AND t.amount < 0');
  if (q.q) { w.push('(t.payee LIKE ? OR t.notes LIKE ?)'); a.push(`%${q.q}%`, `%${q.q}%`); }
  return db.all(`${TX} WHERE ${w.join(' AND ')} ORDER BY t.date DESC, t.id DESC LIMIT 500`, ...a);
});
app.get('/payees', app.auth(), (req) => db.all(`SELECT payee, category_id FROM transactions WHERE user_id = ? AND payee IS NOT NULL AND transfer_id IS NULL
  GROUP BY payee ORDER BY MAX(date) DESC LIMIT 200`, req.user.id));
function txFields(req, b) {
  need(b, ['account_id', 'date', 'amount']); own('accounts', b.account_id, req.user.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) fail(400, 'Date must be YYYY-MM-DD');
  if (b.category_id) own('categories', b.category_id, req.user.id);
  return { account_id: Number(b.account_id), date: b.date, payee: b.payee || '', category_id: b.category_id ? Number(b.category_id) : null, amount: toMinor(b.amount), notes: b.notes || '', cleared: b.cleared ? 1 : 0 };
}
app.post('/transactions', app.auth(), (req) => {
  const b = req.body; const f = txFields(req, b);
  if (b.transfer_to) { // transfer: two linked rows, no category
    const to = own('accounts', b.transfer_to, req.user.id); if (to.id === f.account_id) fail(400, 'Pick a different account to transfer to');
    const amt = -Math.abs(f.amount);
    return app.created(db.tx(() => {
      const from = db.run('INSERT INTO transactions (user_id, account_id, date, payee, amount, notes, cleared) VALUES (?,?,?,?,?,?,?)', req.user.id, f.account_id, f.date, `Transfer to ${to.name}`, amt, f.notes, f.cleared).lastInsertRowid;
      const fromAcc = db.get('SELECT name FROM accounts WHERE id = ?', f.account_id).name;
      const into = db.run('INSERT INTO transactions (user_id, account_id, date, payee, amount, notes, cleared, transfer_id) VALUES (?,?,?,?,?,?,?,?)', req.user.id, to.id, f.date, `Transfer from ${fromAcc}`, -amt, f.notes, f.cleared, from).lastInsertRowid;
      db.run('UPDATE transactions SET transfer_id = ? WHERE id = ?', into, from); return { id: Number(from) };
    }));
  }
  const r = db.run('INSERT INTO transactions (user_id, account_id, date, payee, category_id, amount, notes, cleared) VALUES (?,?,?,?,?,?,?,?)', req.user.id, f.account_id, f.date, f.payee, f.category_id, f.amount, f.notes, f.cleared);
  return app.created({ id: Number(r.lastInsertRowid) });
});
app.put('/transactions/:id', app.auth(), (req) => {
  const t = own('transactions', req.params.id, req.user.id);
  if (Object.keys(req.body).length === 1 && 'cleared' in req.body) { db.run('UPDATE transactions SET cleared = ? WHERE id = ?', req.body.cleared ? 1 : 0, t.id); return { ok: true }; }
  if (t.transfer_id) { // only date/notes/amount for transfers, mirrored
    db.tx(() => { const amt = toMinor(req.body.amount ?? t.amount / 100); db.run('UPDATE transactions SET date = ?, notes = ?, amount = ? WHERE id = ?', req.body.date || t.date, req.body.notes ?? t.notes, amt, t.id); db.run('UPDATE transactions SET date = ?, notes = ?, amount = ? WHERE id = ?', req.body.date || t.date, req.body.notes ?? t.notes, -amt, t.transfer_id); });
    return { ok: true };
  }
  const f = txFields(req, { ...t, amount: t.amount / 100, ...req.body });
  db.run('UPDATE transactions SET account_id=?, date=?, payee=?, category_id=?, amount=?, notes=?, cleared=? WHERE id=?', f.account_id, f.date, f.payee, f.category_id, f.amount, f.notes, f.cleared, t.id);
  return { ok: true };
});
app.del('/transactions/:id', app.auth(), (req) => {
  const t = own('transactions', req.params.id, req.user.id);
  db.tx(() => { if (t.transfer_id) db.run('DELETE FROM transactions WHERE id = ?', t.transfer_id); db.run('DELETE FROM transactions WHERE id = ?', t.id); }); return { ok: true };
});
// CSV import: rows = [{date, payee, amount, notes}] already parsed in the browser
app.post('/import', app.auth(), (req) => {
  const acc = own('accounts', req.body.account_id, req.user.id); const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 5000) : fail(400, 'No rows');
  const known = Object.fromEntries(db.all('SELECT payee, category_id FROM transactions WHERE user_id = ? AND category_id IS NOT NULL GROUP BY payee', req.user.id).map((r) => [r.payee.toLowerCase(), r.category_id]));
  let added = 0, skipped = 0;
  db.tx(() => { for (const r of rows) {
    const d = new Date(r.date); if (isNaN(d)) { skipped++; continue; } const date = d.toISOString().slice(0, 10);
    let amt; try { amt = toMinor(r.amount); } catch { skipped++; continue; }
    if (db.get('SELECT 1 FROM transactions WHERE account_id = ? AND date = ? AND amount = ? AND payee = ?', acc.id, date, amt, r.payee || '')) { skipped++; continue; } // duplicate
    db.run('INSERT INTO transactions (user_id, account_id, date, payee, category_id, amount, notes) VALUES (?,?,?,?,?,?,?)', req.user.id, acc.id, date, r.payee || '', known[String(r.payee || '').toLowerCase()] || null, amt, r.notes || '');
    added++;
  } });
  return { added, skipped };
});

// ----- budget -----
// Envelope maths: available(cat, m) = available(cat, m-1 if positive) + budgeted(m) + activity(m).
// To be budgeted(m) = all income up to m − all budgeted up to m − overspending carried from earlier months.
app.get('/budget/:month', app.auth(), (req) => {
  const m = req.params.month; if (!MONTH.test(m)) fail(400, 'Month must be YYYY-MM'); const uid = req.user.id;
  const groups = db.all('SELECT * FROM groups_ WHERE user_id = ? ORDER BY is_income DESC, sort, id', uid);
  const cats = db.all('SELECT c.* FROM categories c WHERE c.user_id = ? AND c.hidden = 0 ORDER BY sort, id', uid);
  const months = db.all(`SELECT DISTINCT strftime('%Y-%m', date) m FROM transactions WHERE user_id = ? UNION SELECT DISTINCT month FROM budgets WHERE user_id = ? ORDER BY 1`, uid, uid).map((r) => r.m).filter((x) => x && x <= m);
  if (!months.includes(m)) months.push(m);
  const act = {}; for (const r of db.all(`SELECT category_id, strftime('%Y-%m', t.date) m, SUM(amount) s FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.user_id = ? AND a.on_budget = 1 AND category_id IS NOT NULL GROUP BY 1, 2`, uid)) act[r.category_id + '|' + r.m] = r.s;
  const bud = {}; for (const r of db.all('SELECT category_id, month, amount FROM budgets WHERE user_id = ?', uid)) bud[r.category_id + '|' + r.month] = r.amount;
  const incomeCats = new Set(cats.filter((c) => groups.find((g) => g.id === c.group_id)?.is_income).map((c) => c.id));
  let carryOver = {}; let overspent = 0; let toBudget = 0; let result;
  for (const mm of months.sort()) {
    const rows = {}; let income = 0, budgeted = 0, overspentThis = 0;
    for (const c of cats) {
      const a = act[c.id + '|' + mm] || 0;
      if (incomeCats.has(c.id)) { income += a; rows[c.id] = { activity: a }; continue; }
      const b = bud[c.id + '|' + mm] || 0; const avail = Math.max(carryOver[c.id] || 0, 0) + b + a;
      budgeted += b; if (avail < 0) overspentThis += avail; rows[c.id] = { budgeted: b, activity: a, available: avail };
    }
    // uncategorized on-budget spending counts against To Be Budgeted
    const uncategorized = db.get(`SELECT COALESCE(SUM(amount),0) s FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.user_id = ? AND a.on_budget = 1
      AND t.category_id IS NULL AND t.transfer_id IS NULL AND strftime('%Y-%m', t.date) = ? AND t.payee != 'Starting balance'`, uid, mm).s;
    const starting = db.get(`SELECT COALESCE(SUM(amount),0) s FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.user_id = ? AND a.on_budget = 1 AND t.payee = 'Starting balance' AND strftime('%Y-%m', t.date) = ?`, uid, mm).s;
    toBudget = toBudget + income + starting + uncategorized - budgeted + overspent;
    overspent = overspentThis;
    carryOver = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.available || 0]));
    if (mm === m) result = { rows, income, budgeted, toBudget, overspent: overspentThis, uncategorized };
  }
  return { month: m, ...result, groups: groups.map((g) => ({ ...g, categories: cats.filter((c) => c.group_id === g.id).map((c) => ({ ...c, ...result.rows[c.id] })) })) };
});
app.put('/budget/:month/:category', app.auth(), (req) => {
  if (!MONTH.test(req.params.month)) fail(400, 'Bad month'); own('categories', req.params.category, req.user.id);
  db.run('INSERT INTO budgets (user_id, category_id, month, amount) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET amount = excluded.amount', req.user.id, req.params.category, req.params.month, toMinor(req.body.amount || 0));
  return { ok: true };
});
app.post('/budget/:month/copy-last', app.auth(), (req) => {
  const m = req.params.month; if (!MONTH.test(m)) fail(400, 'Bad month');
  const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); const prev = d.toISOString().slice(0, 7);
  const r = db.run('INSERT INTO budgets (user_id, category_id, month, amount) SELECT user_id, category_id, ?, amount FROM budgets WHERE user_id = ? AND month = ? ON CONFLICT DO UPDATE SET amount = excluded.amount', m, req.user.id, prev);
  return { copied: r.changes };
});
app.post('/budget/:month/fill-goals', app.auth(), (req) => {
  const m = req.params.month; if (!MONTH.test(m)) fail(400, 'Bad month');
  const r = db.run('INSERT INTO budgets (user_id, category_id, month, amount) SELECT user_id, id, ?, goal FROM categories WHERE user_id = ? AND goal IS NOT NULL AND hidden = 0 ON CONFLICT DO UPDATE SET amount = excluded.amount', m, req.user.id);
  return { filled: r.changes };
});

// ----- reports -----
app.get('/reports', app.auth(), (req) => {
  const uid = req.user.id; const months = Math.min(Number(req.query.months) || 6, 24);
  const since = new Date(); since.setUTCDate(1); since.setUTCMonth(since.getUTCMonth() - months + 1); const s = since.toISOString().slice(0, 10);
  return {
    cashflow: db.all(`SELECT strftime('%Y-%m', date) m, SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) income, SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) spent
      FROM transactions WHERE user_id = ? AND transfer_id IS NULL AND payee != 'Starting balance' AND date >= ? GROUP BY 1 ORDER BY 1`, uid, s),
    byCategory: db.all(`SELECT COALESCE(c.name, 'Uncategorized') name, -SUM(t.amount) spent FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ? AND t.amount < 0 AND t.transfer_id IS NULL AND t.date >= ? GROUP BY 1 ORDER BY spent DESC LIMIT 12`, uid, s),
    topPayees: db.all(`SELECT payee, -SUM(amount) spent, COUNT(*) n FROM transactions WHERE user_id = ? AND amount < 0 AND transfer_id IS NULL AND date >= ? GROUP BY payee ORDER BY spent DESC LIMIT 8`, uid, s),
    netWorth: db.all(`WITH RECURSIVE mo(m) AS (SELECT strftime('%Y-%m', ?) UNION ALL SELECT strftime('%Y-%m', date(m || '-01', '+1 month')) FROM mo WHERE m < strftime('%Y-%m','now'))
      SELECT m, (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE user_id = ? AND strftime('%Y-%m', date) <= m) total FROM mo`, s, uid),
  };
});

// ----- seed: a demo user with 3 months of realistic data -----
if (db.fresh) db.tx(() => {
  const uid = seedUser(db, 'Demo Budgeter', 'demo@ledgerly.test', 'password', 'user'); setupUser(uid);
  const cat = Object.fromEntries(db.all('SELECT id, name FROM categories WHERE user_id = ?', uid).map((c) => [c.name, c.id]));
  const acc = (n, t) => db.run('INSERT INTO accounts (user_id, name, type) VALUES (?,?,?)', uid, n, t).lastInsertRowid;
  const bank = acc('GCB Current', 'checking'), momo = acc('MTN MoMo', 'mobile money'), save = acc('Fidelity Savings', 'savings');
  const tx = (a, date, payee, c, amt, cleared = 1) => db.run('INSERT INTO transactions (user_id, account_id, date, payee, category_id, amount, cleared) VALUES (?,?,?,?,?,?,?)', uid, a, date, payee, c ? cat[c] : null, Math.round(amt * 100), cleared);
  const today = new Date(); const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 2, 1));
  tx(bank, first.toISOString().slice(0, 10), 'Starting balance', null, 2400); tx(momo, first.toISOString().slice(0, 10), 'Starting balance', null, 350); tx(save, first.toISOString().slice(0, 10), 'Starting balance', null, 5000);
  for (let k = 0; k < 3; k++) {
    const d = new Date(first); d.setUTCMonth(first.getUTCMonth() + k); const ym = d.toISOString().slice(0, 7); const day = (n) => `${ym}-${String(n).padStart(2, '0')}`;
    const lastDay = k === 2 ? today.getUTCDate() : 28; const ok = (n) => n <= lastDay;
    if (ok(1)) tx(bank, day(1), 'Employer — salary', 'Salary', 6800);
    if (ok(2)) tx(bank, day(2), 'Landlord', 'Rent', -1500);
    if (ok(5)) tx(momo, day(5), 'ECG prepaid', 'Electricity (ECG)', -280 - k * 15);
    if (ok(6)) tx(momo, day(6), 'Ghana Water', 'Water', -70);
    if (ok(7)) tx(bank, day(7), 'Telecel broadband', 'Internet & data', -250);
    for (const [n, p, c, amt] of [[3, 'Melcom', 'Groceries', -340], [9, 'Makola market', 'Groceries', -210], [17, 'Shoprite', 'Groceries', -380], [24, 'Makola market', 'Groceries', -150],
      [4, 'Uber', 'Transport', -65], [11, 'Trotro / fuel', 'Transport', -180], [19, 'Uber', 'Transport', -90], [26, 'Shell', 'Transport', -200],
      [8, 'Papaye', 'Eating out', -120], [21, 'Chop bar', 'Eating out', -60], [14, 'Barber', 'Personal care', -50], [15, 'Mum', 'Family support', -400], [28, 'Church offering', 'Church / charity', -150]])
      if (ok(n)) tx(n % 2 ? momo : bank, day(n), p, c, amt + Math.round((Math.random() - 0.5) * 30), k < 2 ? 1 : 0);
    if (ok(12) && k !== 1) tx(momo, day(12), 'Freelance web project', 'Side income', 1200);
    const xfer = (from, fromName, to, toName, d, amount) => {
      const a = db.run('INSERT INTO transactions (user_id, account_id, date, payee, amount, cleared) VALUES (?,?,?,?,?,1)', uid, from, d, `Transfer to ${toName}`, -amount * 100).lastInsertRowid;
      const b = db.run('INSERT INTO transactions (user_id, account_id, date, payee, amount, cleared, transfer_id) VALUES (?,?,?,?,?,1,?)', uid, to, d, `Transfer from ${fromName}`, amount * 100, a).lastInsertRowid;
      db.run('UPDATE transactions SET transfer_id = ? WHERE id = ?', b, a);
    };
    if (ok(1)) xfer(bank, 'GCB Current', momo, 'MTN MoMo', day(1), 1600);
    if (ok(20)) xfer(bank, 'GCB Current', save, 'Fidelity Savings', day(20), 1000);
    for (const [c, a] of [['Rent', 1500], ['Electricity (ECG)', 300], ['Water', 80], ['Internet & data', 250], ['Groceries', 1100], ['Transport', 550], ['Eating out', 200], ['Personal care', 60], ['Emergency fund', 1000], ['Laptop upgrade', 500], ['Family support', 400], ['Church / charity', 150], ['Courses & certs', 300]])
      db.run('INSERT INTO budgets (user_id, category_id, month, amount) VALUES (?,?,?,?)', uid, cat[c], ym, a * 100);
  }
});
app.listen();
