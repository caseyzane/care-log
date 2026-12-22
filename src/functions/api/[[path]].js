// Care Log API — runs as a Cloudflare Pages Function with a D1 database bound as DB.
import { connect } from 'cloudflare:sockets';
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const bad = (m) => fail(400, m);

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rand = (n = 16) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function pbkdf2(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const monday = (s) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const all = async (stmt) => (await stmt.all()).results || [];

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, name TEXT NOT NULL, phone TEXT DEFAULT '', role TEXT NOT NULL, salt TEXT NOT NULL, pass TEXT NOT NULL, rate_cents INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created TEXT)",
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)',
  "CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, t_in TEXT NOT NULL, t_out TEXT NOT NULL, note TEXT DEFAULT '')",
  'CREATE INDEX IF NOT EXISTS shifts_by_date ON shifts (date)',
  'CREATE TABLE IF NOT EXISTS hours (user_id TEXT NOT NULL, date TEXT NOT NULL, hrs REAL NOT NULL, PRIMARY KEY (user_id, date))',
  'CREATE TABLE IF NOT EXISTS receipts (expense_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created TEXT)',
  'CREATE TABLE IF NOT EXISTS weeks (user_id TEXT NOT NULL, week TEXT NOT NULL, hours_sub TEXT, exp_sub TEXT, hours_ok TEXT, exp_ok TEXT, PRIMARY KEY (user_id, week))',
  'CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, week TEXT NOT NULL, cents INTEGER NOT NULL, category TEXT, description TEXT)',
  'CREATE INDEX IF NOT EXISTS expenses_by_week ON expenses (week)',
  'CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, at TEXT NOT NULL, tag TEXT, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)',
  "CREATE TABLE IF NOT EXISTS visits (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, time TEXT DEFAULT '', note TEXT DEFAULT '', created TEXT, created_by TEXT, acks TEXT DEFAULT '[]')",
  "CREATE TABLE IF NOT EXISTS todos (id TEXT PRIMARY KEY, title TEXT NOT NULL, details TEXT DEFAULT '', kind TEXT DEFAULT 'task', assigned TEXT DEFAULT '', due TEXT DEFAULT '', done_at TEXT, done_by TEXT, created TEXT, created_by TEXT)",
  'CREATE TABLE IF NOT EXISTS login_fail (username TEXT NOT NULL, at INTEGER NOT NULL)',
];
let schemaReady = false;
const MIGRATIONS = ['CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created TEXT)', "ALTER TABLE users ADD COLUMN color TEXT DEFAULT ''", 'CREATE TABLE IF NOT EXISTS carry (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)', "ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''", 'CREATE TABLE IF NOT EXISTS chat_photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL)', 'CREATE TABLE IF NOT EXISTS chat_reads (user_id TEXT PRIMARY KEY, last_at TEXT)', 'ALTER TABLE users ADD COLUMN works INTEGER DEFAULT 0', 'ALTER TABLE notes ADD COLUMN to_user TEXT', 'ALTER TABLE notes ADD COLUMN seen_at TEXT',
  'CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, at TEXT NOT NULL, body TEXT NOT NULL)',
  "CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '', rate_cents INTEGER DEFAULT 0, zelle TEXT DEFAULT '', created TEXT, created_by TEXT, expires INTEGER, used_at TEXT)",
  "ALTER TABLE users ADD COLUMN zelle TEXT DEFAULT ''", 'ALTER TABLE users ADD COLUMN can_pay INTEGER DEFAULT 0', 'ALTER TABLE weeks ADD COLUMN paid_at TEXT', 'ALTER TABLE weeks ADD COLUMN paid_cents INTEGER', 'ALTER TABLE weeks ADD COLUMN paid_by TEXT', "UPDATE users SET role = 'owner' WHERE id = (SELECT id FROM users WHERE role = 'admin' ORDER BY created LIMIT 1) AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'owner')",
  "UPDATE users SET role = 'payer' WHERE can_pay = 1 AND role = 'admin'", "ALTER TABLE chat ADD COLUMN to_ids TEXT DEFAULT ''", 'ALTER TABLE chat ADD COLUMN photo INTEGER DEFAULT 0', 'ALTER TABLE notes ADD COLUMN photo INTEGER DEFAULT 0', 'CREATE TABLE IF NOT EXISTS note_photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL)',
  "CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT DEFAULT 'Appointment', date TEXT NOT NULL, time TEXT DEFAULT '', place TEXT DEFAULT '', note TEXT DEFAULT '', created TEXT, created_by TEXT)", 'ALTER TABLE users ADD COLUMN guided INTEGER DEFAULT 0',
  "ALTER TABLE users ADD COLUMN lang TEXT DEFAULT 'en'", "ALTER TABLE invites ADD COLUMN lang TEXT DEFAULT 'en'",
  'CREATE TABLE IF NOT EXISTS tr_cache (k TEXT PRIMARY KEY, out TEXT NOT NULL, at TEXT)', "ALTER TABLE invites ADD COLUMN role TEXT DEFAULT 'aide'", "ALTER TABLE chat ADD COLUMN edited TEXT DEFAULT ''", 'ALTER TABLE chat ADD COLUMN inc_helpers INTEGER DEFAULT 0'
, 'ALTER TABLE shifts ADD COLUMN next_day INTEGER DEFAULT 0', "ALTER TABLE shifts ADD COLUMN series TEXT DEFAULT ''", "ALTER TABLE users ADD COLUMN app_at TEXT DEFAULT ''", "ALTER TABLE users ADD COLUMN seen_at TEXT DEFAULT ''", 'CREATE TABLE IF NOT EXISTS gap_alerts (k TEXT PRIMARY KEY, at TEXT)',
  // a week opened up for someone: they can log hours (up to 24 a day) and expenses on any day of it, scheduled or not
  'CREATE TABLE IF NOT EXISTS open_weeks (user_id TEXT NOT NULL, week TEXT NOT NULL, PRIMARY KEY (user_id, week))',
  // Sofia had no proper schedule the week of Nov 23, 2026
  "INSERT OR IGNORE INTO open_weeks (user_id, week) VALUES ('c9db001521e74fa0', '2026-11-23')",
  // Keighly's admin/coordination hours: a weekly number (0–14), not tied to any day
  'ALTER TABLE weeks ADD COLUMN mgmt_hrs REAL DEFAULT 0',
  // speed: the lookups the app makes most
  'CREATE INDEX IF NOT EXISTS shifts_by_user_date ON shifts (user_id, date)', 'CREATE INDEX IF NOT EXISTS expenses_by_user_week ON expenses (user_id, week)',
  'CREATE INDEX IF NOT EXISTS chat_by_at ON chat (at)', 'CREATE INDEX IF NOT EXISTS notes_by_at ON notes (at)', 'CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id)', "ALTER TABLE users ADD COLUMN ua TEXT DEFAULT ''",
  // pay periods: this week's own part, frozen when Josh marks it paid
  'ALTER TABLE weeks ADD COLUMN own_hrs REAL', 'ALTER TABLE weeks ADD COLUMN own_cents INTEGER',
  // how someone's shift hours get paid: '' or 'zelle' = Zelle, 'sidekick' = through Sidekick (Keighly; her admin hours and expenses still go by Zelle)
  "ALTER TABLE users ADD COLUMN pay_via TEXT DEFAULT ''", "UPDATE users SET pay_via = 'sidekick' WHERE role = 'admin' AND (pay_via IS NULL OR pay_via = '')",
  // who entered hours and who submitted a week, when it was Josh or Casey doing it for the aide ('' = the aide)
  "ALTER TABLE hours ADD COLUMN by_id TEXT DEFAULT ''", "ALTER TABLE weeks ADD COLUMN mgmt_by TEXT DEFAULT ''", "ALTER TABLE weeks ADD COLUMN sub_by TEXT DEFAULT ''",
  // whether notifications are allowed on the phone each person last opened the app on ('granted', 'denied', 'default' = never asked, 'none' = phone can't)
  "ALTER TABLE users ADD COLUMN notif TEXT DEFAULT ''",
  // chat reactions: {user id: emoji}, and when they last changed (so phones pick them up)
  "ALTER TABLE chat ADD COLUMN rx TEXT DEFAULT ''", "ALTER TABLE chat ADD COLUMN rx_at TEXT DEFAULT ''",
  // appointments can have an end time ('' = just a start time)
  "ALTER TABLE events ADD COLUMN end_time TEXT DEFAULT ''",
  // deleted chat messages: kept as a blank row so phones that already show it know to take it away
  'ALTER TABLE chat ADD COLUMN deleted INTEGER DEFAULT 0',
  // hours as a start and end time: minutes from midnight of the shift's day (end past 1440 = the next day; NULL = an older entry with just a number of hours)
  'ALTER TABLE hours ADD COLUMN m_in INTEGER', 'ALTER TABLE hours ADD COLUMN m_out INTEGER',
  // an aide's note to Keighly when she submits hours that overlap someone else's (en = English for Keighly)
  "CREATE TABLE IF NOT EXISTS overlap_notes (user_id TEXT NOT NULL, week TEXT NOT NULL, note TEXT NOT NULL, en TEXT DEFAULT '', at TEXT, PRIMARY KEY (user_id, week))",
  // Christmas gifts: one per worker per year, kept apart from wages and expenses
  "CREATE TABLE IF NOT EXISTS gifts (user_id TEXT NOT NULL, year INTEGER NOT NULL, cents INTEGER NOT NULL, note TEXT DEFAULT '', sent_at TEXT, by_name TEXT DEFAULT '', PRIMARY KEY (user_id, year))"];
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  // Josh's address changed: swap the old one anywhere it was saved (no-op once done)
  // migrations run once per version, not on every cold start (that was ~50 database round trips before the first answer)
  const ver = 'v' + MIGRATIONS.length + ':' + MIGRATIONS.join('|').length;
  const done = await db.prepare("SELECT value FROM settings WHERE key = 'schema_v'").first().catch(() => null);
  if (!done || done.value !== ver) {
    for (const m of ["UPDATE settings SET value = replace(value, 'simonsays@nyc.rr.com', 'joshsimonsays5@gmail.com') WHERE value LIKE '%simonsays@nyc.rr.com%'", "UPDATE users SET email = 'joshsimonsays5@gmail.com' WHERE lower(email) = 'simonsays@nyc.rr.com'"]) { try { await db.prepare(m).run(); } catch (e) { /* ignore */ } }
    for (const m of MIGRATIONS) { try { await db.prepare(m).run(); } catch (e) { /* column already there */ } }
    await db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('schema_v', ?)").bind(ver).run();
  }
  schemaReady = true;
}

const COOKIE = 'cl_sid';
const MAX_AGE = 30 * 86400;
const cookieToken = (req) => { const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)cl_sid=([a-f0-9]{64})/); return m ? m[1] : null; };
const cookie = (token, age) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
async function startSession(db, uid) {
  const token = rand(32);
  await db.prepare('INSERT INTO sessions (id, user_id, expires) VALUES (?, ?, ?)').bind(await sha(token), uid, Date.now() + MAX_AGE * 1000).run();
  return cookie(token, MAX_AGE);
}
async function currentUser(db, req) {
  const t = cookieToken(req); if (!t) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires > ? AND u.active = 1').bind(await sha(t), Date.now()).first();
}
// Everyone gets their own color for the schedule and calendar. Kept once given, never shared while there are colors left.
const PALETTE = ['#0071e3', '#34a853', '#ff9500', '#af52de', '#ff2d55', '#30b0c7', '#a2845e', '#5856d6', '#e5484d', '#0f9d8a', '#d97706', '#c026d3'];
async function ensureColors(db) {
  const us = (await db.prepare('SELECT id, color FROM users WHERE active = 1 ORDER BY rowid').all()).results;
  const used = new Set(us.map((u) => u.color).filter(Boolean)), todo = us.filter((u) => !u.color);
  if (!todo.length) return;
  let i = 0;
  await db.batch(todo.map((u) => {
    let c = PALETTE.find((x) => !used.has(x)) || PALETTE[i++ % PALETTE.length]; used.add(c);
    return db.prepare('UPDATE users SET color = ? WHERE id = ?').bind(c, u.id);
  }));
}
// chat reactions: the six anyone can pick
const RX = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const rxOf = (m) => { try { const o = JSON.parse(m.rx || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
/* ---------- push notifications (Web Push, RFC 8291 + VAPID). Free: the phone's own push service delivers them. ---------- */
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const te = (s) => new TextEncoder().encode(s);
async function vapidKeys(db) {
  let v = await setting(db, 'vapid');
  if (!v) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    v = JSON.stringify({ pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) });
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING').bind('vapid', v).run();
    v = await setting(db, 'vapid');
  }
  return JSON.parse(v);
}
const hkdf = async (salt, ikm, info, bits) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bits));
async function encryptPush(sub, text) {
  const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te('WebPush: info\0'), ua, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te('Content-Encoding: aes128gcm\0'), 128), nonce = await hkdf(salt, ikm, te('Content-Encoding: nonce\0'), 96);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(te(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([65]), asPub, ct);
}
async function vapidAuth(keys, endpoint, origin) {
  const aud = new URL(endpoint).origin;
  const head = b64u(te(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), body = b64u(te(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: origin })));
  const pk = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pk, te(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}
// items: [{ user, title, body, url, tag }]
async function pushTo(db, origin, items) {
  try {
    items = items.filter((x) => x && x.user);
    if (!items.length) return;
    const ids = [...new Set(items.map((x) => x.user))];
    const subs = await all(db.prepare(`SELECT * FROM push_subs WHERE user_id IN (${ids.map(() => '?').join(',')})`).bind(...ids));
    if (!subs.length) return;
    const keys = await vapidKeys(db);
    await Promise.allSettled(subs.flatMap((sub) => items.filter((x) => x.user === sub.user_id).map(async (x) => {
      const r = await fetch(sub.endpoint, { method: 'POST', body: await encryptPush(sub, JSON.stringify({ title: x.title, body: String(x.body || '').slice(0, 400), url: x.url || '/', tag: x.tag || '' })),
        headers: { authorization: await vapidAuth(keys, sub.endpoint, origin), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' } });
      if (r.status === 404 || r.status === 410) await db.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(sub.endpoint).run();
    })));
  } catch (e) { /* a notification failing must never break the action that caused it */ }
}
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, phone: u.phone || '', email: u.email || '', role: u.role, rate: (u.rate_cents || 0) / 100, active: !!u.active, zelle: u.zelle || '', works: u.role === 'aide' || !!u.works, lang: ['ka', 'he'].includes(u.lang) ? u.lang : 'en', color: u.color || '', payVia: u.pay_via === 'sidekick' ? 'sidekick' : 'zelle', mgmt: u.role === 'admin' });
// helper: a family friend like Eva. Sees the schedule, sends receipts, chats. No hours, no family powers.
const ROLES = ['owner', 'admin', 'payer', 'aide', 'helper'];
const payStatus = (s) => ({ paid_at: s.paid_at || null, paid_amount: s.paid_cents != null ? s.paid_cents / 100 : null, paid_by: s.paid_by || null });

// Usernames are people's first and last names; spaces and capitals don't matter.
const uname = (v) => String(v ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
async function createUser(db, b, role) {
  const name = text(b.name, 60), username = uname(b.username || b.name), pw = String(b.password || '');
  if (!name) bad('Enter a name.');
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}._' -]{2,39}$/u.test(username)) bad('Use your first and last name as your username.');
  if (pw.length < 8) bad('Passwords need at least 8 characters.');
  if (await db.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()) fail(409, 'That username is already taken.');
  const id = rand(8), salt = rand(16);
  const rate = Math.round(Math.max(0, Math.min(1000, Number(b.rate) || 0)) * 100);
  await db.prepare('INSERT INTO users (id, username, name, phone, role, salt, pass, rate_cents, active, created, zelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .bind(id, username, name, text(b.phone, 30), role, salt, await pbkdf2(pw, salt), rate, new Date().toISOString(), text(b.zelle, 100)).run();
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
}
const isOpenWeek = async (db, uid, w) => !!(await db.prepare('SELECT 1 FROM open_weeks WHERE user_id = ? AND week = ?').bind(uid, w).first().catch(() => null));
const weekStatus = async (db, uid, w) => (await db.prepare('SELECT * FROM weeks WHERE user_id = ? AND week = ?').bind(uid, w).first()) || {};
async function setWeek(db, uid, w, fields) {
  await db.prepare('INSERT OR IGNORE INTO weeks (user_id, week) VALUES (?, ?)').bind(uid, w).run();
  const cols = Object.keys(fields).filter((k) => ['hours_sub', 'exp_sub', 'hours_ok', 'exp_ok'].includes(k));
  if (cols.length) await db.prepare(`UPDATE weeks SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE user_id = ? AND week = ?`).bind(...cols.map((c) => fields[c]), uid, w).run();
}
// ---- pay periods: the bill Josh pays on Friday runs from the previous Friday at 12 PM to this Friday at 12 PM ----
// Aides still enter hours Monday to Sunday. Friday's hours are split at noon by that day's scheduled shift times;
// Friday after noon, Saturday and Sunday roll over into next week's bill. Expenses from Saturday and Sunday roll over too.
// Once a week is paid, its own part is frozen (own_hrs / own_cents) so anything entered later rolls into the next bill.
const NOON = 720;
// schedule weeks run Friday to Thursday; older callers that send any other day get the Monday week
const isFri = (d) => new Date(d + 'T00:00:00Z').getUTCDay() === 5;
const schedWeek = (d) => { const x = isDate(d) ? d : new Date().toISOString().slice(0, 10); return isFri(x) ? x : monday(x); };
const fridayAM = (hrs, shifts) => { // hours of Friday that count before 12 PM
  if (!hrs) return 0;
  const mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  let before = 0, all = 0;
  for (const x of shifts) { const a = mm(x.t_in), b = mm(x.t_out) + (x.next_day || x.t_out <= x.t_in ? 1440 : 0); all += b - a; before += Math.max(0, Math.min(b, NOON) - a); }
  if (!all) return hrs; // nothing scheduled that day: count it all in this week
  return Math.round(hrs * before / all * 100) / 100;
};
async function weekSplit(db, u, w) { // this week's own part (paid this Friday) and the part that rolls over to next week
  const fri = addDays(w, 4), sun = addDays(w, 6);
  const [days, exps, st, friShifts] = await Promise.all([ // in parallel: one round trip instead of four
    all(db.prepare('SELECT date, hrs, m_in, m_out FROM hours WHERE user_id = ? AND date >= ? AND date <= ?').bind(u.id, w, sun)),
    all(db.prepare('SELECT date, cents FROM expenses WHERE user_id = ? AND week = ?').bind(u.id, w)),
    weekStatus(db, u.id, w),
    all(db.prepare('SELECT t_in, t_out, next_day FROM shifts WHERE user_id = ? AND date = ?').bind(u.id, fri))]);
  const mg = u.role === 'admin' ? (st.mgmt_hrs || 0) : 0;
  const frow = days.find((d) => d.date === fri) || {}, fh = frow.hrs || 0;
  // with start and end times, Friday splits at 12 PM exactly; older entries split by the scheduled shift
  const am = frow.m_in != null && frow.m_out != null ? Math.round(Math.max(0, Math.min(frow.m_out, NOON) - frow.m_in) / 60 * 100) / 100 : fridayAM(fh, fh ? friShifts : []);
  const shiftTotal = days.reduce((a, d) => a + d.hrs, 0), expTotal = exps.reduce((a, e) => a + e.cents, 0);
  const xo = u.role === 'helper' && !u.works; // Eva: receipts only, no pay periods
  let ownH = days.filter((d) => d.date < fri).reduce((a, d) => a + d.hrs, 0) + am, ownC = xo ? expTotal : exps.filter((e) => e.date <= fri).reduce((a, e) => a + e.cents, 0);
  if (st.paid_at) { // paid: frozen. Weeks paid before pay periods existed were paid in full, so nothing rolls over from them.
    ownH = st.own_hrs != null ? st.own_hrs : shiftTotal; ownC = st.own_cents != null ? st.own_cents : expTotal;
  }
  const r = (n) => Math.round(n * 100) / 100;
  const natural = r(fh - am + days.filter((d) => d.date > fri).reduce((a, d) => a + d.hrs, 0)); // Friday after 12 PM and the weekend
  return { lateHrs: st.paid_at ? r(Math.max(0, shiftTotal - ownH - natural)) : 0, shiftTotal: r(shiftTotal), mgmt: mg, ownHrs: r(ownH), ownCents: ownC, outHrs: r(Math.max(0, shiftTotal - ownH)), outCents: Math.max(0, expTotal - ownC), friAm: am, friPm: r(fh - am) };
}
async function billOf(db, u, w) { // what Josh pays this Friday: rolled over from last week + this week's own part
  const [cur, prev] = await Promise.all([weekSplit(db, u, w), weekSplit(db, u, addDays(w, -7))]), rate = (u.rate_cents || 0) / 100, r = (n) => Math.round(n * 100) / 100;
  const sk = u.pay_via === 'sidekick'; // Keighly: Sidekick pays her shifts, so Josh only pays admin hours (and expenses) with Zelle
  if (sk) { cur.ownHrs = 0; cur.outHrs = 0; prev.outHrs = 0; }
  const inHrs = prev.outHrs, inExp = prev.outCents / 100, ownExp = cur.ownCents / 100;
  const shiftHrs = r(inHrs + cur.ownHrs), hours = r(shiftHrs + cur.mgmt), expenses = r(inExp + ownExp);
  // the timecard for this pay period, day by day: last Friday after 12 PM, Saturday, Sunday, then Monday to this Friday before 12 PM
  const pd = await all(db.prepare('SELECT date, hrs FROM hours WHERE user_id = ? AND date >= ? AND date <= ?').bind(u.id, addDays(w, -3), addDays(w, 4)));
  const hOf = (d) => (pd.find((x) => x.date === d) || {}).hrs || 0;
  const period = [{ date: addDays(w, -3), hrs: prev.friPm, part: 'pm' }, ...[-2, -1, 0, 1, 2, 3].map((i) => ({ date: addDays(w, i), hrs: r(hOf(addDays(w, i))) })), { date: addDays(w, 4), hrs: cur.friAm, part: 'am' }];
  return { period, hours, shiftHrs, mgmt: cur.mgmt, expenses, wages: r(hours * rate), owed: r(hours * rate + expenses),
    inHrs, lateHrs: sk ? 0 : prev.lateHrs, inExp, inWages: r(inHrs * rate), ownHrs: cur.ownHrs, ownExp, outHrs: cur.outHrs, outExp: cur.outCents / 100, outWages: r(cur.outHrs * rate), friPm: cur.friPm, rate };
}
const KIND = { hours: ['hours_sub', 'hours_ok', 'approved'], exp: ['exp_sub', 'exp_ok', 'paid'] };

export async function onRequest(ctx) {
  const { request: req, env } = ctx;
  try {
    if (!env.DB) return json({ error: 'The database is not connected. Add a D1 binding named DB.' }, 500);
    const url = new URL(req.url);
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) fail(403, 'Blocked.');
      if (!(req.headers.get('content-type') || '').includes('application/json')) fail(415, 'Bad request.');
    }
    await ensureSchema(env.DB);
    return await route(req, env.DB, [].concat(ctx.params.path || []), url, env, ctx);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Something went wrong on the server.' }, 500);
  }
}

// ---- email alerts (Resend) ----
const DEFAULTS = { title: 'Lisina', summary_email: 'joshsimonsays5@gmail.com', alert_email: 'joshsimonsays5@gmail.com', email_cc: 'caseyzanesimons@gmail.com' };
const setting = async (db, k) => { const r = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(k).first(); return r ? r.value : (DEFAULTS[k] || ''); };
const putSetting = (db, k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v).run();
const htmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* ---------- email through Gmail (free): signs in to Gmail's mail server with an app password ---------- */
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const hdr = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
function mimeMessage({ from, to, cc, subject, text, html, attachments }) {
  const b1 = 'cl-alt-' + crypto.randomUUID(), b2 = 'cl-mix-' + crypto.randomUUID();
  const alt = [`--${b1}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text)),
    `--${b1}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(html)), `--${b1}--`, ''].join('\r\n');
  const head = [`From: ${hdr('Care Log')} <${from}>`, `To: ${to.join(', ')}`, ...(cc.length ? [`Cc: ${cc.join(', ')}`] : []), `Subject: ${hdr(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@care-log>`, 'MIME-Version: 1.0'];
  if (!attachments?.length) return [...head, `Content-Type: multipart/alternative; boundary="${b1}"`, '', alt].join('\r\n');
  const parts = attachments.map((a) => [`--${b2}`, `Content-Type: ${/\.csv$/.test(a.filename) ? 'text/csv' : 'application/octet-stream'}; name="${a.filename}"`,
    'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${a.filename}"`, '', wrap76(a.content)].join('\r\n'));
  return [...head, `Content-Type: multipart/mixed; boundary="${b2}"`, '', `--${b2}`, `Content-Type: multipart/alternative; boundary="${b1}"`, '', alt, ...parts, `--${b2}--`, ''].join('\r\n');
}
async function smtpSend(env, msg) {
  const host = env.SMTP_HOST || 'smtp.gmail.com', port = Number(env.SMTP_PORT || 465);
  const sock = connect({ hostname: host, port }, { secureTransport: env.SMTP_TLS === 'off' ? 'off' : 'on' });
  const w = sock.writable.getWriter(), rd = sock.readable.getReader(), dec = new TextDecoder();
  let buf = '';
  const reply = async () => { // one full (possibly multi-line) SMTP reply
    for (;;) {
      const m = buf.match(/(?:^|\r\n)(\d{3}) [^\r\n]*\r\n/);
      if (m) { const end = buf.indexOf('\r\n', m.index + (m.index ? 2 : 0)) + 2; const out = buf.slice(0, end); buf = buf.slice(end); return { code: +m[1], text: out }; }
      const { value, done } = await rd.read(); if (done) throw new Error('The mail server closed the connection.');
      buf += dec.decode(value, { stream: true });
    }
  };
  const say = async (line, want) => { if (line !== null) await w.write(new TextEncoder().encode(line + '\r\n')); const r = await reply(); if (!want.includes(r.code)) { const e = new Error(r.text.trim()); e.code = r.code; throw e; } return r; };
  try {
    await say(null, [220]);
    await say('EHLO care-log', [250]);
    await say('AUTH PLAIN ' + b64('\0' + msg.user + '\0' + msg.pass), [235]);
    await say(`MAIL FROM:<${msg.from}>`, [250]);
    for (const r of [...msg.to, ...msg.cc]) await say(`RCPT TO:<${r}>`, [250, 251]);
    await say('DATA', [354]);
    await say(mimeMessage(msg) + '\r\n.', [250]);
    await say('QUIT', [221]).catch(() => {});
  } finally { try { await sock.close(); } catch (e) { /* already closed */ } }
}
async function sendEmail(env, db, subject, lines, link, toKey = 'alert_email', direct = null, extraHtml = '', attachments = null, textLines = null) {
  const plain = (textLines || lines).join('\n') + '\n\n' + link;
  const ok = (x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
  const to = (direct ? direct.join(',') : await setting(db, toKey)).split(/[,\s]+/).filter(ok);
  // family emails (summaries, alerts) copy the CC address; invites to aides don't
  const cc = direct ? [] : (await setting(db, 'email_cc')).split(/[,\s]+/).filter((x) => ok(x) && !to.some((t) => t.toLowerCase() === x.toLowerCase()));
  // the sender address is set in Cloudflare (MAIL_FROM); the care log uses its own address, separate from any business domain
  const cfMail = !!(env.EMAIL && env.MAIL_FROM), gmail = !!env.GMAIL_APP_PASSWORD;
  if (!gmail && !cfMail && !env.RESEND_API_KEY) return { ok: false, error: 'Email isn’t connected yet.' };
  const html0 = `${lines.map((l) => `<p>${htmlEsc(l)}</p>`).join('')}${extraHtml}`;
  if (env.EMAIL_DEBUG) return { ok: true, debug: { to, subject, html: html0 } };
  if (!to.length) return { ok: false, error: 'Add an email address on the Team tab first.' };
  const html = `<div style="background:#f5f5f7;padding:24px 12px;font:16px/1.45 -apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#1d1d1f"><div style="max-width:480px;margin:0 auto">`
    + `<div style="margin:0 4px 12px;font-size:13px;font-weight:700;letter-spacing:.04em;color:#0071e3">&#9829; CARE LOG</div>`
    + (lines.length ? `<div style="background:#fff;border-radius:18px;padding:18px 20px;margin:0 0 12px">${lines.map((l, i) => `<p style="margin:${i ? '8px' : '0'} 0 0">${htmlEsc(l)}</p>`).join('')}</div>` : '')
    + `${extraHtml}<div style="text-align:center;margin:20px 0 4px"><a href="${htmlEsc(link)}" style="display:inline-block;background:#0071e3;color:#fff;font-weight:600;padding:12px 24px;border-radius:980px;text-decoration:none">Open the care log</a></div></div></div>`;
  if (gmail) {
    const user = env.GMAIL_USER || 'caseyzanesimons@gmail.com';
    try {
      await smtpSend(env, { user, pass: String(env.GMAIL_APP_PASSWORD).replace(/\s+/g, ''), from: user, to, cc, subject, html, text: plain, attachments });
      return { ok: true };
    } catch (e) {
      console.error('gmail send failed', e.code, e.message);
      if (e.code === 535 || e.code === 534) return { ok: false, error: 'Gmail didn’t accept the app password. Make a new one and update GMAIL_APP_PASSWORD in Cloudflare.' };
      return { ok: false, error: 'The email didn’t send (' + (e.code || e.message) + '). Try again in a minute.' };
    }
  }
  if (cfMail) {
    try {
      await env.EMAIL.send({ to, ...(cc.length ? { cc } : {}), from: { email: env.MAIL_FROM, name: 'Care Log' }, replyTo: env.REPLY_TO || 'caseyzanesimons@gmail.com', subject, html, text: plain,
        ...(attachments ? { attachments: attachments.map((a) => ({ content: a.content, filename: a.filename, type: /\.csv$/.test(a.filename) ? 'text/csv' : 'application/octet-stream', disposition: 'attachment' })) } : {}) });
      return { ok: true };
    } catch (e) {
      console.error('email failed', e.code, e.message);
      if (e.code === 'E_RECIPIENT_PLAN_RESTRICTED' || e.code === 'E_RECIPIENT_NOT_ALLOWED') return { ok: false, error: 'One of the addresses isn’t verified yet. Each person needs to click the link in Cloudflare’s “verify your email” message once.' };
      return { ok: false, error: 'The email didn’t send (' + (e.code || e.message) + '). Try again in a minute.' };
    }
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.ALERT_FROM || 'Care Log <onboarding@resend.dev>', reply_to: env.REPLY_TO || 'caseyzanesimons@gmail.com', to, ...(cc.length ? { cc } : {}), subject, html, text: plain, ...(attachments ? { attachments } : {}) }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
  if (!r.ok) {
    const t = await r.text(); console.error('email failed', r.status, t);
    if (!r.status) return { ok: false, error: 'Couldn’t reach the email service. Try again in a minute.' };
    if (r.status === 401 || r.status === 403) return { ok: false, error: 'Resend rejected the key or address. With Resend’s free test sender, alerts can only go to the email you signed up to Resend with.' };
    return { ok: false, error: 'The email service returned an error (' + r.status + ').' };
  }
  return { ok: true };
}
// ---- text messages (Twilio, optional) ----
const toE164 = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '+1' + d : d.length === 11 && d[0] === '1' ? '+' + d : ''; };
async function sendText(env, to, body) {
  if (!env.TWILIO_SID || !env.TWILIO_TOKEN || !env.TWILIO_FROM) return { ok: false, off: true };
  const num = toE164(to); if (!num) return { ok: false };
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, {
    method: 'POST', headers: { authorization: 'Basic ' + btoa(env.TWILIO_SID + ':' + env.TWILIO_TOKEN), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: num, From: env.TWILIO_FROM, Body: body }),
  }).catch(() => ({ ok: false }));
  if (!r.ok) console.error('text failed', r.status);
  return { ok: !!r.ok };
}
const fmtWeek = (w) => { const a = new Date(w + 'T00:00:00Z'), b = new Date(addDays(w, 6) + 'T00:00:00Z'), m = (d) => d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }); return `${m(a)} ${a.getUTCDate()} – ${m(a) === m(b) ? '' : m(b) + ' '}${b.getUTCDate()}`; };
const usd = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// base64 data URL → bytes (receipt photos, compressed on the phone first)
function decodePhoto(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) bad('That photo couldn’t be read. Try taking it again.');
  const bin = atob(m[2]); if (bin.length > 1800000) bad('That photo is too large. Try again a little further away.');
  const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime: m[1], bytes };
}

// ---- weekly summary ----
async function weeklySummary(env, db, w, origin) {
  const end = addDays(w, 6);
  await ensureColors(db);
  const workers = await all(db.prepare("SELECT * FROM users u WHERE (u.role IN ('aide', 'helper') OR u.works = 1) AND u.active = 1 ORDER BY u.name"));
  const hours = await all(db.prepare('SELECT * FROM hours WHERE date >= ? AND date <= ? ORDER BY date').bind(w, end));
  // the pay period this Friday pays: last Friday 12 PM to this Friday 12 PM (expenses: last weekend's plus this week's up to Friday)
  const exps = (await all(db.prepare('SELECT * FROM expenses WHERE week IN (?, ?) ORDER BY date').bind(addDays(w, -7), w))).filter((e) => (e.week === w ? e.date <= addDays(w, 4) : e.date > addDays(w, -3)));
  const weeks = await all(db.prepare('SELECT * FROM weeks WHERE week = ?').bind(w));
  const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  let th = 0, tw = 0, te = 0, tp = 0;
  const rows = [];
  for (const u of workers) {
    const hs = hours.filter((h) => h.user_id === u.id), ex = exps.filter((e) => e.user_id === u.id), st = weeks.find((x) => x.user_id === u.id) || {};
    const bl = await billOf(db, u, w), sk = u.pay_via === 'sidekick';
    const per = sk ? [] : bl.period.filter((x) => x.hrs).map((x) => ({ date: x.date, hrs: x.hrs, part: x.part }));
    hs.length = 0; hs.push(...per);
    if (bl.mgmt) hs.push({ date: '', hrs: bl.mgmt, admin: true });
    const h = bl.hours, wage = bl.wages, e = bl.expenses;
    if (!h && !e) continue;
    th += h; tw += wage; te += e; if (st.paid_at) tp += (st.paid_cents || 0) / 100;
    const status = st.paid_at ? `Paid ${usd((st.paid_cents || 0) / 100)}` : st.hours_ok ? 'Approved, not paid yet' : st.hours_sub ? 'Submitted, needs approval' : 'Not submitted';
    rows.push({ name: u.name, h, wage, e, status, color: u.color || '#0071e3', dayList: hs.map((x) => [x.admin ? 'Admin hours' : day(x.date) + (x.part === 'pm' ? ' (after 12 PM)' : x.part === 'am' ? ' (before 12 PM)' : ''), Math.round(x.hrs * 100) / 100]), exList: ex.map((x) => [x.description || x.category || 'Expense', x.cents / 100]), days: hs.map((x) => `${x.admin ? 'Admin hours' : day(x.date)}: ${Math.round(x.hrs * 100) / 100} hrs`).join(', '), sidekick: u.pay_via === 'sidekick', ex: ex.map((x) => `${x.description} ${usd(x.cents / 100)}`).join(', '), rate: (u.rate_cents || 0) / 100 });
  }
  const who = await setting(db, 'title');
  const r2 = (n) => Math.round(n * 100) / 100, hrsTxt = (n) => `${r2(n)} hr${r2(n) === 1 ? '' : 's'}`;
  // One block per aide, read top to bottom: hours by day, their total, their expenses. Then everyone's total.
  const td = 'padding:4px 0;font-size:15px', tdR = td + ';text-align:right;white-space:nowrap', line = 'border-top:1px solid #e5e5ea', grey = 'color:#6e6e73';
  const rowsH = (pairs, style = '') => pairs.map(([a, b]) => `<tr><td style="${td};${style}">${htmlEsc(a)}</td><td style="${tdR};${style}">${b}</td></tr>`).join('');
  const ini = (n) => n.split(/\s+/).map((x) => x[0] || '').join('').slice(0, 2).toUpperCase();
  const card = (inner, accent) => `<div style="background:#fff;border-radius:18px;padding:16px 18px;margin:0 0 12px${accent ? ';border-top:5px solid ' + accent : ''}">${inner}</div>`;
  const badge = (c, n, size = 36) => `<div style="width:${size}px;height:${size}px;border-radius:${size / 2}px;background:${c};color:#fff;font-weight:700;font-size:${Math.round(size * 0.38)}px;line-height:${size}px;text-align:center">${htmlEsc(ini(n))}</div>`;
  const block = (r) => card(`<table style="border-collapse:collapse;width:100%;margin:0 0 8px"><tr>
      <td style="width:46px;vertical-align:middle">${badge(r.color, r.name)}</td>
      <td style="vertical-align:middle;font-size:18px;font-weight:600">${htmlEsc(r.name)}<div style="font-size:13px;font-weight:500;color:${/^Not/.test(r.status) ? '#b25000' : '#1a7f37'}">${htmlEsc(r.status)}</div></td>
      <td style="vertical-align:middle;text-align:right;white-space:nowrap"><div style="font-size:18px;font-weight:700">${usd(r.wage + r.e)}</div><div style="font-size:12px;${grey}">${r.sidekick ? 'owed · admin hours via Zelle (shifts paid by Sidekick)' : 'owed'}</div></td></tr></table>
    <table style="border-collapse:collapse;width:100%">
    ${r.h ? rowsH(r.dayList.map(([d, h]) => [d, hrsTxt(h)])) + `<tr><td style="${td};${line};font-weight:600">Hours</td><td style="${tdR};${line};font-weight:600">${hrsTxt(r.h)}${r.rate ? ` × ${usd(r.rate)} = ${usd(r.wage)}` : ''}</td></tr>` : ''}
    ${r.exList.length ? `<tr><td colspan="2" style="${td};padding-top:14px;font-size:13px;font-weight:600;letter-spacing:.03em;${grey}">EXPENSES</td></tr>${rowsH(r.exList.map(([d, c]) => [d, usd(c)]))}<tr><td style="${td};${line};font-weight:600">Expenses</td><td style="${tdR};${line};font-weight:600">${usd(r.e)}</td></tr>` : ''}
    </table>`, r.color);
  const totals = card(`<div style="font-size:18px;font-weight:600;margin:0 0 8px">Everyone</div>
    <table style="border-collapse:collapse;width:100%">
    ${rows.map((r) => `<tr><td style="${td}"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${r.color};margin-right:8px"></span>${htmlEsc(r.name)}</td><td style="${tdR}">${usd(r.wage + r.e)}</td></tr>`).join('')}
    <tr><td style="${td};${line};${grey}">Hours</td><td style="${tdR};${line};${grey}">${hrsTxt(th)}</td></tr>
    ${rowsH([['Wages', usd(tw)], ['Expenses', usd(te)]], grey)}
    <tr><td style="${td};${line};padding-top:10px;font-size:18px;font-weight:700">Total</td><td style="${tdR};${line};padding-top:10px;font-size:22px;font-weight:700;color:#0071e3">${usd(tw + te)}</td></tr></table>`, '#0071e3');
  // Christmas gifts sent, on their own and never in the totals. The email goes out Sunday 8 PM New York time (Monday 01:00 UTC), so any sent later that night land in the next week's
  const gw = [giftWeek(w), giftWeek(addDays(w, -7))].find((g) => g.from === w || addDays(g.from, 7) === w), cut = gw ? `${addDays(gw.from, 7)}T01:00:00.000Z` : '';
  const gifts = gw ? await all(db.prepare(`SELECT u.name, g.cents FROM gifts g JOIN users u ON u.id = g.user_id WHERE g.year = ? AND g.sent_at IS NOT NULL AND g.sent_at ${gw.from === w ? '<' : '>='} ? ORDER BY u.name`).bind(gw.year, cut)) : [];
  const giftSum = gifts.reduce((a, g) => a + g.cents, 0) / 100;
  const giftHtml = gifts.length ? card(`<div style="font-size:18px;font-weight:600">Christmas gifts sent</div><div style="font-size:13px;margin:0 0 8px;${grey}">Separate from pay, not included in the totals.</div><table style="border-collapse:collapse;width:100%">${rowsH(gifts.map((g) => [g.name, usd(g.cents / 100)]))}<tr><td style="${td};${line};font-weight:600">Gifts total</td><td style="${tdR};${line};font-weight:600">${usd(giftSum)}</td></tr></table>`, '#34a853') : '';
  const intro = `Pay period ${day(addDays(w, -3))}, 12 PM – ${day(addDays(w, 4))}, 12 PM${who ? ' · ' + who : ''}`;
  const head = card(`<div style="font-size:24px;font-weight:700;line-height:1.2">Weekly summary</div><div style="margin:4px 0 0;${grey}">${htmlEsc(intro)}</div>${rows.length ? '' : '<p style="margin:10px 0 0">Nobody logged hours or expenses this week.</p>'}`);
  const lines = [];
  const html = head + (rows.length ? rows.map(block).join('') + totals : '') + giftHtml;
  // plain-text copy in the same order
  const textLines = [intro, ''];
  for (const r of rows) {
    textLines.push(r.name.toUpperCase() + (r.sidekick ? ' (admin hours via Zelle; shifts paid by Sidekick)' : ''), ...(r.h ? [...r.dayList.map(([d, h]) => `  ${d}: ${hrsTxt(h)}`), `  Hours total: ${hrsTxt(r.h)}${r.rate ? ` × ${usd(r.rate)} = ${usd(r.wage)}` : ''}`] : []));
    if (r.exList.length) textLines.push('  Expenses:', ...r.exList.map(([d, c]) => `    ${d}: ${usd(c)}`), `  Expenses total: ${usd(r.e)}`);
    textLines.push(`  Owed to ${r.name.split(' ')[0]}: ${usd(r.wage + r.e)} (${r.status})`, '');
  }
  if (rows.length) textLines.push('EVERYONE', `  Hours: ${hrsTxt(th)}`, `  Wages: ${usd(tw)}`, `  Expenses: ${usd(te)}`, `  Total: ${usd(tw + te)}`);
  if (gifts.length) textLines.push('', 'CHRISTMAS GIFTS SENT (separate from pay, not in the totals)', ...gifts.map((g) => `  ${g.name}: ${usd(g.cents / 100)}`), `  Gifts total: ${usd(giftSum)}`);
  const r = await sendEmail(env, db, `Weekly summary ${fmtWeek(w)}: ${usd(tw + te)} for ${r2(th)} hours`, lines, origin + '/#week', 'summary_email', null, html, null, textLines);
  return { ...r, text: textLines };
}
// ---- year-end summary (for the accountant) ----
async function yearlyReport(db, y) {
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const users = await all(db.prepare("SELECT * FROM users u WHERE u.role = 'aide' OR u.works = 1 ORDER BY u.name"));
  const hrs = await all(db.prepare('SELECT user_id, SUM(hrs) AS h, COUNT(*) AS d FROM hours WHERE date >= ? AND date <= ? GROUP BY user_id').bind(from, to));
  const exp = await all(db.prepare('SELECT user_id, SUM(cents) AS c FROM expenses WHERE date >= ? AND date <= ? GROUP BY user_id').bind(from, to));
  const paid = await all(db.prepare('SELECT user_id, SUM(paid_cents) AS c, COUNT(*) AS n FROM weeks WHERE paid_at IS NOT NULL AND week >= ? AND week <= ? GROUP BY user_id').bind(addDays(from, -6), to));
  const mgmt = await all(db.prepare('SELECT user_id, SUM(mgmt_hrs) AS h FROM weeks WHERE week >= ? AND week <= ? GROUP BY user_id').bind(from, to)).catch(() => []);
  const gifts = await all(db.prepare('SELECT user_id, cents FROM gifts WHERE year = ? AND sent_at IS NOT NULL').bind(Number(y)));
  const rows = users.map((u) => {
    const h = hrs.find((x) => x.user_id === u.id) || {}, e = (exp.find((x) => x.user_id === u.id) || {}).c || 0, pd = paid.find((x) => x.user_id === u.id) || {};
    const mg = u.role === 'admin' ? ((mgmt.find((x) => x.user_id === u.id) || {}).h || 0) : 0;
    const hours = Math.round(((h.h || 0) + mg) * 100) / 100, wages = hours * (u.rate_cents || 0) / 100;
    return { name: u.name, phone: u.phone || '', email: u.email || '', zelle: u.zelle || '', rate: (u.rate_cents || 0) / 100, days: h.d || 0, hours, wages, expenses: e / 100, paid: (pd.c || 0) / 100, paidWeeks: pd.n || 0, gift: ((gifts.find((x) => x.user_id === u.id) || {}).cents || 0) / 100 };
  }).filter((r) => r.hours || r.expenses || r.paid || r.gift);
  const t = rows.reduce((a, r) => ({ hours: a.hours + r.hours, wages: a.wages + r.wages, expenses: a.expenses + r.expenses, paid: a.paid + r.paid, gift: a.gift + r.gift }), { hours: 0, wages: 0, expenses: 0, paid: 0, gift: 0 });
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = ['Worker,Phone,Email,Zelle,Hourly rate,Days worked,Hours,Wages (hours x rate),Expense reimbursements (not wages),Total sent by Zelle (wages + reimbursements),Weeks paid,Christmas gift (not in the total)']
    .concat(rows.map((r) => [q(r.name), q(r.phone), q(r.email), q(r.zelle), r.rate.toFixed(2), r.days, r.hours, r.wages.toFixed(2), r.expenses.toFixed(2), r.paid.toFixed(2), r.paidWeeks, r.gift.toFixed(2)].join(',')))
    .concat([['"Total"', '', '', '', '', '', Math.round(t.hours * 100) / 100, t.wages.toFixed(2), t.expenses.toFixed(2), t.paid.toFixed(2), '', t.gift.toFixed(2)].join(',')]).join('\r\n');
  return { rows, t, csv };
}
async function yearlySummary(env, db, y, origin) {
  const { rows, t, csv } = await yearlyReport(db, y), who = await setting(db, 'title');
  const lines = [`Here’s the year-end summary for ${y}${who ? ', for ' + who + '’s care' : ''}. The spreadsheet is attached, ready to forward to the accountant.`,
    `Wages: ${usd(t.wages)} for ${Math.round(t.hours * 100) / 100} hours. Expense reimbursements, kept separate because they aren’t wages: ${usd(t.expenses)}. Total sent by Zelle: ${usd(t.paid)}.`];
  if (t.gift) lines.push(`Christmas gifts, not included in those totals: ${rows.filter((r) => r.gift).map((r) => `${r.name} ${usd(r.gift)}`).join(', ')}. Total ${usd(t.gift)}.`);
  if (!rows.length) lines.push('Nobody logged hours or expenses this year.');
  const cell = 'padding:8px 10px;border-bottom:1px solid #e5e5ea;text-align:left';
  const table = rows.length ? `<table style="border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:14px"><tr style="color:#6e6e73"><th style="${cell}">Worker</th><th style="${cell}">Hours</th><th style="${cell}">Wages</th><th style="${cell}">Reimbursed expenses</th><th style="${cell}">Sent by Zelle</th>${t.gift ? `<th style="${cell}">Christmas gift (separate)</th>` : ''}</tr>` +
    rows.map((r) => `<tr><td style="${cell}"><b>${htmlEsc(r.name)}</b><div style="color:#6e6e73;font-size:12px">${r.days} days · ${usd(r.rate)}/hr</div></td><td style="${cell}">${r.hours}</td><td style="${cell}"><b>${usd(r.wages)}</b></td><td style="${cell}">${usd(r.expenses)}</td><td style="${cell}">${usd(r.paid)}</td>${t.gift ? `<td style="${cell}">${usd(r.gift)}</td>` : ''}</tr>`).join('') +
    `<tr><td style="${cell}"><b>Total</b></td><td style="${cell}"><b>${Math.round(t.hours * 100) / 100}</b></td><td style="${cell}"><b>${usd(t.wages)}</b></td><td style="${cell}"><b>${usd(t.expenses)}</b></td><td style="${cell}"><b>${usd(t.paid)}</b></td>${t.gift ? `<td style="${cell}"><b>${usd(t.gift)}</b></td>` : ''}</tr></table><p style="color:#6e6e73;font-size:13px">Wages use each worker’s current hourly rate.</p>` : '';
  const att = [{ filename: `care-log-${y}-wages.csv`, content: btoa(unescape(encodeURIComponent(csv))) }];
  return sendEmail(env, db, `${y} year-end summary: ${usd(t.wages)} in wages`, lines, origin + '/#week', 'summary_email', null, table, att);
}

// ---- hourly: warn Keighly and Josh about any time in the next 24 hours with nobody on shift ----
function nyNow() { // the care team works in New York time
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
// Christmas gifts can only be added, sent or seen during the Monday to Sunday that has December 25 in it (New York time)
function giftWeek(date = nyNow().date) {
  const year = +date.slice(0, 4), from = monday(`${year}-12-25`), to = addDays(from, 6);
  return { year, from, to, open: date >= from && date <= to };
}
export async function runGaps(env) {
  const db = env.DB; await ensureSchema(db);
  try { await hoursReminder(env, db); } catch (e) { /* never block the gap check */ }
  try { await shiftEndThanks(env, db); } catch (e) { /* never block the gap check */ }
  try { await hoursNag(env, db); } catch (e) { /* never block the gap check */ }
  const now = nyNow(), base = now.date, mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const dayIdx = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(base + 'T00:00:00Z')) / 864e5);
  const rows = await all(db.prepare('SELECT s.date, s.t_in, s.t_out, s.next_day FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND s.date >= ? AND s.date <= ?').bind(addDays(base, -2), addDays(base, 2)));
  const iv = rows.map((r) => { const a = dayIdx(r.date) * 1440 + mm(r.t_in); return [a, a + mm(r.t_out) - mm(r.t_in) + (r.next_day || r.t_out <= r.t_in ? 1440 : 0)]; }).sort((x, y) => x[0] - y[0]);
  const from = now.min, to = now.min + 1440, gaps = []; let at = from;
  for (const [a, b] of iv) { if (b <= at) continue; if (a > at) gaps.push([at, Math.min(a, to)]); at = Math.max(at, b); if (at >= to) break; }
  if (at < to) gaps.push([at, to]);
  const real = gaps.filter(([a, b]) => b - a >= 15 && a < to);
  if (!real.length) return;
  const label = (m) => { const d = addDays(base, Math.floor(m / 1440)), t = ((m % 1440) + 1440) % 1440, h = Math.floor(t / 60), mi = t % 60;
    const day = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    return `${day} ${h % 12 || 12}${mi ? ':' + String(mi).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
  const fresh = [];
  for (const [a, b] of real) { // tell people once per gap
    const k = `${addDays(base, Math.floor(a / 1440))}@${((a % 1440) + 1440) % 1440}`;
    if (await db.prepare('SELECT 1 FROM gap_alerts WHERE k = ?').bind(k).first()) continue;
    await db.prepare('INSERT INTO gap_alerts (k, at) VALUES (?, ?)').bind(k, new Date().toISOString()).run();
    fresh.push(`${label(a)} – ${label(b).replace(/^\w+ /, (x) => (label(a).startsWith(x) ? '' : x))}`);
  }
  await db.prepare('DELETE FROM gap_alerts WHERE at < ?').bind(new Date(Date.now() - 8 * 864e5).toISOString()).run();
  if (!fresh.length) return;
  const who = await all(db.prepare("SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'payer')"));
  const origin = env.SITE_URL || 'https://care-log.caseyzane.workers.dev';
  await pushTo(db, origin, who.map((u) => ({ user: u.id, title: fresh.length > 1 ? 'Nobody is scheduled for some hours' : 'Nobody is scheduled', body: fresh.slice(0, 3).join(', ') + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : '') + ' (next 24 hours)', url: '/#schedule', tag: 'gap' })));
}

// ---- Fridays at 5 PM New York time: remind anyone who worked this week to submit their hours ----
const REMIND = {
  en: ['Time to submit your hours', 'Open the care log and tap “Submit my week” so Josh can pay you.'],
  ka: ['დროა გაგზავნო შენი საათები', 'გახსენი აპი და დააჭირე „ჩემი კვირის გაგზავნა“, რომ ჯოშმა გადაგიხადოს.'],
  he: ['הגיע הזמן לשלוח את השעות', 'פתחו את האפליקציה ולחצו „שליחת השבוע שלי“ כדי שג׳וש ישלם לכם.'],
};
const ADMIN_REMIND = ['Time to submit your admin hours', 'Open the care log, add your admin hours for the week and tap “Submit my week” so Josh can pay you.'];
// ---- when a shift ends: thank the person and remind them to enter their hours (once per shift) ----
const THANKS = {
  en: (n) => [`Thanks for your help, ${n}!`, 'Remember to enter your hours :)'],
  ka: (n) => [`მადლობა დახმარებისთვის, ${n}!`, 'არ დაგავიწყდეს საათების შეყვანა :)'],
};
export async function shiftEndThanks(env, db, nowOverride) {
  const now = nowOverride || nyNow(), mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const dayIdx = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(now.date + 'T00:00:00Z')) / 864e5);
  const rows = await all(db.prepare("SELECT s.id, s.user_id, s.date, s.t_in, s.t_out, s.next_day, u.name, u.lang FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND COALESCE(u.pay_via, '') != 'sidekick' AND s.date >= ? AND s.date <= ?").bind(addDays(now.date, -3), now.date));
  const out = [];
  for (const r of rows) {
    const end = dayIdx(r.date) * 1440 + mm(r.t_out) + (r.next_day || r.t_out <= r.t_in ? 1440 : 0);
    if (end > now.min || end < now.min - 90) continue; // ended in the last hour and a half
    const k = 'end:' + r.id;
    if (await db.prepare('SELECT 1 FROM gap_alerts WHERE k = ?').bind(k).first()) continue;
    await db.prepare('INSERT INTO gap_alerts (k, at) VALUES (?, ?)').bind(k, new Date().toISOString()).run();
    if (await db.prepare('SELECT 1 FROM hours WHERE user_id = ? AND date = ?').bind(r.user_id, r.date).first()) continue; // already entered
    const t = (THANKS[r.lang] || THANKS.en)(r.name.split(' ')[0]);
    out.push({ user: r.user_id, title: t[0], body: t[1], url: '/?week=' + r.date + '#hours', tag: 'end-' + r.id });
  }
  if (out.length) await pushTo(db, env.SITE_URL || 'https://care-log.caseyzane.workers.dev', out);
  return { sent: out.length };
}
// ---- hours still missing after a shift: a reminder every 6 hours, only 9 AM–9 PM New York time ----
const NAG = {
  en: (days) => ['Don’t forget your hours', `You haven’t entered your hours for ${days} yet.`],
  ka: (days) => ['არ დაგავიწყდეს საათები', `${days} — საათები ჯერ არ შეგიყვანია.`],
};
const KA_DAY = ['კვ', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'], EN_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Shifts Josh and Casey should chase: ended 6+ hours ago with no hours entered,
// or hours entered but the week still not submitted once Friday 12 PM (pay day) has passed
async function missingHours(db, from, to) {
  const now = nyNow(), mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const dayIdx = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(now.date + 'T00:00:00Z')) / 864e5);
  const last = to < now.date ? to : now.date;
  if (from > last) return [];
  // Keighly's shift hours go through Sidekick; her admin hours show as a chip on her Overview row instead
  const rows = await all(db.prepare("SELECT s.id, s.user_id, s.date, s.t_in, s.t_out, s.next_day, u.name FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND COALESCE(u.pay_via, '') != 'sidekick' AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.t_in").bind(from, last));
  const logged = new Set((await all(db.prepare('SELECT user_id, date FROM hours WHERE date >= ? AND date <= ? AND hrs > 0').bind(from, last))).map((x) => x.user_id + '|' + x.date));
  const sent = new Set((await all(db.prepare('SELECT user_id, week FROM weeks WHERE week >= ? AND week <= ? AND hours_sub IS NOT NULL').bind(monday(from), last))).map((x) => x.user_id + '|' + x.week));
  const out = [];
  for (const r of rows) {
    const end = dayIdx(r.date) * 1440 + mm(r.t_out) + (r.next_day || r.t_out <= r.t_in ? 1440 : 0);
    if (end + 360 > now.min) continue; // still going, or just ended
    const w = monday(r.date), sub = sent.has(r.user_id + '|' + w), late = r.date >= addDays(w, 4);
    if (!logged.has(r.user_id + '|' + r.date)) { if (!sub || late) out.push({ ...r, flag: 'none' }); }
    else if (!sub && dayIdx(addDays(w, 4)) * 1440 + 720 <= now.min) out.push({ ...r, flag: 'unsent' });
  }
  return out.sort((p, q) => p.date.localeCompare(q.date));
}
// ---- overlapping hours: two people's start-to-end times can't cover the same minutes (it would pay twice) ----
const dayNo = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5);
async function overlapsIn(db, from, to, uid) {
  const rows = await all(db.prepare('SELECT h.user_id, h.date, h.m_in, h.m_out, u.name FROM hours h JOIN users u ON u.id = h.user_id WHERE h.m_in IS NOT NULL AND h.m_out IS NOT NULL AND h.hrs > 0 AND u.active = 1 AND h.date >= ? AND h.date <= ? ORDER BY h.date').bind(addDays(from, -2), addDays(to, 2)));
  for (const r of rows) { r.a = dayNo(r.date) * 1440 + r.m_in; r.b = dayNo(r.date) * 1440 + r.m_out; }
  rows.sort((x, y) => x.a - y.a);
  const out = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length && rows[j].a < rows[i].b; j++) {
    const x = rows[i], y = rows[j]; if (x.user_id === y.user_id) continue;
    if (uid && x.user_id !== uid && y.user_id !== uid) continue;
    if (!((x.date >= from && x.date <= to) || (y.date >= from && y.date <= to))) continue;
    const pick = (r) => ({ id: r.user_id, name: r.name, date: r.date, m_in: r.m_in, m_out: r.m_out });
    out.push({ date: y.date, mins: Math.min(x.b, y.b) - y.a, a: pick(x), b: pick(y) });
  }
  if (out.length) { // notes the aides left for Keighly when they submitted anyway
    const ns = await all(db.prepare('SELECT * FROM overlap_notes WHERE week >= ? AND week <= ?').bind(monday(addDays(from, -7)), monday(addDays(to, 7)))).catch(() => []);
    const pw = (d) => (d >= addDays(monday(d), 4) ? addDays(monday(d), 7) : monday(d)); // the pay week a day's hours are submitted with
    for (const o of out) for (const k of ['a', 'b']) { const x = o[k], n = ns.find((r) => r.user_id === x.id && (r.week === monday(x.date) || r.week === pw(x.date))); if (n) x.note = n.en || n.note; }
  }
  return out;
}
// the pay period a Monday week pays: last Friday (after 12 PM) to this Friday (before 12 PM)
const periodOverlaps = (db, w, uid) => overlapsIn(db, addDays(w, -3), addDays(w, 4), uid);
const olBlock = (o) => `${o.a.name.split(' ')[0]}’s and ${o.b.name.split(' ')[0]}’s hours overlap on ${new Date(o.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}. Keighly needs to fix them before they can be approved or paid.`;
// Hours to chase on the Overview: shifts from Monday to Friday before 12 PM of the week being viewed, once Friday 12 PM has passed
async function payPeriodMissing(db, w) {
  const now = nyNow(), fri = addDays(w, 4), closed = (f) => now.date > f || (now.date === f && now.min >= 720);
  if (!closed(fri)) return [];
  return (await missingHours(db, w, fri)).filter((m) => m.date < fri || m.t_in < '12:00'); // Friday afternoon and the weekend belong to next week
}
export async function hoursNag(env, db, nowOverride) {
  const now = nowOverride || nyNow(), mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  if (now.min < 9 * 60 || now.min >= 21 * 60) return { quiet: true };
  const dayIdx = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(now.date + 'T00:00:00Z')) / 864e5);
  const rows = await all(db.prepare("SELECT s.id, s.user_id, s.date, s.t_in, s.t_out, s.next_day, u.lang FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND COALESCE(u.pay_via, '') != 'sidekick' AND s.date >= ? AND s.date <= ? ORDER BY s.date").bind(addDays(now.date, -7), now.date));
  const due = {};
  for (const r of rows) {
    const end = dayIdx(r.date) * 1440 + mm(r.t_out) + (r.next_day || r.t_out <= r.t_in ? 1440 : 0);
    if (end + 360 > now.min) continue; // ended less than 6 hours ago (the thank-you already reminded them)
    if (await db.prepare('SELECT 1 FROM hours WHERE user_id = ? AND date = ?').bind(r.user_id, r.date).first()) continue;
    if ((await weekStatus(db, r.user_id, monday(r.date))).hours_sub) continue; // week already sent in
    (due[r.user_id] = due[r.user_id] || { lang: r.lang, dates: [] }).dates.push(r.date);
  }
  const out = [];
  for (const [uid, x] of Object.entries(due)) {
    const k = 'nag:' + uid, last = await db.prepare('SELECT at FROM gap_alerts WHERE k = ?').bind(k).first();
    if (last && Date.now() - Date.parse(last.at) < 6 * 36e5 - 5 * 6e4) continue; // every 6 hours
    await db.prepare('INSERT INTO gap_alerts (k, at) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET at = excluded.at').bind(k, new Date().toISOString()).run();
    const ka = x.lang === 'ka', names = x.dates.map((d) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return ka ? `${KA_DAY[w]} ${+d.slice(8)}.${d.slice(5, 7)}` : `${EN_DAY[w]} ${+d.slice(5, 7)}/${+d.slice(8)}`; });
    const days = names.length > 1 ? names.slice(0, -1).join(', ') + (ka ? ' და ' : ' and ') + names[names.length - 1] : names[0];
    const t = (NAG[x.lang] || NAG.en)(days);
    out.push({ user: uid, title: t[0], body: t[1], url: '/?week=' + x.dates[0] + '#hours', tag: 'nag-' + uid });
  }
  if (out.length) await pushTo(db, env.SITE_URL || 'https://care-log.caseyzane.workers.dev', out);
  return { sent: out.length };
}
export async function hoursReminder(env, db, force) {
  const now = nyNow(), dow = new Date(now.date + 'T12:00:00Z').getUTCDay();
  if (!force && (dow !== 5 || Math.floor(now.min / 60) !== 17)) return { skipped: true };
  const w = monday(now.date), key = 'hrsremind:' + w;
  if (!force && (await setting(db, key))) return { skipped: true };
  const people = await all(db.prepare("SELECT DISTINCT u.id, u.lang, u.role FROM users u JOIN shifts s ON s.user_id = u.id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND u.role != 'admin' AND s.date >= ? AND s.date <= ? UNION SELECT u.id, u.lang, u.role FROM users u WHERE u.active = 1 AND u.role = 'admin'").bind(w, addDays(w, 6)));
  const due = [];
  for (const u of people) if (!(await weekStatus(db, u.id, w)).hours_sub) due.push(u);
  if (!force) await putSetting(db, key, new Date().toISOString());
  const origin = env.SITE_URL || 'https://care-log.caseyzane.workers.dev';
  await pushTo(db, origin, due.map((u) => { const t = u.role === 'admin' ? ADMIN_REMIND : REMIND[u.lang] || REMIND.en; return { user: u.id, title: t[0], body: t[1], url: '/#hours', tag: 'hours-' + w }; }));
  return { sent: due.length };
}

export async function runWeekly(env) {
  const db = env.DB; await ensureSchema(db);
  const now = new Date(), origin0 = env.SITE_URL || 'https://care-log.caseyzane.workers.dev', py = now.getUTCFullYear() - 1;
  if (now.getUTCMonth() === 0 && (await setting(db, 'yearly_sent')) !== String(py)) { const yr = await yearlySummary(env, db, py, origin0); if (yr.ok) await putSetting(db, 'yearly_sent', String(py)); }
  const w = monday(addDays(new Date().toISOString().slice(0, 10), -1));
  if ((await setting(db, 'summary_week')) === w) return;
  const origin = env.SITE_URL || 'https://care-log.caseyzane.workers.dev';
  const r = await weeklySummary(env, db, w, origin);
  if (r.ok) await putSetting(db, 'summary_week', w);
}

// ---- read a receipt photo (Cloudflare Workers AI, optional) ----
/* ---- translation between English and Georgian (Workers AI), cached in D1 ---- */
const KA = new RegExp('[\\u10A0-\\u10FF]'), HE = new RegExp('[\\u0590-\\u05FF]');
const langOf = (t) => (KA.test(t) ? 'ka' : HE.test(t) ? 'he' : 'en');
const okTr = (out, to) => !!out && (to === 'ka' ? KA.test(out) : to === 'he' ? HE.test(out) : /[A-Za-z]/.test(out) && !KA.test(out) && !HE.test(out));
async function aiTranslate(env, t, to) {
  const from = langOf(t) === to ? 'en' : langOf(t), L = { en: 'English', ka: 'Georgian', he: 'Hebrew' };
  try {
    const r = await env.AI.run('@cf/meta/llama-4-scout-17b-16e-instruct', { messages: [
      { role: 'system', content: `You translate short messages written by a home care team looking after an elderly woman. Translate the user's text from ${L[from]} to ${L[to]}. Keep people's names, numbers, times and money amounts exactly as they are. Keep the tone plain and friendly. Reply with only the translation.` },
      { role: 'user', content: t }], max_tokens: 1000, temperature: 0 });
    const o = String(typeof r?.response === 'string' ? r.response : r?.response?.text || r?.result?.response || '').trim().replace(new RegExp('^["\\u201C]|["\\u201D]$', 'g'), '');
    if (okTr(o, to)) return o;
  } catch (e) { /* fall back below */ }
  try {
    const r = await env.AI.run('@cf/meta/m2m100-1.2b', { text: t, source_lang: from, target_lang: to });
    const o = String(r?.translated_text || '').trim();
    if (okTr(o, to) && !/^ERROR/.test(o)) return o;
  } catch (e) { /* give up */ }
  return null;
}
async function translate(env, db, texts, to) {
  const out = [];
  for (const t of texts) {
    const src = String(t || '').slice(0, 2000);
    const needs = to === 'en' ? KA.test(src) || HE.test(src) : (/[A-Za-z]{2}/.test(src) || KA.test(src) || HE.test(src)) && langOf(src) !== to;
    if (!src.trim() || !needs || !env.AI) { out.push(src); continue; }
    const k = await sha(to + '|' + src);
    const hit = await db.prepare('SELECT out FROM tr_cache WHERE k = ?').bind(k).first();
    if (hit) { out.push(hit.out); continue; }
    const o = await aiTranslate(env, src, to);
    if (o) await db.prepare('INSERT OR REPLACE INTO tr_cache (k, out, at) VALUES (?, ?, ?)').bind(k, o, new Date().toISOString()).run();
    out.push(o || src);
  }
  return out;
}
const trOne = async (env, db, t, to) => (to === 'ka' ? (await translate(env, db, [t], 'ka'))[0] : t);

async function readReceipt(env, dataUrl) {
  if (!env.AI) return null;
  const prompt = 'This is a photo of a store receipt. Reply with only JSON like {"total": 12.34, "store": "CVS", "date": "2026-11-26"}. "total" is the final amount paid as a number. Use null for anything you cannot read.';
  const tries = [
    () => env.AI.run('@cf/meta/llama-4-scout-17b-16e-instruct', { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }], max_tokens: 200 }),
    () => env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }], max_tokens: 200 }),
    () => { const bin = atob(dataUrl.split(',')[1]); return env.AI.run('@cf/llava-hf/llava-1.5-7b-hf', { image: Array.from(bin, (c) => c.charCodeAt(0)), prompt, max_tokens: 200 }); },
  ];
  for (const t of tries) {
    try {
      const r = await t(); const out = String(r?.response ?? r?.description ?? (typeof r === 'string' ? r : JSON.stringify(r || '')));
      let j = null; const m = out.match(/\{[\s\S]*\}/); if (m) { try { j = JSON.parse(m[0]); } catch (e) { j = null; } }
      let total = j && j.total != null ? Number(String(j.total).replace(/[^0-9.]/g, '')) : null;
      if (!(total > 0)) { const mm = out.match(/total[^0-9]{0,20}(\d+[.,]\d{2})/i); total = mm ? Number(mm[1].replace(',', '.')) : null; }
      if (total > 0 && total < 100000) return { total: Math.round(total * 100) / 100, store: j && typeof j.store === 'string' ? j.store.slice(0, 60) : '', date: j && isDate(j.date) ? j.date : '' };
    } catch (e) { console.error('receipt read failed', String(e)); }
  }
  return null;
}

async function route(req, db, p, url, env, ctx) {
  const key = req.method + ' ' + (p[0] || '');
  const q = url.searchParams;
  const b = req.method === 'GET' ? {} : await req.json().catch(() => bad('Bad request.'));
  const userCount = async () => (await db.prepare('SELECT COUNT(*) AS n FROM users').first()).n;
  const title = () => setting(db, 'title');

  // ---- public ----
  if (key === 'GET status') return json({ needsSetup: !(await userCount()), title: await title() });
  if (key === 'POST setup') {
    if (await userCount()) fail(403, 'This site is already set up.');
    const u = await createUser(db, b, 'owner');
    return json({ user: pub(u) }, 200, { 'set-cookie': await startSession(db, u.id) });
  }
  // The home screen app on an iPhone doesn't share Safari's sign-in, so the install
  // screen hands it a one-time key in its start address. Used once, gone in a day.
  if (key === 'GET manifest') {
    const k = String(q.get('k') || '');
    return new Response(JSON.stringify({ name: 'Care Log', short_name: 'Care Log', start_url: /^[a-f0-9]{64}$/.test(k) ? '/?k=' + k : '/', scope: '/', display: 'standalone', background_color: '#f5f5f7', theme_color: '#f5f5f7',
      icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-store' } });
  }
  if (key === 'POST carryin') {
    const k = String(b.k || '');
    if (!/^[a-f0-9]{64}$/.test(k)) fail(400, 'This link isn’t valid.');
    const id = await sha(k);
    const c = await db.prepare('SELECT c.user_id FROM carry c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND c.expires > ? AND u.active = 1').bind(id, Date.now()).first();
    await db.prepare('DELETE FROM carry WHERE id = ? OR expires < ?').bind(id, Date.now()).run();
    if (!c) fail(410, 'Please sign in.');
    return json({ ok: true }, 200, { 'set-cookie': await startSession(db, c.user_id) });
  }
  if (key === 'POST clienterr') { // the app reports its own crashes (works before sign-in too), so a frozen phone can be diagnosed
    const u = await currentUser(db, req).catch(() => null);
    await db.prepare('CREATE TABLE IF NOT EXISTS client_errors (at TEXT, user_id TEXT, ua TEXT, msg TEXT)').run();
    await db.prepare('INSERT INTO client_errors (at, user_id, ua, msg) VALUES (?, ?, ?, ?)').bind(new Date().toISOString(), u ? u.id : '', String(req.headers.get('user-agent') || '').slice(0, 300), String(b.msg || '').slice(0, 1000)).run();
    await db.prepare('DELETE FROM client_errors WHERE rowid NOT IN (SELECT rowid FROM client_errors ORDER BY at DESC LIMIT 300)').run();
    return json({ ok: true });
  }
  if (key === 'POST login') {
    const username = uname(b.username), pw = String(b.password || '');
    const since = Date.now() - 15 * 60 * 1000;
    const fails = (await db.prepare('SELECT COUNT(*) AS n FROM login_fail WHERE username = ? AND at > ?').bind(username, since).first()).n;
    if (fails >= 8) fail(429, 'Too many tries. Wait 15 minutes, or ask the family to reset your password.');
    // either their username or their first and last name signs them in
    const cands = (await db.prepare("SELECT * FROM users WHERE active = 1 AND (username = ? OR lower(replace(trim(name), '  ', ' ')) = ?) LIMIT 5").bind(username, username).all()).results;
    let u = null;
    for (const c of cands) if (same(await pbkdf2(pw, c.salt), c.pass)) { u = c; break; }
    if (!cands.length) await pbkdf2(pw, 'no-user-salt');
    if (!u) {
      await db.prepare('INSERT INTO login_fail (username, at) VALUES (?, ?)').bind(username, Date.now()).run();
      fail(401, 'That name and password don’t match.');
    }
    await db.batch([
      db.prepare('DELETE FROM login_fail WHERE username = ? OR at < ?').bind(username, since),
      db.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
    ]);
    return json({ user: pub(u) }, 200, { 'set-cookie': await startSession(db, u.id) });
  }
  if (key === 'GET invite' || key === 'POST join') {
    const tok = String((key === 'GET invite' ? p[1] : b.token) || '');
    if (!/^[a-f0-9]{48}$/.test(tok)) fail(404, 'This invite link isn’t valid.');
    const inv = await db.prepare('SELECT * FROM invites WHERE id = ?').bind(await sha(tok)).first();
    if (!inv || inv.used_at) fail(410, 'This invite has already been used. Sign in instead, or ask Josh for a new link.');
    if (inv.expires < Date.now()) fail(410, 'This invite has expired. Ask Josh to send a new one.');
    const ilang = ['ka', 'he'].includes(b.lang || inv.lang) ? (b.lang || inv.lang) : 'en';
    if (key === 'GET invite') return json({ name: inv.name, title: await title(), lang: ['ka', 'he'].includes(inv.lang) ? inv.lang : 'en', role: inv.role || 'aide' });
    const role = ['admin', 'helper'].includes(inv.role) ? inv.role : 'aide';
    const u = await createUser(db, { name: inv.name, username: b.username, password: b.password, phone: inv.phone, rate: inv.rate_cents / 100, zelle: inv.zelle }, role);
    if (role === 'admin') await db.prepare('UPDATE users SET works = 1 WHERE id = ?').bind(u.id).run();
    await db.batch([db.prepare('UPDATE users SET email = ?, lang = ? WHERE id = ?').bind(inv.email || '', ilang, u.id), db.prepare('UPDATE invites SET used_at = ? WHERE id = ?').bind(new Date().toISOString(), inv.id)]);
    return json({ user: pub({ ...u, works: role === 'admin' ? 1 : u.works, lang: ilang }) }, 200, { 'set-cookie': await startSession(db, u.id) });
  }
  if (key === 'POST logout') {
    const t = cookieToken(req);
    if (t) await db.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  }

  // ---- signed in ----
  let me = await currentUser(db, req);
  if (!me) fail(401, 'Please sign in.');
  // Casey can preview the app as anyone else, read-only
  const viewAs = req.headers.get('x-view-as');
  if (viewAs && me.role === 'owner' && viewAs !== me.id) {
    const t = viewAs === 'preview-helper' ? { id: 'preview-helper', name: 'Eva (preview)', role: 'helper', lang: 'he', active: 1, guided: 1, rate: 0, zelle: '', works: 0 }
      : await db.prepare('SELECT * FROM users WHERE id = ?').bind(viewAs).first();
    if (t) {
      // Casey can work in anyone's version (schedule, hours, receipts, approvals), but never speaks or signs in as them
      const personal = ['POST seen', 'POST chat', 'PATCH chat', 'DELETE chat', 'POST notes', 'POST pushsub', 'POST pushtest', 'POST lang', 'POST guided', 'POST password', 'POST logout', 'POST carry', 'POST carryin'];
      if (req.method !== 'GET' && (t.id === 'preview-helper' || personal.includes(key))) fail(403, key.includes('chat') || key === 'POST notes' ? 'Messages can’t be sent as someone else. Switch back to Me to write.' : 'Switch back to Me for that.');
      me = t;
    }
  }
  if (key === 'GET pushkey') return json({ key: (await vapidKeys(db)).pub });
  if (key === 'POST pushsub') {
    const ep = String(b.endpoint || ''), k = b.keys || {};
    if (!/^https:\/\//.test(ep) || ep.length > 1000 || !k.p256dh || !k.auth) bad('That notification setup didn’t work.');
    await db.prepare('INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth').bind(ep, me.id, String(k.p256dh).slice(0, 200), String(k.auth).slice(0, 100), new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (key === 'POST pushtest') { ctx.waitUntil(pushTo(db, url.origin, [{ user: me.id, title: 'Care Log', body: me.lang === 'ka' ? 'შეტყობინებები ჩართულია.' : 'Notifications are on.', tag: 'test' }])); return json({ ok: true }); }
  if (key === 'POST carry') {
    const k = rand(32);
    await db.prepare('INSERT INTO carry (id, user_id, expires) VALUES (?, ?, ?)').bind(await sha(k), me.id, Date.now() + 86400000).run();
    return json({ k });
  }

  const R = me.role, isOwner = R === 'owner', canSchedule = isOwner || R === 'admin', canApprove = isOwner || R === 'payer', canPay = R === 'payer' || isOwner, canTeam = isOwner || R === 'payer';
  const isHelper = R === 'helper', admin = R !== 'aide' && !isHelper;
  // pay rates and Zelle details: only Josh, Casey and the worker themself see them
  const see = (u) => (canTeam || u.id === me.id ? pub(u) : { ...pub(u), rate: 0, zelle: '' });
  const need = (ok, msg) => { if (!ok) fail(403, msg || 'Your account can’t do that.'); };
  const adminOnly = () => need(admin, 'Only a family account can do that.');
  const who = (v) => (canApprove && v ? String(v) : me.id);

  switch (key) {
    case 'GET me': return json({ user: { ...see(me), isOwner, canSchedule, canApprove, canPay, canTeam, guided: !!me.guided }, title: await title(), ...(admin ? { alertEmail: await setting(db, 'alert_email'), summaryEmail: await setting(db, 'summary_email'), emailCc: await setting(db, 'email_cc'), emailReady: !!(env.GMAIL_APP_PASSWORD || (env.EMAIL && env.MAIL_FROM) || env.RESEND_API_KEY) } : {}) });

    case 'POST password': {
      if (!same(await pbkdf2(String(b.current || ''), me.salt), me.pass)) bad('Your current password isn’t right.');
      const next = String(b.next || ''); if (next.length < 8) bad('Use at least 8 characters.');
      const salt = rand(16);
      await db.prepare('UPDATE users SET salt = ?, pass = ? WHERE id = ?').bind(salt, await pbkdf2(next, salt), me.id).run();
      await db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(me.id, await sha(cookieToken(req))).run();
      return json({ ok: true });
    }

    case 'GET users': adminOnly(); {
      // Casey sees who has the app on their phone (opened from the home screen, or turned on notifications, which needs the app) and when they last used it
      const pushed = canTeam ? new Set((await all(db.prepare('SELECT DISTINCT user_id FROM push_subs'))).map((r) => r.user_id)) : new Set();
      return json({ users: (await all(db.prepare('SELECT * FROM users ORDER BY active DESC, role DESC, name'))).map((u) => (canTeam ? { ...see(u), app: !!u.app_at || pushed.has(u.id), seen_at: u.seen_at || '', notif: u.notif === 'granted' ? (pushed.has(u.id) ? 'on' : 'off') : u.notif ? 'off' : (pushed.has(u.id) ? 'on' : '') } : see(u))) });
    }
    case 'GET clienterr': { // Casey: the app's own crash reports, newest first
      need(me.role === 'owner', 'Only Casey can see this.');
      const rows = await all(db.prepare('SELECT e.*, u.name FROM client_errors e LEFT JOIN users u ON u.id = e.user_id ORDER BY at DESC LIMIT 100')).catch(() => []);
      return json({ errors: rows, devices: await all(db.prepare("SELECT name, ua, seen_at FROM users WHERE ua != ''")).catch(() => []) });
    }
    case 'POST seen': { // the app checks in when it opens
      const now = new Date().toISOString();
      await db.prepare(b.app ? 'UPDATE users SET seen_at = ?, app_at = ? WHERE id = ?' : 'UPDATE users SET seen_at = ? WHERE id = ?').bind(...(b.app ? [now, now, me.id] : [now, me.id])).run();
      if (['granted', 'denied', 'default', 'none'].includes(b.notif)) await db.prepare('UPDATE users SET notif = ? WHERE id = ?').bind(b.notif, me.id).run().catch(() => {});
      await db.prepare('UPDATE users SET ua = ? WHERE id = ?').bind(String(req.headers.get('user-agent') || '').slice(0, 300), me.id).run().catch(() => {}); // which phone and iOS/Android version
      return json({ ok: true });
    }
    case 'POST users': {
      need(canTeam, 'Only Josh or Casey can add people.');
      const role = isOwner && ROLES.includes(b.role) && b.role !== 'owner' ? b.role : 'aide';
      const nu = await createUser(db, b, role);
      if (b.works && role !== 'aide') await db.prepare('UPDATE users SET works = 1 WHERE id = ?').bind(nu.id).run();
      return json({ user: pub(await db.prepare('SELECT * FROM users WHERE id = ?').bind(nu.id).first()) });
    }
    case 'PATCH users': {
      need(canTeam, 'Only Josh or Casey can change accounts.');
      const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(p[1] || '').first(); if (!u) fail(404, 'Not found.');
      if (!isOwner && u.role !== 'aide' && !(u.role === 'admin' && u.works) && u.id !== me.id) fail(403, 'Only Casey can change family accounts.');
      const name = b.name !== undefined ? text(b.name, 60) : u.name; if (!name) bad('Enter a name.');
      const phone = b.phone !== undefined ? text(b.phone, 30) : u.phone;
      const rate = b.rate !== undefined ? Math.round(Math.max(0, Math.min(1000, Number(b.rate) || 0)) * 100) : u.rate_cents;
      let active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
      if (u.id === me.id) active = 1;
      const zelle = b.zelle !== undefined ? text(b.zelle, 100) : (u.zelle || '');
      let role = u.role;
      if (b.role !== undefined && b.role !== u.role) { need(isOwner, 'Only Casey can change roles.'); if (u.role === 'owner' || !ROLES.includes(b.role) || b.role === 'owner') bad('That role can’t be changed.'); role = b.role; }
      const email = b.email !== undefined ? text(b.email, 200) : (u.email || '');
      let works = u.works || 0; if (b.works !== undefined) { need(isOwner, 'Only Casey can change that.'); works = b.works ? 1 : 0; }
      const payVia = b.payVia !== undefined ? (b.payVia === 'sidekick' ? 'sidekick' : 'zelle') : (u.pay_via || '');
      await db.prepare('UPDATE users SET name = ?, phone = ?, rate_cents = ?, active = ?, zelle = ?, role = ?, email = ?, works = ?, pay_via = ? WHERE id = ?').bind(name, phone, rate, active, zelle, role, email, works, payVia, u.id).run();
      if (b.password) {
        const pw = String(b.password); if (pw.length < 8) bad('Passwords need at least 8 characters.');
        const salt = rand(16);
        await db.prepare('UPDATE users SET salt = ?, pass = ? WHERE id = ?').bind(salt, await pbkdf2(pw, salt), u.id).run();
      }
      if (b.password || !active) await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run();
      return json({ user: pub(await db.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first()) });
    }

    case 'GET shifts': {
      const from = isDate(q.get('from')) ? q.get('from') : '0000-01-01';
      const to = isDate(q.get('to')) ? q.get('to') : '9999-12-31';
      // aides can see the team calendar (who works when) but not other people's shift notes
      const team = (admin || q.get('team')) && !q.get('user');
      const rows = team
        ? await all(db.prepare('SELECT s.*, u.name FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.date >= ? AND s.date <= ? AND u.active = 1 ORDER BY s.date, s.t_in LIMIT 500').bind(from, to))
        : await all(db.prepare('SELECT * FROM shifts WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, t_in LIMIT 200').bind(who(q.get('user')), from, to));
      if (canApprove && team) { const miss = new Map((await missingHours(db, from === '0000-01-01' ? addDays(nyNow().date, -60) : from, to)).map((x) => [x.id, x.flag])); for (const r of rows) if (miss.has(r.id)) r.flag = miss.get(r.id); }
      return json({ shifts: admin ? rows : rows.map((x) => (x.user_id === me.id ? x : { ...x, note: '' })) });
    }
    case 'POST shifts': {
      need(canSchedule, 'Only Keighly or Casey can change the schedule.');
      const u = await db.prepare("SELECT id FROM users WHERE id = ? AND active = 1").bind(String(b.user_id || '')).first();
      if (!u) bad('Pick who the shift is for.');
      if (!isDate(b.date)) bad('Pick a date.');
      if (!isTime(b.t_in) || !isTime(b.t_out)) bad('Enter a start and end time.');
      const reps = Math.max(1, Math.min(53, parseInt(b.repeat) || 1)), step = +b.every === 14 ? 14 : 7;
      const series = reps > 1 ? (b.from_id ? ((await db.prepare('SELECT series FROM shifts WHERE id = ?').bind(String(b.from_id)).first())?.series || rand(8)) : rand(8)) : text(b.series, 20);
      if (reps > 1 && b.from_id) await db.prepare('UPDATE shifts SET series = ? WHERE id = ?').bind(series, String(b.from_id)).run();
      const nd = b.next_day || b.t_out <= b.t_in ? 1 : 0; // ends the next morning (or later, like a 10am-11am double)
      // repeating weekly: skip any week where this person already has the same start time that day
      const dates = Array.from({ length: reps }, (_, i) => addDays(b.date, step * i));
      const have = reps > 1 ? new Set((await all(db.prepare('SELECT date FROM shifts WHERE user_id = ? AND t_in = ? AND date >= ? AND date <= ?').bind(u.id, b.t_in, dates[0], dates[dates.length - 1]))).map((r) => r.date)) : new Set();
      const todo = dates.filter((d) => !have.has(d)), ids = todo.map(() => rand(8));
      if (todo.length) await db.batch(todo.map((d, i) => db.prepare('INSERT INTO shifts (id, user_id, date, t_in, t_out, note, next_day, series) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(ids[i], u.id, d, b.t_in, b.t_out, text(b.note, 200), nd, series || '')));
      return json({ ok: true, added: todo.length, id: ids[0] });
    }
    case 'DELETE shifts': need(canSchedule, 'Only Keighly or Casey can change the schedule.');
      if (q.get('future')) { // stop repeating: remove the later copies, keep this one
        const s0 = await db.prepare('SELECT series, date FROM shifts WHERE id = ?').bind(p[1] || '').first();
        if (s0 && s0.series) { const r = await db.prepare('DELETE FROM shifts WHERE series = ? AND date > ?').bind(s0.series, s0.date).run(); await db.prepare("UPDATE shifts SET series = '' WHERE id = ?").bind(p[1]).run(); return json({ ok: true, removed: r.meta?.changes || 0 }); }
        return json({ ok: true, removed: 0 });
      }
      await db.prepare('DELETE FROM shifts WHERE id = ?').bind(p[1] || '').run(); return json({ ok: true });

    case 'GET week': {
      const uid = who(q.get('user'));
      const w = monday(isDate(q.get('week')) ? q.get('week') : new Date().toISOString().slice(0, 10));
      const u = uid === me.id && me.id === 'preview-helper' ? me : await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first(); if (!u) fail(404, 'Not found.');
      const days = {};
      for (const d of await all(db.prepare('SELECT * FROM hours WHERE user_id = ? AND date >= ? AND date <= ?').bind(uid, w, addDays(w, 6)))) days[d.date] = d.hrs;
      // start and end times (minutes from that day's midnight) for last Friday through Sunday
      const tm = {}; for (const d of await all(db.prepare('SELECT date, m_in, m_out FROM hours WHERE user_id = ? AND date >= ? AND date <= ? AND m_in IS NOT NULL').bind(uid, addDays(w, -3), addDays(w, 6)))) tm[d.date] = [d.m_in, d.m_out];
      const expenses = (await all(db.prepare('SELECT e.*, (r.expense_id IS NOT NULL) AS has_receipt FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id WHERE e.user_id = ? AND e.week = ? ORDER BY e.date').bind(uid, w)))
        .map((e) => ({ id: e.id, date: e.date, amount: e.cents / 100, category: e.category, description: e.description, receipt: !!e.has_receipt }));
      const shifts = await all(db.prepare('SELECT * FROM shifts WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, t_in').bind(uid, w, addDays(w, 6)));
      // the pay period this Friday pays: last Friday 12 PM to this Friday 12 PM (for the timecard and filling in for someone)
      const pshifts = (await all(db.prepare('SELECT * FROM shifts WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, t_in').bind(uid, addDays(w, -3), addDays(w, 4))))
        .filter((x) => (x.date === addDays(w, -3) ? x.t_in >= '12:00' : x.date === addDays(w, 4) ? x.t_in < '12:00' : true));
      const pdays = {}; for (const x of await all(db.prepare('SELECT date, hrs FROM hours WHERE user_id = ? AND date >= ? AND date < ?').bind(uid, addDays(w, -3), w))) pdays[x.date] = x.hrs;
      const s = await weekStatus(db, uid, w);
      const open = await isOpenWeek(db, uid, w);
      const bill = uid === me.id && me.id === 'preview-helper' ? null : await billOf(db, u, w);
      const psub = !!(await weekStatus(db, uid, addDays(w, -7))).hours_sub; // last week's weekend days were submitted with last week
      const nm = {}; for (const x of await all(db.prepare('SELECT id, name FROM users'))) nm[x.id] = x.name.split(' ')[0];
      const by = {}; for (const x of await all(db.prepare("SELECT date, by_id FROM hours WHERE user_id = ? AND date >= ? AND date <= ? AND by_id != ''").bind(uid, addDays(w, -3), addDays(w, 6)))) by[x.date] = nm[x.by_id] || 'Family';
      const sw = await weekStatus(db, uid, w), pw = await weekStatus(db, uid, addDays(w, -7));
      const whoBy = { by, mgmtBy: sw.mgmt_by ? nm[sw.mgmt_by] || 'Family' : '', subBy: sw.sub_by ? nm[sw.sub_by] || 'Family' : '', psubBy: pw.sub_by ? nm[pw.sub_by] || 'Family' : '' };
      return json({ week: w, user: see(u), days, tm, pshifts, pdays, psub, who: canApprove ? whoBy : null, mgmt: u.role === 'admin' ? (s.mgmt_hrs || 0) : 0, bill, expenses, shifts, open, status: { hours_sub: s.hours_sub || null, exp_sub: s.exp_sub || null, hours_ok: s.hours_ok || null, exp_ok: s.exp_ok || null, ...payStatus(s) } });
    }
    case 'PUT hours': {
      // Keighly can change other people's start and end times, to fix hours that overlap
      const fixer = canSchedule && !canApprove && b.user_id && String(b.user_id) !== me.id;
      const uid = fixer ? String(b.user_id) : who(b.user_id);
      if (!isDate(b.date)) bad('Pick a date.');
      const timed = Number.isInteger(b.m_in) && Number.isInteger(b.m_out);
      if (fixer && !timed) bad('Pick a start and end time.');
      if (timed && !(b.m_in >= -1440 && b.m_in < 2880 && b.m_out > b.m_in && b.m_out - b.m_in <= 2880)) bad('The end time has to be after the start time.');
      if (fixer && (await weekStatus(db, uid, b.date >= addDays(monday(b.date), 4) ? addDays(monday(b.date), 7) : monday(b.date))).paid_at) fail(409, 'That week is already paid. Ask Josh.');
      if (timed) b.hrs = Math.round((b.m_out - b.m_in) / 60 * 100) / 100;
      // Friday to Sunday belong to the next pay period (Friday 12 PM to Friday 12 PM), so they lock when that one is submitted
      const late = b.date >= addDays(monday(b.date), 4), owner = late ? addDays(monday(b.date), 7) : monday(b.date);
      if ((await weekStatus(db, uid, owner)).hours_sub && uid === me.id) fail(409, 'These hours are already submitted. Tap “Edit” first.');
      const dayShifts = await all(db.prepare('SELECT t_in, t_out, next_day FROM shifts WHERE user_id = ? AND date = ?').bind(uid, b.date)), scheduled = dayShifts.length > 0;
      const mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5), planned = dayShifts.reduce((a, s) => a + (mm(s.t_out) - mm(s.t_in) + (s.next_day || s.t_out <= s.t_in ? 1440 : 0)) / 60, 0);
      const raw = String(b.hrs ?? '').trim();
      const hrs = raw === '' ? 0 : Math.round(Number(raw) * 100) / 100;
      if (!(hrs >= 0 && hrs <= 48)) bad('Hours for one shift must be between 0 and 48.'); // overnight and double shifts are logged on the day they start
      const open = await isOpenWeek(db, uid, monday(b.date));
      if (open && hrs > 24 && hrs > planned + 4) bad('Enter up to 24 hours for one day.');
      if (hrs && !scheduled && !open && uid === me.id) fail(409, 'You can only log hours on days you’re scheduled. Ask Keighly to add the shift.');
      if (hrs && !open && uid === me.id && R === 'aide' && !timed && (hrs < planned - 4 || hrs > planned + 4)) bad(`Enter between ${Math.max(0.5, planned - 4)} and ${planned + 4} hours for this shift. For anything else, ask Keighly.`);
      if (!hrs) await db.prepare('DELETE FROM hours WHERE user_id = ? AND date = ?').bind(uid, b.date).run();
      else await db.prepare('INSERT INTO hours (user_id, date, hrs, by_id, m_in, m_out) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, date) DO UPDATE SET hrs = excluded.hrs, by_id = excluded.by_id, m_in = excluded.m_in, m_out = excluded.m_out').bind(uid, b.date, hrs, uid === me.id ? '' : me.id, timed ? b.m_in : null, timed ? b.m_out : null).run();
      const ol = hrs && timed ? await overlapsIn(db, b.date, b.date, uid) : [];
      return json({ ok: true, hrs, overlaps: ol.filter((o) => (o.a.id === uid && o.a.date === b.date) || (o.b.id === uid && o.b.date === b.date)) });
    }
    case 'GET overlaps': { // aides see their own; Keighly, Josh and Casey see everyone's
      const w = isDate(q.get('week')) ? monday(q.get('week')) : null;
      const from = w ? addDays(w, -3) : isDate(q.get('from')) ? q.get('from') : addDays(nyNow().date, -28), to = w ? addDays(w, 6) : isDate(q.get('to')) ? q.get('to') : nyNow().date;
      const mine = R === 'aide' || isHelper || q.get('mine');
      return json({ overlaps: await overlapsIn(db, from, to, mine ? me.id : null) });
    }
    case 'PUT mgmt': { // Keighly's admin hours for the week: 0 to 14, half-hour steps
      const uid = who(b.user_id), w = isDate(b.week) ? monday(b.week) : bad('Pick a week.');
      const u = await db.prepare('SELECT role FROM users WHERE id = ?').bind(uid).first();
      if (!u || u.role !== 'admin') bad('Admin hours are only for Keighly.');
      if ((await weekStatus(db, uid, w)).hours_sub && uid === me.id) fail(409, 'This week’s hours are already submitted. Tap “Edit” first.');
      const hrs = Math.round((Number(b.hrs) || 0) * 2) / 2;
      if (!(hrs >= 0 && hrs <= 14)) bad('Pick up to 14 hours.');
      await db.prepare('INSERT OR IGNORE INTO weeks (user_id, week) VALUES (?, ?)').bind(uid, w).run();
      await db.prepare('UPDATE weeks SET mgmt_hrs = ?, mgmt_by = ? WHERE user_id = ? AND week = ?').bind(hrs, uid === me.id ? '' : me.id, uid, w).run();
      return json({ ok: true, hrs });
    }

    case 'GET receipt': {
      const r = await db.prepare('SELECT * FROM receipts WHERE expense_id = ?').bind(p[1] || '').first();
      if (!r || (r.user_id !== me.id && !canApprove)) fail(404, 'Not found.');
      const bytes = r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : new Uint8Array(r.data);
      return new Response(bytes, { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=86400', 'content-disposition': 'inline' } });
    }
    case 'POST receipt': {
      const e = await db.prepare('SELECT * FROM expenses WHERE id = ?').bind(String(b.expense_id || '')).first();
      if (!e || (e.user_id !== me.id && !admin)) fail(404, 'Not found.');
      const ph = decodePhoto(b.photo);
      await db.prepare('INSERT INTO receipts (expense_id, user_id, mime, data, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (expense_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, created = excluded.created').bind(e.id, e.user_id, ph.mime, ph.bytes, new Date().toISOString()).run();
      return json({ ok: true });
    }

    case 'POST expenses': {
      const uid = who(b.user_id);
      if (!isDate(b.date)) bad('Pick a date.');
      const w = monday(b.date);
      if ((await weekStatus(db, uid, w)).exp_sub && uid === me.id && (isHelper || b.date < addDays(w, 5))) fail(409, 'This week’s expenses are already submitted. Tap “Make changes” first.');
      if (uid === me.id && !isHelper && !(await isOpenWeek(db, uid, w)) && !(await db.prepare('SELECT 1 FROM shifts WHERE user_id = ? AND date = ?').bind(uid, b.date).first())) fail(409, 'You can only add expenses on days you’re scheduled.');
      const cents = Math.round(Number(b.amount) * 100);
      if (!(cents > 0 && cents <= 10000000)) bad('Enter the amount.');
      const desc = text(b.description, 200) || text(b.category, 40) || 'Expense';
      const ph = b.photo ? decodePhoto(b.photo) : null;
      const id = rand(8), stmts = [db.prepare('INSERT INTO expenses (id, user_id, date, week, cents, category, description) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, uid, b.date, w, cents, text(b.category, 40) || 'Other', desc)];
      if (ph) stmts.push(db.prepare('INSERT INTO receipts (expense_id, user_id, mime, data, created) VALUES (?, ?, ?, ?, ?)').bind(id, uid, ph.mime, ph.bytes, new Date().toISOString()));
      await db.batch(stmts);
      return json({ ok: true, id });
    }
    case 'DELETE expenses': {
      const e = await db.prepare('SELECT * FROM expenses WHERE id = ?').bind(p[1] || '').first(); if (!e) return json({ ok: true });
      if (e.user_id !== me.id && !admin) fail(403, 'You can only remove your own expenses.');
      if ((await weekStatus(db, e.user_id, e.week)).exp_sub && !admin && (isHelper || e.date < addDays(e.week, 5))) fail(409, 'This week’s expenses are already submitted. Tap “Make changes” first.');
      await db.batch([db.prepare('DELETE FROM expenses WHERE id = ?').bind(e.id), db.prepare('DELETE FROM receipts WHERE expense_id = ?').bind(e.id)]);
      return json({ ok: true });
    }

    case 'POST submit': {
      const k = KIND[b.kind]; if (!k || !isDate(b.week)) bad('Bad request.');
      if (canApprove && b.user_id && String(b.user_id) !== me.id) { // Josh or Casey submitting for an aide who forgot: no email, they did it themselves
        const uid = String(b.user_id), w = monday(b.week), s = await weekStatus(db, uid, w);
        if (!b.on && s[k[1]]) fail(409, 'This week is already approved.');
        await setWeek(db, uid, w, { [k[0]]: b.on ? new Date().toISOString() : null });
        if (b.kind === 'hours') await db.prepare('UPDATE weeks SET sub_by = ? WHERE user_id = ? AND week = ?').bind(b.on ? me.id : '', uid, w).run();
        return json({ ok: true });
      }
      const w = monday(b.week), s = await weekStatus(db, me.id, w);
      if (!b.on && s[k[1]]) fail(409, 'The family already signed off on this week.');
      await setWeek(db, me.id, w, { [k[0]]: b.on ? new Date().toISOString() : null });
      if (b.kind === 'hours') await db.prepare("UPDATE weeks SET sub_by = '' WHERE user_id = ? AND week = ?").bind(me.id, w).run();
      if (b.on) {
        const link = url.origin + '/#week';
        let subject, lines;
        if (b.kind === 'hours') {
          const t = (await db.prepare('SELECT SUM(hrs) AS h, COUNT(*) AS n FROM hours WHERE user_id = ? AND date >= ? AND date <= ?').bind(me.id, w, addDays(w, 6)).first());
          const mg = me.role === 'admin' ? (s.mgmt_hrs || 0) : 0;
          const h = Math.round(((t.h || 0) + mg) * 100) / 100, pay = h * (me.rate_cents || 0) / 100;
          subject = `${me.name} submitted ${h} hours (${fmtWeek(w)})`;
          lines = [`${me.name} submitted their hours for the week of ${fmtWeek(w)}.`, `${t.n ? `${Math.round((t.h || 0) * 100) / 100} hours over ${t.n} day${t.n === 1 ? '' : 's'}` : 'No shift hours'}${mg ? ` + ${mg} admin hours` : ''}${me.rate_cents ? ` · ${usd(pay)} at ${usd(me.rate_cents / 100)}/hr` : ''}.`, ...(me.pay_via === 'sidekick' ? [`Pay ${usd(Math.round((t.h || 0) * (me.rate_cents || 0)) / 100)} for shifts through Sidekick and ${usd(mg * (me.rate_cents || 0) / 100)} for admin hours with Zelle.`] : []), 'Open the care log to approve them or send them back.'];
        } else {
          const t = await db.prepare('SELECT SUM(e.cents) AS c, COUNT(*) AS n, SUM(r.expense_id IS NOT NULL) AS rc FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id WHERE e.user_id = ? AND e.week = ?').bind(me.id, w).first();
          subject = `${me.name} submitted ${usd((t.c || 0) / 100)} in expenses (${fmtWeek(w)})`;
          lines = [`${me.name} submitted their expenses for the week of ${fmtWeek(w)}.`, `${t.n} expense${t.n === 1 ? '' : 's'} totalling ${usd((t.c || 0) / 100)}, ${t.rc || 0} with receipt photos.`, 'Open the care log to see the receipts and mark them as paid back.'];
        }
        ctx.waitUntil(sendEmail(env, db, subject, lines, link));
        if (b.kind === 'hours') { // submitted with hours that overlap someone else's: Keighly gets an alert to fix them
          const ol = await overlapsIn(db, addDays(w, -3), addDays(w, 6), me.id);
          const note = text(b.note, 500);
          if (note && ol.length) {
            let en = ''; if (me.lang && me.lang !== 'en' && env.AI) en = (await translate(env, db, [note], 'en').catch(() => [note]))[0] || '';
            await db.prepare('INSERT INTO overlap_notes (user_id, week, note, en, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, week) DO UPDATE SET note = excluded.note, en = excluded.en, at = excluded.at').bind(me.id, w, note, en, new Date().toISOString()).run();
            b.noteEn = en || note;
          }
          if (ol.length) {
            const ks = await all(db.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1"));
            const o = ol[0], other = (o.a.id === me.id ? o.b : o.a).name.split(' ')[0], day = new Date(o.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
            ctx.waitUntil(pushTo(db, url.origin, ks.map((k) => ({ user: k.id, title: 'Hours overlap', body: `${me.name.split(' ')[0]}’s hours overlap with ${other}’s on ${day}${ol.length > 1 ? ` (and ${ol.length - 1} more)` : ''}.${b.noteEn ? ` Her note: “${b.noteEn.slice(0, 140)}”` : ' Tap to fix them.'}`, url: '/#overlaps', tag: 'overlap' }))));
          }
          return json({ ok: true, overlaps: ol });
        }
      }
      return json({ ok: true });
    }
    case 'POST review': {
      need(canApprove, 'Only Josh can approve hours and expenses.');
      const k = KIND[b.kind]; if (!k || !isDate(b.week) || !b.user_id) bad('Bad request.');
      const w = monday(b.week), uid = String(b.user_id), s = await weekStatus(db, uid, w);
      if (b.action === 'approve' && b.kind === 'hours') { const ol = await periodOverlaps(db, w, uid); if (ol.length) fail(409, olBlock(ol[0])); }
      if (b.action === 'approve') { if (!s[k[0]]) fail(409, 'This hasn’t been submitted yet.'); await setWeek(db, uid, w, { [k[1]]: k[2] }); }
      else if (b.action === 'undo') await setWeek(db, uid, w, { [k[1]]: null });
      else if (b.action === 'return') await setWeek(db, uid, w, { [k[0]]: null, [k[1]]: null });
      else bad('Bad request.');
      return json({ ok: true });
    }
    case 'GET overview': {
      need(canApprove, 'Only Josh or Casey can see wages.');
      const w = monday(isDate(q.get('week')) ? q.get('week') : new Date().toISOString().slice(0, 10));
      const aides = await all(db.prepare("SELECT * FROM users u WHERE (u.role IN ('aide', 'helper') OR u.works = 1) AND u.active = 1 ORDER BY u.name"));
      // everything at once instead of one query after another
      // hours someone else (Josh or Casey) entered for an aide in this pay period (last Friday to this Friday)
      const [days, ex, st, billList, users, byRows, mgBy, missing] = await Promise.all([
        all(db.prepare('SELECT * FROM hours WHERE date >= ? AND date <= ?').bind(w, addDays(w, 6))),
        all(db.prepare('SELECT user_id, SUM(cents) AS c, COUNT(*) AS n FROM expenses WHERE week = ? GROUP BY user_id').bind(w)),
        all(db.prepare('SELECT * FROM weeks WHERE week = ?').bind(w)),
        Promise.all(aides.map((a) => billOf(db, a, w))),
        all(db.prepare('SELECT id, name FROM users')),
        all(db.prepare("SELECT DISTINCT user_id, by_id FROM hours WHERE date >= ? AND date <= ? AND by_id != ''").bind(addDays(w, -3), addDays(w, 4))),
        all(db.prepare("SELECT user_id, mgmt_by FROM weeks WHERE week = ? AND mgmt_by != '' AND mgmt_hrs > 0").bind(w)),
        payPeriodMissing(db, w)]);
      const overlaps = await periodOverlaps(db, w);
      const bills = {}; aides.forEach((a, i) => (bills[a.id] = billList[i]));
      const nmAll = {}; for (const x of users) nmAll[x.id] = x.name.split(' ')[0];
      return json({
        week: w,
        missing, overlaps,
        aides: aides.map((a) => {
          const s = st.find((x) => x.user_id === a.id) || {}, e = ex.find((x) => x.user_id === a.id);
          const mg = a.role === 'admin' ? (s.mgmt_hrs || 0) : 0;
          return { ...pub(a), hours: days.filter((d) => d.user_id === a.id).reduce((s, d) => s + d.hrs, 0) + mg, mgmtHrs: mg, bill: bills[a.id],
            expenses: (e?.c || 0) / 100, expenseCount: e?.n || 0,
            subBy: s.sub_by ? (nmAll[s.sub_by] || 'Family') : '',
            enteredBy: [...new Set([...byRows.filter((x) => x.user_id === a.id).map((x) => x.by_id), ...mgBy.filter((x) => x.user_id === a.id).map((x) => x.mgmt_by)])].map((x) => nmAll[x] || 'Family'),
            status: { hours_sub: s.hours_sub || null, exp_sub: s.exp_sub || null, hours_ok: s.hours_ok || null, exp_ok: s.exp_ok || null, ...payStatus(s) } };
        }),
      });
    }

    case 'POST pay': {
      need(canPay, 'Only Josh or Casey can record payments.');
      if (!isDate(b.week) || !b.user_id) bad('Bad request.');
      const w = monday(b.week), uid = String(b.user_id), s = await weekStatus(db, uid, w);
      if (b.undo) { await db.prepare('UPDATE weeks SET paid_at = NULL, paid_cents = NULL, paid_by = NULL, own_hrs = NULL, own_cents = NULL WHERE user_id = ? AND week = ?').bind(uid, w).run(); return json({ ok: true }); }
      const cents = Math.round(Number(b.amount) * 100); if (!(cents > 0)) bad('Nothing to pay for this week.');
      { const ol = await periodOverlaps(db, w, uid); if (ol.length) fail(409, olBlock(ol[0])); }
      await setWeek(db, uid, w, { ...(s.hours_sub ? { hours_ok: 'approved' } : {}), ...(s.exp_sub ? { exp_ok: 'paid' } : {}) });
      const pu = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first(), sp = pu ? await weekSplit(db, pu, w) : { ownHrs: null, ownCents: null };
      await db.prepare('UPDATE weeks SET paid_at = ?, paid_cents = ?, paid_by = ?, own_hrs = ?, own_cents = ? WHERE user_id = ? AND week = ?').bind(new Date().toISOString(), cents, me.name, sp.ownHrs, sp.ownCents, uid, w).run();
      return json({ ok: true });
    }
    case 'POST paylate': { // hours added after a week was paid, sent right away instead of rolling into next Friday
      need(canPay, 'Only Josh or Casey can record payments.');
      if (!isDate(b.week) || !b.user_id) bad('Bad request.');
      const w = monday(b.week), uid = String(b.user_id), s = await weekStatus(db, uid, w);
      if (!s.paid_at) fail(409, 'This week isn’t paid yet. Use Pay instead.');
      const pu = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first(); if (!pu) fail(404, 'Not found.');
      const late = Math.min((await weekSplit(db, pu, w)).lateHrs || 0, Number(b.hrs) > 0 ? Number(b.hrs) : Infinity); if (!(late > 0)) bad('There are no new hours to pay for this week.'); // only the hours just added, not ones already set to roll into next Friday
      const cents = Math.round(late * (pu.rate_cents || 0));
      await db.prepare('UPDATE weeks SET own_hrs = COALESCE(own_hrs, 0) + ?, paid_cents = COALESCE(paid_cents, 0) + ?, paid_by = ? WHERE user_id = ? AND week = ?').bind(late, cents, me.name, uid, w).run();
      return json({ ok: true, hrs: late, cents });
    }
    case 'GET gifts': { // Josh and Casey: everyone's gifts. A worker: only their own, once it's been sent
      const g = giftWeek();
      if (!g.open) return json({ open: false });
      if (!canPay) { const r = await db.prepare('SELECT cents, note, sent_at FROM gifts WHERE user_id = ? AND year = ? AND sent_at IS NOT NULL').bind(me.id, g.year).first(); return json({ open: true, mine: r ? { amount: r.cents / 100, note: r.note || '', sent_at: r.sent_at } : null }); }
      const rows = await all(db.prepare("SELECT u.id, u.name, u.zelle, g.cents, g.note, g.sent_at FROM users u LEFT JOIN gifts g ON g.user_id = u.id AND g.year = ? WHERE u.active = 1 AND (u.role = 'aide' OR (u.works = 1 AND u.role != 'helper')) ORDER BY u.name").bind(g.year));
      return json({ open: true, to: g.to, people: rows.map((r) => ({ id: r.id, name: r.name, zelle: r.zelle || '', amount: r.cents ? r.cents / 100 : 0, note: r.note || '', sent_at: r.sent_at || null })) });
    }
    case 'POST gifts': {
      need(canPay, 'Only Josh or Casey can give gifts.');
      const g = giftWeek(); if (!g.open) fail(403, 'Christmas gifts are only open the week of Christmas.');
      const uid = String(b.user_id || ''), pu = await db.prepare("SELECT * FROM users WHERE id = ? AND active = 1 AND (role = 'aide' OR (works = 1 AND role != 'helper'))").bind(uid).first(); if (!pu) fail(404, 'Not found.');
      const old = await db.prepare('SELECT * FROM gifts WHERE user_id = ? AND year = ?').bind(uid, g.year).first();
      if (p[1] === 'undo') { await db.prepare('UPDATE gifts SET sent_at = NULL WHERE user_id = ? AND year = ?').bind(uid, g.year).run(); return json({ ok: true }); }
      if (p[1] === 'sent') {
        if (!old) fail(404, 'Add the gift amount first.');
        const r = await db.prepare('UPDATE gifts SET sent_at = ?, by_name = ? WHERE user_id = ? AND year = ? AND sent_at IS NULL').bind(new Date().toISOString(), me.name, uid, g.year).run();
        if (r.meta && r.meta.changes) { // a second tap doesn't notify twice
          const amt = usd(old.cents / 100), ka = pu.lang === 'ka';
          ctx.waitUntil(pushTo(db, url.origin, [{ user: uid, title: ka ? 'საშობაო საჩუქარი 🎁' : 'A Christmas gift for you 🎁', body: ka ? `${amt} გამოგიგზავნეს Zelle-ით.` : `${amt} was sent to you with Zelle.`, url: '/#shifts', tag: 'gift' }]));
        }
        return json({ ok: true });
      }
      if (old && old.sent_at) fail(409, 'This gift was already sent.');
      if (b.remove) { await db.prepare('DELETE FROM gifts WHERE user_id = ? AND year = ?').bind(uid, g.year).run(); return json({ ok: true }); }
      const cents = Math.round(Number(b.amount) * 100); if (!(cents > 0 && cents <= 1000000)) bad('Enter an amount up to $10,000.');
      await db.prepare('INSERT INTO gifts (user_id, year, cents, note) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, year) DO UPDATE SET cents = excluded.cents, note = excluded.note WHERE gifts.sent_at IS NULL').bind(uid, g.year, cents, text(b.note, 300)).run();
      return json({ ok: true });
    }
    case 'GET nextshift': {
      const d = isDate(q.get('date')) ? q.get('date') : new Date().toISOString().slice(0, 10), t = isTime(q.get('time')) ? q.get('time') : '00:00';
      const n = await db.prepare("SELECT s.date, s.t_in, s.t_out, u.id AS user_id, u.name FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND s.user_id != ? AND (s.date > ? OR (s.date = ? AND s.t_in >= ?)) ORDER BY s.date, s.t_in LIMIT 1").bind(me.id, d, d, t).first();
      return json({ next: n || null });
    }
    case 'GET handoffs':
      return json({ handoffs: await all(db.prepare('SELECT n.id, n.at, n.body, n.photo, n.tag, u.name FROM notes n JOIN users u ON u.id = n.user_id WHERE n.to_user = ? AND n.seen_at IS NULL AND n.at > ? ORDER BY n.at').bind(me.id, new Date(Date.now() - 7 * 864e5).toISOString())) });
    case 'POST notes': {
      if (p[1] && p[2] === 'seen') { await db.prepare('UPDATE notes SET seen_at = ? WHERE id = ? AND to_user = ?').bind(new Date().toISOString(), p[1], me.id).run(); return json({ ok: true }); }
      const body = text(b.body, 4000), nph = b.photo ? decodePhoto(b.photo) : null; if (!body && !nph) bad('Write a note first.');
      let to = null, toName = '', toPhone = '', toLang = 'en', texted = false, message = '';
      if (b.handoff) {
        const d = isDate(b.date) ? b.date : new Date().toISOString().slice(0, 10), t = isTime(b.time) ? b.time : '00:00';
        const n = await db.prepare("SELECT u.id, u.name, u.phone, u.lang FROM shifts s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND s.user_id != ? AND (s.date > ? OR (s.date = ? AND s.t_in >= ?)) ORDER BY s.date, s.t_in LIMIT 1").bind(me.id, d, d, t).first();
        if (n) { to = n.id; toName = n.name; toPhone = n.phone || ''; toLang = n.lang; }
      }
      const nid = rand(8), nst = [db.prepare('INSERT INTO notes (id, user_id, at, tag, body, to_user, photo) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(nid, me.id, new Date().toISOString(), b.handoff ? 'For the next shift' : (text(b.tag, 40) || 'General'), body, to, nph ? 1 : 0)];
      if (nph) nst.push(db.prepare('INSERT INTO note_photos (id, mime, data) VALUES (?, ?, ?)').bind(nid, nph.mime, nph.bytes));
      await db.batch(nst);
      if (to) {
        message = toLang === 'ka'
          ? `შენიშვნა ${me.name.split(' ')[0]}-სგან შენი შემდეგი ცვლისთვის: ${body ? await trOne(env, db, body, 'ka') : '(ფოტო, გახსენი მოვლის ჟურნალი)'}${body && nph ? ' (ფოტო მოვლის ჟურნალშია)' : ''}`
          : `Note from ${me.name.split(' ')[0]} for your next shift: ${body ? (await translate(env, db, [body], 'en'))[0] : '(a photo, open the care log to see it)'}${body && nph ? ' (there’s a photo in the care log)' : ''}`;
        if (env.TWILIO_SID && toPhone) texted = (await sendText(env, toPhone, message)).ok;
        ctx.waitUntil(pushTo(db, url.origin, [{ user: to, title: toLang === 'ka' ? 'შენიშვნა შენი ცვლისთვის' : 'Note for your next shift', body: message, url: '/#shifts', tag: 'note' }]));
      }
      return json({ ok: true, to: toName, phone: texted ? '' : toPhone, texted, message });
    }
    case 'GET chat': {
      // edited messages only go to apps that know how to swap them in place (they send ed=); older apps would show them twice
      const after = String(q.get('after') || ''), ed = q.has('ed') ? String(q.get('ed') || after) : '~';
      const vis = isHelper ? "(c.inc_helpers = 1 OR c.user_id = ? OR instr(',' || c.to_ids || ',', ',' || ? || ',') > 0)"
        : "(c.to_ids = '' OR c.to_ids IS NULL OR c.user_id = ? OR instr(',' || c.to_ids || ',', ',' || ? || ',') > 0)";
      // Josh and Casey oversee: they can read every conversation, including private ones between aides (no alerts for those)
      const oversee = me.role === 'payer' || me.role === 'owner';
      const vis2 = oversee ? '(1 = 1 OR c.user_id = ? OR c.user_id = ?)' : vis;
      const rows = after
        ? await all(db.prepare(`SELECT c.*, u.name FROM chat c JOIN users u ON u.id = c.user_id WHERE (c.at > ? OR c.edited > ? OR c.rx_at > ?) AND ${vis2} ORDER BY c.at LIMIT 200`).bind(after, ed, ed, me.id, me.id))
        : (await all(db.prepare(`SELECT c.*, u.name FROM chat c JOIN users u ON u.id = c.user_id WHERE COALESCE(c.deleted, 0) = 0 AND ${vis2} ORDER BY c.at DESC LIMIT 150`).bind(me.id, me.id))).reverse();
      const names = Object.fromEntries((await all(db.prepare('SELECT id, name FROM users'))).map((u) => [u.id, u.name]));
      // read receipts: how far each person has read (they've seen everything up to last_at)
      const reads = await all(db.prepare("SELECT u.id, u.name, u.role, COALESCE(r.last_at, '') AS last_at FROM users u LEFT JOIN chat_reads r ON r.user_id = u.id WHERE u.active = 1"));
      return json({ reads, messages: rows.map((m) => ({ id: m.id, user_id: m.user_id, name: m.name, at: m.at, body: m.deleted ? '' : m.body, deleted: !!m.deleted, edited: m.edited || '', rx: rxOf(m), rxAt: m.rx_at || '', helpers: !!m.inc_helpers, photo: !!m.photo, toIds: (m.to_ids || '').split(',').filter(Boolean), to: (m.to_ids || '').split(',').filter(Boolean).map((x) => names[x]).filter(Boolean) })) });
    }
    case 'POST chat': {
      if (p[1] === 'react') {
        const m = await db.prepare('SELECT * FROM chat WHERE id = ?').bind(String(b.id || '')).first();
        if (!m) fail(404, 'That message is gone.');
        const ids = (m.to_ids || '').split(',').filter(Boolean);
        const canSee = m.user_id === me.id || ids.includes(me.id) || (!ids.length && (!isHelper || m.inc_helpers));
        if (!canSee) fail(403, 'You can only react to messages sent to you.');
        const e = String(b.e || '');
        if (e && !RX.includes(e)) bad('Pick one of the reactions.');
        const rx = rxOf(m), had = rx[me.id];
        if (!e || had === e) delete rx[me.id]; else rx[me.id] = e;
        const now = new Date().toISOString();
        await db.prepare('UPDATE chat SET rx = ?, rx_at = ? WHERE id = ?').bind(JSON.stringify(rx), now, m.id).run();
        // a quiet heads-up to whoever wrote it (not for taking a reaction back)
        if (rx[me.id] && m.user_id !== me.id) {
          const au = await db.prepare('SELECT id, lang, active FROM users WHERE id = ?').bind(m.user_id).first(), first = me.name.split(' ')[0];
          const snip = m.body ? ': “' + (m.body.length > 60 ? m.body.slice(0, 60) + '…' : m.body) + '”' : '';
          if (au && au.active) ctx.waitUntil(pushTo(db, url.origin, [{ user: au.id, title: au.lang === 'ka' ? `${first} ${rx[me.id]}` : `${first} reacted ${rx[me.id]}`, body: (au.lang === 'ka' ? 'შენს შეტყობინებაზე' : 'to your message') + snip, url: '/#chat', tag: 'react' }]));
        }
        return json({ ok: true, rx, rxAt: now });
      }
      if (p[1] === 'read') { const at = String(b.at || new Date().toISOString()).slice(0, 40); await db.prepare('INSERT INTO chat_reads (user_id, last_at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET last_at = MAX(last_at, excluded.last_at)').bind(me.id, at).run(); return json({ ok: true }); }
      const body = text(b.body, 2000), ph = b.photo ? decodePhoto(b.photo) : null;
      if (!body && !ph) bad('Type a message first.');
      let to = Array.isArray(b.to) ? [...new Set(b.to.map(String))].slice(0, 20) : [];
      if (to.length) { const ok = new Set((await all(db.prepare('SELECT id FROM users WHERE active = 1'))).map((u) => u.id)); to = to.filter((x) => ok.has(x) && x !== me.id); }
      const id = rand(8), now = new Date().toISOString();
      const inc = isHelper || (!to.length && b.helpers) ? 1 : 0; // group message that Eva also sees
      const st = [db.prepare('INSERT INTO chat (id, user_id, at, body, to_ids, photo, inc_helpers) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, me.id, now, body, to.join(','), ph ? 1 : 0, inc),
        db.prepare('INSERT INTO chat_reads (user_id, last_at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET last_at = excluded.last_at').bind(me.id, now)];
      if (ph) st.push(db.prepare('INSERT INTO chat_photos (id, mime, data) VALUES (?, ?, ?)').bind(id, ph.mime, ph.bytes));
      await db.batch(st);
      const rcpt = (await all(db.prepare('SELECT id, lang, role FROM users WHERE active = 1 AND id != ?').bind(me.id))).filter((u) => u.role !== 'helper' || inc || to.includes(u.id));
      const first = me.name.split(' ')[0];
      ctx.waitUntil(pushTo(db, url.origin, rcpt.filter((u) => !to.length || to.includes(u.id)).map((u) => ({ user: u.id, title: u.lang === 'ka' ? `${first} (ჩატი)` : `${first} in Chat`, body: body || (u.lang === 'ka' ? '📷 ფოტო' : '📷 Photo'), url: '/#chat', tag: 'chat' }))));
      return json({ ok: true });
    }
    case 'PATCH chat': {
      const m = await db.prepare('SELECT * FROM chat WHERE id = ?').bind(p[1] || '').first();
      if (!m) fail(404, 'That message is gone.');
      if (m.user_id !== me.id) fail(403, 'You can only edit your own messages.');
      const body = b.body === undefined ? m.body : text(b.body, 2000); if (!body && !m.photo) bad('Type a message first.');
      const now = new Date().toISOString();
      // who it goes to can be changed after sending ([] = everyone); people who couldn't see it before get a notification
      let to = (m.to_ids || '').split(',').filter(Boolean), added = [];
      if (Array.isArray(b.to)) {
        const act = await all(db.prepare('SELECT id, lang, role FROM users WHERE active = 1 AND id != ?').bind(me.id)), ok = new Set(act.map((u) => u.id));
        const nt = [...new Set(b.to.map(String))].filter((x) => ok.has(x)).slice(0, 20);
        const saw = (u) => !to.length ? (u.role !== 'helper' || m.inc_helpers) : to.includes(u.id), sees = (u) => !nt.length ? (u.role !== 'helper' || m.inc_helpers) : nt.includes(u.id);
        added = act.filter((u) => u.role !== 'owner' && sees(u) && !saw(u)); to = nt;
      }
      await db.prepare('UPDATE chat SET body = ?, to_ids = ?, edited = ? WHERE id = ?').bind(body, to.join(','), now, m.id).run();
      const first = me.name.split(' ')[0];
      if (added.length) ctx.waitUntil(pushTo(db, url.origin, added.map((u) => ({ user: u.id, title: u.lang === 'ka' ? `${first} (ჩატი)` : `${first} in Chat`, body: body || (u.lang === 'ka' ? '📷 ფოტო' : '📷 Photo'), url: '/#chat', tag: 'chat' }))));
      const names = Object.fromEntries((await all(db.prepare('SELECT id, name FROM users'))).map((u) => [u.id, u.name]));
      return json({ ok: true, edited: now, toIds: to, to: to.map((x) => names[x]).filter(Boolean) });
    }
    case 'DELETE chat': {
      // whoever wrote it can delete it; Casey (overseer) can delete any message
      const m = await db.prepare('SELECT id, user_id, deleted FROM chat WHERE id = ?').bind(p[1] || '').first();
      if (!m || m.deleted) return json({ ok: true });
      if (m.user_id !== me.id && me.role !== 'owner') fail(403, 'You can only delete your own messages.');
      const now = new Date().toISOString();
      await db.batch([db.prepare("UPDATE chat SET deleted = 1, body = '', photo = 0, rx = '', edited = ? WHERE id = ?").bind(now, m.id), db.prepare('DELETE FROM chat_photos WHERE id = ?').bind(m.id)]);
      return json({ ok: true, edited: now });
    }
    case 'GET vcard': {
      need(canTeam || canSchedule);
      const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(p[1] || '').first(); if (!u) fail(404, 'Not found.');
      const v = (x) => String(x || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
      const parts = u.name.trim().split(/\s+/), last = parts.length > 1 ? parts.pop() : '', place = (await title()) || 'Lisina';
      const card = ['BEGIN:VCARD', 'VERSION:3.0', `N:${v(last)};${v(parts.join(' '))};;;`, `FN:${v(u.name)}`, u.phone ? `TEL;TYPE=CELL:${v(u.phone)}` : '', u.email ? `EMAIL:${v(u.email)}` : '', `NOTE:${v(`${place}’s care team (${u.role === 'aide' ? 'aide' : u.role === 'admin' ? 'makes the schedule' : 'family'})`)}`, 'END:VCARD'].filter(Boolean).join('\r\n');
      return new Response(card + '\r\n', { headers: { 'content-type': 'text/vcard; charset=utf-8', 'content-disposition': `inline; filename="${u.name.replace(/[^\w -]/g, '')}.vcf"`, 'cache-control': 'no-store' } });
    }
    case 'GET chatphoto': {
      const m = await db.prepare("SELECT c.to_ids, c.user_id, p.mime, p.data FROM chat c JOIN chat_photos p ON p.id = c.id WHERE c.id = ?").bind(p[1] || '').first();
      if (!m || !(!m.to_ids || me.role === 'payer' || me.role === 'owner' || m.user_id === me.id || (',' + m.to_ids + ',').includes(',' + me.id + ','))) fail(404, 'Not found.');
      return new Response(new Uint8Array(m.data), { headers: { 'content-type': m.mime, 'cache-control': 'private, max-age=86400' } });
    }
    case 'GET notephoto': {
      const r = await db.prepare('SELECT * FROM note_photos WHERE id = ?').bind(p[1] || '').first(); if (!r) fail(404, 'Not found.');
      return new Response(new Uint8Array(r.data), { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=86400' } });
    }
    case 'GET events': {
      const from = isDate(q.get('from')) ? q.get('from') : new Date().toISOString().slice(0, 10), to = isDate(q.get('to')) ? q.get('to') : addDays(from, 60);
      return json({ events: await all(db.prepare("SELECT e.*, u.name AS by_name FROM events e LEFT JOIN users u ON u.id = e.created_by WHERE e.date >= ? AND e.date <= ? ORDER BY e.date, CASE WHEN e.time = '' THEN '99' ELSE e.time END").bind(from, to)) });
    }
    case 'POST events': {
      need(!isHelper, 'Only the care team can add appointments.'); // aides can add appointments too
      const t = text(b.title, 120); if (!t) bad('Say what it is, like “Dr. Patel”.'); if (!isDate(b.date)) bad('Pick a day.'); if (b.time && !isTime(b.time)) bad('Enter a valid time.'); if (b.end_time && (!isTime(b.end_time) || !b.time)) bad(b.time ? 'Enter a valid end time.' : 'Pick a start time first.'); if (b.end_time && b.end_time <= b.time) bad('The end time has to be after the start time.');
      await db.prepare('INSERT INTO events (id, title, kind, date, time, end_time, place, note, created, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(rand(8), t, text(b.kind, 30) || 'Appointment', b.date, b.time || '', b.end_time || '', text(b.place, 200), text(b.note, 500), new Date().toISOString(), me.id).run();
      if (R === 'aide') { // an aide added it: let Keighly and the family know
        const fam = await all(db.prepare("SELECT id, role FROM users WHERE active = 1 AND role IN ('admin', 'payer', 'owner') AND id != ?").bind(me.id));
        const h12 = (x) => { const [hh, mm] = x.split(':').map(Number); return `${hh % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${hh < 12 ? 'AM' : 'PM'}`; }, at = b.time ? ` at ${h12(b.time)}${b.end_time ? ' – ' + h12(b.end_time) : ''}` : '';
        const day = new Date(b.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
        ctx.waitUntil(pushTo(db, url.origin, fam.map((u) => ({ user: u.id, title: `${me.name.split(' ')[0]} added an appointment`, body: `${t} · ${day}${at}`, url: u.role === 'admin' ? '/#calendar' : '/#schedule', tag: 'event' }))));
      }
      return json({ ok: true });
    }
    case 'PATCH events': {
      const ev = await db.prepare('SELECT id, created_by FROM events WHERE id = ?').bind(p[1] || '').first(); if (!ev) fail(404, 'That appointment is gone.');
      need(admin || ev.created_by === me.id, 'Only Keighly or the family can change that one.');
      const t = text(b.title, 120); if (!t) bad('Say what it is, like “Dr. Patel”.'); if (!isDate(b.date)) bad('Pick a day.'); if (b.time && !isTime(b.time)) bad('Enter a valid time.'); if (b.end_time && (!isTime(b.end_time) || !b.time)) bad(b.time ? 'Enter a valid end time.' : 'Pick a start time first.'); if (b.end_time && b.end_time <= b.time) bad('The end time has to be after the start time.');
      await db.prepare('UPDATE events SET title = ?, date = ?, time = ?, end_time = ?, place = ?, note = ? WHERE id = ?').bind(t, b.date, b.time || '', b.end_time || '', text(b.place, 200), text(b.note, 500), ev.id).run();
      return json({ ok: true });
    }
    case 'DELETE events': { const ev = await db.prepare('SELECT created_by FROM events WHERE id = ?').bind(p[1] || '').first(); need(admin || (ev && ev.created_by === me.id), 'Only Keighly or the family can delete that one.'); }
      await db.prepare('DELETE FROM events WHERE id = ?').bind(p[1] || '').run(); return json({ ok: true });
    case 'POST yearly': {
      need(canApprove, 'Only Josh or Casey can send the year-end summary.');
      const y = parseInt(b.year) || new Date().getUTCFullYear(); const r = await yearlySummary(env, db, y, url.origin); if (!r.ok) bad(r.error);
      return json({ ok: true, to: await setting(db, 'summary_email') });
    }
    case 'GET yearlycsv': {
      need(canApprove, 'Only Josh or Casey can download this.');
      const y = parseInt(q.get('year')) || new Date().getUTCFullYear(), r = await yearlyReport(db, y);
      return new Response(r.csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="care-log-${y}-wages.csv"`, 'cache-control': 'no-store' } });
    }
    case 'POST scan': {
      const ph = decodePhoto(b.photo); const r = await readReceipt(env, b.photo).catch(() => null);
      return json({ ok: !!r, ...(r || {}), available: !!env.AI });
    }
    case 'POST lang': {
      const l = ['ka', 'he'].includes(b.lang) ? b.lang : 'en';
      await db.prepare('UPDATE users SET lang = ? WHERE id = ?').bind(l, me.id).run(); return json({ ok: true, lang: l });
    }
    case 'POST translate': {
      const to = ['ka', 'he'].includes(b.to) ? b.to : 'en';
      const texts = (Array.isArray(b.texts) ? b.texts : []).slice(0, 40).map((x) => String(x || '').slice(0, 2000));
      if (!env.AI) return json({ available: false, texts });
      return json({ available: true, texts: await translate(env, db, texts, to) });
    }
    case 'POST guided': await db.prepare('UPDATE users SET guided = 1 WHERE id = ?').bind(me.id).run(); return json({ ok: true });
    case 'GET people': await ensureColors(db); return json({ people: (await all(db.prepare('SELECT id, name, role, color FROM users WHERE active = 1 ORDER BY name'))) });
    case 'GET unread': {
      // the "new message" banner clears once the chat is opened, or after 24 hours either way
      const day = new Date(Date.now() - 864e5).toISOString(), seen = (await db.prepare('SELECT last_at FROM chat_reads WHERE user_id = ?').bind(me.id).first())?.last_at || day;
      const last = seen > day ? seen : day;
      const rows = await all(db.prepare("SELECT c.id, c.at, c.body, c.photo, c.to_ids, u.name FROM chat c JOIN users u ON u.id = c.user_id WHERE c.at > ? AND c.user_id != ? AND COALESCE(c.deleted, 0) = 0 AND ((c.to_ids = '' OR c.to_ids IS NULL)" + (isHelper ? ' AND c.inc_helpers = 1' : '') + " OR instr(',' || c.to_ids || ',', ',' || ? || ',') > 0) ORDER BY c.at").bind(last, me.id, me.id));
      const l = rows[rows.length - 1];
      return json({ count: rows.length, latest: l ? { name: l.name, body: l.body, photo: !!l.photo, direct: !!l.to_ids, at: l.at } : null });
    }
    case 'GET invites': need(canTeam);
      return json({ invites: (await all(db.prepare('SELECT id, name, email, phone, created, expires FROM invites WHERE used_at IS NULL AND expires > ? ORDER BY created DESC').bind(Date.now()))) });
    case 'DELETE invites': need(canTeam);
      await db.prepare('DELETE FROM invites WHERE id = ?').bind(p[1] || '').run(); return json({ ok: true });
    case 'POST invites': {
      need(canTeam, 'Only Josh or Casey can invite aides.');
      const name = text(b.name, 60); if (!name) bad('Enter their name.');
      const email = text(b.email, 200), phone = text(b.phone, 30);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('That email address doesn’t look right.');
      if (!email && !phone) bad('Add their email or mobile number.');
      const tok = rand(24), rate = Math.round(Math.max(0, Math.min(1000, Number(b.rate) || 0)) * 100);
      await db.prepare('INSERT INTO invites (id, name, email, phone, rate_cents, zelle, created, created_by, expires, lang, role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(await sha(tok), name, email, phone, rate, text(b.zelle, 100), new Date().toISOString(), me.id, Date.now() + 14 * 864e5, ['ka', 'he'].includes(b.lang) ? b.lang : 'en', ['admin', 'helper'].includes(b.role) ? b.role : 'aide').run();
      const link = url.origin + '/join/' + tok, who = await title();
      let emailed = false, emailError = '';
      if (email) {
        const r = await sendEmail(env, db, `You’re invited to the care log${who ? ' for ' + who : ''}`, [`Hi ${name.split(' ')[0]},`, `${me.name} invited you to the care log${who ? ' for ' + who : ''}. It’s where you’ll see your shifts, log your hours and add receipts.`, 'Tap the button below on your phone to choose a username and password. The link works for 14 days.'], link, null, [email]);
        emailed = r.ok; emailError = r.ok ? '' : r.error;
      }
      // with a texting service set up, the invite goes out by itself
      const first = name.split(' ')[0], place = who || 'Lisina';
      const sms = b.lang === 'ka' ? `გამარჯობა ${first}, აი შენი ბმული ${place}-ს მოვლის ჟურნალისთვის: ${link} დააჭირე და შექმენი ანგარიში.` : `Hi ${first}, here’s your link to the care log for ${place}: ${link} Tap it to set up your sign-in.`;
      const texted = !!(phone && env.TWILIO_SID && (await sendText(env, phone, sms)).ok);
      return json({ ok: true, link, emailed, emailError, texted, message: sms });
    }
    case 'POST summary': {
      need(canApprove, 'Only Josh or Casey can send the summary.');
      const w = monday(isDate(b.week) ? b.week : new Date().toISOString().slice(0, 10));
      const r = await weeklySummary(env, db, w, url.origin); if (!r.ok) bad(r.error);
      return json({ ok: true, to: await setting(db, 'summary_email') });
    }
    case 'GET todos': {
      const since = new Date(Date.now() - 14 * 864e5).toISOString();
      const rows = await all(db.prepare(`SELECT t.*, a.name AS assigned_name, d.name AS done_name FROM todos t LEFT JOIN users a ON a.id = t.assigned LEFT JOIN users d ON d.id = t.done_by
        WHERE (t.done_at IS NULL OR t.done_at > ?) ${admin ? '' : "AND (t.assigned = '' OR t.assigned = ?)"} ORDER BY (t.done_at IS NOT NULL), CASE WHEN t.due = '' THEN 1 ELSE 0 END, t.due, t.created`).bind(...(admin ? [since] : [since, me.id])));
      return json({ todos: rows });
    }
    case 'POST todos': {
      need(canSchedule, 'Only Keighly or Casey can add to-dos.');
      const t = text(b.title, 200); if (!t) bad('Say what needs doing.');
      const assigned = String(b.assigned || '');
      if (assigned && !(await db.prepare("SELECT 1 FROM users u WHERE u.id = ? AND (u.role = 'aide' OR u.works = 1)").bind(assigned).first())) bad('Pick who it’s for.');
      if (b.due && !isDate(b.due)) bad('Pick a valid date.');
      await db.prepare('INSERT INTO todos (id, title, details, kind, assigned, due, created, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(rand(8), t, text(b.details, 1000), b.kind === 'purchase' ? 'purchase' : 'task', assigned, b.due || '', new Date().toISOString(), me.id).run();
      return json({ ok: true });
    }
    case 'PATCH todos': {
      const t = await db.prepare('SELECT * FROM todos WHERE id = ?').bind(p[1] || '').first(); if (!t) fail(404, 'Not found.');
      if (!admin && t.assigned && t.assigned !== me.id) fail(403, 'That to-do is for someone else.');
      await db.prepare('UPDATE todos SET done_at = ?, done_by = ? WHERE id = ?').bind(b.done ? new Date().toISOString() : null, b.done ? me.id : null, t.id).run();
      return json({ ok: true });
    }
    case 'DELETE todos': need(canSchedule, 'Only Keighly or Casey can delete to-dos.');
      await db.prepare('DELETE FROM todos WHERE id = ?').bind(p[1] || '').run(); return json({ ok: true });

    case 'GET visits': {
      const from = isDate(q.get('from')) ? q.get('from') : new Date().toISOString().slice(0, 10);
      const rows = await all(db.prepare('SELECT v.*, u.name AS by_name FROM visits v LEFT JOIN users u ON u.id = v.created_by WHERE v.date >= ? ORDER BY v.date, v.time LIMIT 100').bind(from));
      const names = Object.fromEntries((await all(db.prepare('SELECT id, name FROM users'))).map((u) => [u.id, u.name]));
      return json({ visits: rows.map((v) => { const acks = JSON.parse(v.acks || '[]'); return { id: v.id, name: v.name, date: v.date, time: v.time, note: v.note, by: v.by_name || '', seen: acks.includes(me.id), seenBy: admin ? acks.map((a) => names[a]).filter(Boolean) : undefined }; }) });
    }
    case 'POST visits': {
      if (p[1] && p[2] === 'ack') {
        const v = await db.prepare('SELECT * FROM visits WHERE id = ?').bind(p[1]).first(); if (!v) fail(404, 'Not found.');
        const acks = JSON.parse(v.acks || '[]'); if (!acks.includes(me.id)) acks.push(me.id);
        await db.prepare('UPDATE visits SET acks = ? WHERE id = ?').bind(JSON.stringify(acks), v.id).run();
        return json({ ok: true });
      }
      adminOnly();
      const name = text(b.name, 60) || 'Ken'; if (!isDate(b.date)) bad('Pick a day.');
      if (b.time && !isTime(b.time)) bad('Enter a valid time.');
      await db.prepare('INSERT INTO visits (id, name, date, time, note, created, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(rand(8), name, b.date, b.time || '', text(b.note, 300), new Date().toISOString(), me.id).run();
      // who to tell: aides scheduled that day, otherwise every active aide
      let aides = await all(db.prepare("SELECT DISTINCT u.id, u.name, u.phone, u.lang FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.date = ? AND u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND u.id != ?").bind(b.date, me.id));
      if (!aides.length) aides = await all(db.prepare("SELECT id, name, phone, lang FROM users u WHERE u.active = 1 AND (u.role = 'aide' OR u.works = 1) AND u.id != ?").bind(me.id));
      const t12 = (t) => { let [h, m] = t.split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h >= 12 ? ' PM' : ' AM'); };
      const dayTxt = new Date(b.date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
      const msg = `Heads up: ${name} is coming to see ${(await title()) || 'her'} ${b.today === b.date ? 'today' : 'on ' + dayTxt}${b.time ? ' around ' + t12(b.time) : ''}.${b.note ? ' ' + text(b.note, 300) : ''} (from ${me.name.split(' ')[0]})`;
      const KDAY = ['კვირას', 'ორშაბათს', 'სამშაბათს', 'ოთხშაბათს', 'ხუთშაბათს', 'პარასკევს', 'შაბათს'], dk = new Date(b.date + 'T00:00:00Z').getUTCDay();
      const msgKa = aides.some((a) => a.lang === 'ka') ? `ყურადღება: ${name} მოდის ${(await title()) || 'მის'} სანახავად ${b.today === b.date ? 'დღეს' : KDAY[dk] + ', ' + b.date.slice(8).replace(/^0/, '') + '.' + b.date.slice(5, 7)}${b.time ? ', დაახლოებით ' + b.time.replace(/^0/, '') + '-ზე' : ''}.${b.note ? ' ' + await trOne(env, db, text(b.note, 300), 'ka') : ''} (${me.name.split(' ')[0]})` : '';
      const texted = [];
      if (env.TWILIO_SID) for (const a of aides) if ((await sendText(env, a.phone, a.lang === 'ka' ? msgKa : msg)).ok) texted.push(a.id);
      ctx.waitUntil(pushTo(db, url.origin, aides.map((a) => ({ user: a.id, title: a.lang === 'ka' ? `${name} მოდის` : `${name} is coming`, body: a.lang === 'ka' ? msgKa : msg, url: '/#shifts', tag: 'visit' }))));
      return json({ ok: true, message: msg, aides: aides.map((a) => ({ id: a.id, name: a.name, phone: a.phone || '', texted: texted.includes(a.id), message: a.lang === 'ka' ? msgKa : msg })), autoText: !!env.TWILIO_SID });
    }
    case 'DELETE visits': adminOnly();
      await db.prepare('DELETE FROM visits WHERE id = ?').bind(p[1] || '').run(); return json({ ok: true });


    case 'GET schedstatus': {
      const w = schedWeek(q.get('week'));
      // weeks now start on Friday; a schedule submitted under the old Monday weeks still counts
      return json({ submitted: (await setting(db, 'schedsub:' + w)) || (isFri(w) ? await setting(db, 'schedsub:' + addDays(w, 3)) : null) || null });
    }
    case 'POST schedstatus': {
      need(canSchedule, 'Only Keighly or Casey can change the schedule.');
      const w = schedWeek(b.week);
      if (!b.submitted) { await db.prepare('DELETE FROM settings WHERE key IN (?, ?)').bind('schedsub:' + w, 'schedsub:' + addDays(w, 3)).run(); return json({ ok: true }); }
      const rows = await all(db.prepare("SELECT s.*, u.name, u.phone, u.lang FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.date >= ? AND s.date <= ? AND u.active = 1 AND u.id != ? ORDER BY s.date, s.t_in").bind(w, addDays(w, 6), me.id));
      if (!rows.length) bad('Nobody else is on the schedule this week.');
      const EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], KD = ['კვ', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'];
      const t12 = (t) => { let [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h >= 12 ? ' PM' : ' AM'); };
      const t24 = (t) => t.replace(/^0/, '');
      const dd = (d) => new Date(d + 'T00:00:00Z').getUTCDay(), md = (d) => +d.slice(8) + '.' + d.slice(5, 7);
      const people = [...new Map(rows.map((r) => [r.user_id, r])).values()], from = me.name.split(' ')[0], wk = fmtWeek(w);
      const aides = [], now = new Date().toISOString(), st = [];
      for (const u of people) {
        const mine = rows.filter((r) => r.user_id === u.user_id);
        const body = u.lang === 'ka'
          ? `შენი განრიგი (${md(w)}–${md(addDays(w, 6))}):\n` + mine.map((r) => `${KD[dd(r.date)]} ${md(r.date)}: ${t24(r.t_in)}–${t24(r.t_out)}${r.next_day ? ' (მეორე დღეს)' : ''}`).join('\n')
          : `Your schedule for the week of ${wk}:\n` + mine.map((r) => `${EN[dd(r.date)]} ${+r.date.slice(5, 7)}/${+r.date.slice(8)}: ${t12(r.t_in)} – ${t12(r.t_out)}${r.next_day ? ' next day' : ''}`).join('\n');
        st.push(db.prepare('INSERT INTO notes (id, user_id, at, tag, body, to_user, photo) VALUES (?, ?, ?, ?, ?, ?, 0)').bind(rand(8), me.id, now, 'Schedule', body, u.user_id));
        const message = body + (u.lang === 'ka' ? `\n(${from})` : `\n(from ${from})`);
        const texted = !!(env.TWILIO_SID && u.phone && (await sendText(env, u.phone, message)).ok);
        aides.push({ id: u.user_id, name: u.name, phone: u.phone || '', texted, message });
      }
      st.push(db.prepare("DELETE FROM notes WHERE tag = 'Schedule' AND seen_at IS NULL AND at < ? AND to_user IN (" + people.map(() => '?').join(',') + ')').bind(now, ...people.map((u) => u.user_id)));
      await db.batch(st);
      await putSetting(db, 'schedsub:' + w, now);
      const langOf = Object.fromEntries(people.map((u) => [u.user_id, u.lang]));
      ctx.waitUntil(pushTo(db, url.origin, aides.map((a) => ({ user: a.id, title: langOf[a.id] === 'ka' ? 'შენი განრიგი მზადაა' : 'Your schedule is ready', body: a.message, url: '/#shifts', tag: 'schedule' }))));
      return json({ ok: true, aides, autoText: !!env.TWILIO_SID });
    }
    case 'PUT settings': need(isOwner, 'Only Casey can change settings.');
      if (b.title !== undefined) await putSetting(db, 'title', text(b.title, 60));
      if (b.alert_email !== undefined) await putSetting(db, 'alert_email', text(b.alert_email, 300));
      if (b.summary_email !== undefined) await putSetting(db, 'summary_email', text(b.summary_email, 300));
      if (b.email_cc !== undefined) await putSetting(db, 'email_cc', text(b.email_cc, 300));
      return json({ ok: true });
    case 'POST testemail': {
      need(isOwner, 'Only Casey can change settings.');
      const r = await sendEmail(env, db, 'Care log alerts are working', ['This is a test from your care log.', 'You’ll get an email like this whenever an aide submits their hours or expenses for the week.'], url.origin + '/#week');
      if (!r.ok) bad(r.error);
      return json({ ok: true });
    }
  }
  fail(404, 'Not found.');
}
