'use strict';
window.__appOk = true; // index.html shows an 'update your phone' note if this never runs
(() => {
/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const ux = (v) => (String(v ?? '') ? `<span class="ux">${esc(v)}</span>` : '');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (s) => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const today = () => ymd(new Date());
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const short = (s) => MON[parse(s).getMonth()].slice(0, 3) + ' ' + parse(s).getDate();
const dayName = (s) => DOW[parse(s).getDay()];
const longDate = (s) => dayName(s) + ', ' + MON[parse(s).getMonth()] + ' ' + parse(s).getDate();
const relDay = (s) => s === today() ? 'Today' : s === addDays(today(), 1) ? 'Tomorrow' : s === addDays(today(), -1) ? 'Yesterday' : longDate(s);
// weeks follow the pay period: Friday 12 PM to Friday 12 PM (stored by the Monday in between)
const weekLabel = (w) => { const a = addDays(w, -3), e = addDays(w, 4); return 'Fri ' + (parse(a).getMonth() === parse(e).getMonth() ? short(a) + ' – ' + parse(e).getDate() : short(a) + ' – ' + short(e)); };
// the pay period someone is in right now: from Friday 12 PM on, aides are already in next week's; Josh and Casey still see the one being paid until its hours are all submitted (or Monday comes)
const payLate = () => { const m = mondayOf(today()); return today() > addDays(m, 4) || (today() === addDays(m, 4) && new Date().getHours() >= 12); };
const curWeek = () => { const m = mondayOf(today()); if (!S.me || !['aide', 'admin'].includes(S.me.role)) return payLate() && S.prevDone === m ? addDays(m, 7) : m; return payLate() ? addDays(m, 7) : m; };
const nowWeek = () => { S.prevChk = ''; return curWeek(); }; // jump to the current week, checking again whether last week's hours are all in
const t12 = (t) => { if (!/^\d{2}:\d{2}$/.test(t || '')) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; return (h % 12 || 12) + ':' + pad(m) + ' ' + ap; };
const sumHours = (days) => Object.values(days || {}).reduce((a, h) => a + (Number(h) || 0), 0);
// a week's hours including Keighly's admin hours (a weekly number, not tied to a day)
const perHrs = (d) => (d.user && d.user.payVia === 'sidekick') || !d.bill ? wkHrs(d) : d.bill.hours; // hours in the pay period
const wkHrs = (d) => sumHours(d.days) + (Number(d.mgmt) || 0);
const viaLabel = () => 'Zelle'; // everyone Josh pays is paid with Zelle (Keighly's shifts are paid by Sidekick, not Josh)
// pay periods: Friday's pay covers last week's Friday 12 PM to this Friday 12 PM; Friday after noon, Saturday and Sunday roll over
const LATE = (w, day) => day >= addDays(w, 4); // Friday to Sunday stay open after the week is submitted
const billParts = (b) => [b.lateHrs ? `${fmtH(b.lateHrs)} added after last week was paid` : '', (b.inHrs - (b.lateHrs || 0)) > 0 || b.inExp ? `${b.inHrs - (b.lateHrs || 0) > 0 ? fmtH(r2c(b.inHrs - (b.lateHrs || 0))) : ''}${b.inHrs - (b.lateHrs || 0) > 0 && b.inExp ? ' + ' : ''}${b.inExp ? money(b.inExp) + ' expenses' : ''} last Friday 12 PM to Sunday` : '',
  b.ownHrs ? `${fmtH(b.ownHrs)} Monday to Friday 12 PM` : '', b.mgmt ? `${fmtH(b.mgmt)} admin` : '', b.ownExp ? `${money(b.ownExp)} expenses` : ''].filter(Boolean).join(' + ') || 'Nothing yet';
// Friday: how much of the day's hours fall after 12 PM (by the scheduled shift times), same math as the server
const friPm = (hrs, shifts) => { hrs = Number(hrs) || 0; if (!hrs) return 0; let before = 0, all = 0;
  for (const x of shifts || []) { const a = hm(x.t_in), b = hm(x.t_out) + (over(x) ? 1440 : 0); all += b - a; before += Math.max(0, Math.min(b, 720) - a); }
  return all ? round2(hrs - Math.round(hrs * before / all * 100) / 100) : 0; };
const npCount = (h) => `<span class="npc">${esc(fmtH(h || 0))}</span>`; // always shown, 0 hrs until hours are entered
const spans = (parts) => parts.filter(Boolean).map((p) => `<span>${esc(p)}</span>`).join('<span> + </span>');
const billCard = (d) => { const b = d.bill; if (!b || expOnly(d.user)) return ''; const m = (x) => (b.rate ? money(x) : '');
  const inn = [b.lateHrs ? `${fmtH(b.lateHrs)} added after last week was paid` : '', b.inHrs - (b.lateHrs || 0) > 0 ? `${fmtH(r2c(b.inHrs - (b.lateHrs || 0)))} last Friday 12 PM to Sunday` : '', b.inExp ? `${money(b.inExp)} weekend expenses` : '', b.ownHrs ? `${fmtH(b.ownHrs)} Monday to Friday 12 PM` : '', b.mgmt ? `${fmtH(b.mgmt)} admin` : '', b.ownExp ? `${money(b.ownExp)} expenses` : ''];
  const out = [b.outHrs ? `${fmtH(b.outHrs)} from Friday 12 PM to Sunday` : '', b.outExp ? `${money(b.outExp)} weekend expenses` : ''];
  return `<div class="card list billcard" id="billcard"><div class="item"><div class="main"><div class="t">Paid this Friday</div><div class="s">${inn.some(Boolean) ? spans(inn) : '<span>Nothing yet</span>'}</div></div><div class="r"><b>${b.rate ? money(b.owed) : fmtH(b.hours)}</b></div></div>
  <div class="item"><div class="main"><div class="t">Carries over to next week</div><div class="s">${out.some(Boolean) ? spans(out) : '<span>Hours after Friday 12 PM, Saturday and Sunday get paid next Friday.</span>'}</div></div><div class="r">${b.outHrs || b.outExp ? m(b.outWages + b.outExp) : ''}</div></div></div>`; };
// one-time notice about pay periods, until they tap Got it
const payNote = (tab) => { if (!S.me || S.me.role === 'helper' || S.viewAs || lsGet('cl_paynote1')) return ''; const aide = S.me.role === 'aide';
  if (!(aide ? ['shifts', 'hours'] : ['shifts', 'week', 'hours']).includes(tab)) return '';
  return `<div class="card pushbar paynote"><div class="main"><b>How pay works now</b><span>${aide ? 'Keep entering your hours every day and submit on Friday. Friday’s pay covers your hours up to Friday 12 PM. Anything after that, plus Saturday and Sunday, rolls into the next Friday’s pay. Your Hours tab shows what’s paid this Friday and what carries over.' : 'Each Friday’s pay now runs from the previous Friday at 12 PM to this Friday at 12 PM. Hours after Friday noon, plus Saturday and Sunday, roll into the next week automatically. The amounts owed already include it.'}</span></div><div class="actions"><button class="btn" data-act="paynoteok">Got it</button></div></div>`; };
async function refreshBill() { try { const d = await api('week?week=' + S.week); S.data.wk.bill = d.bill; const c = $('#billcard'); if (c) c.outerHTML = billCard(d); const bp = $('#bpay'); if (bp && d.bill) bp.textContent = money(d.bill.owed);
  const t = perHrs(d), ht = $('#htot'), bt = $('#btot'), sb = $('#subhrs'); if (ht) ht.textContent = round2(t); if (bt) bt.textContent = round2(t); if (sb) sb.disabled = !t;
  const pp = document.getElementById('np-' + addDays(S.week, -3)); if (pp && d.bill && d.bill.period) pp.innerHTML = npCount(d.bill.period[0].hrs); } catch (e) { /* the totals refresh on the next visit */ } }
// Keighly: shift hours are paid through Sidekick; admin hours and expenses are paid with Zelle
const r2c = (n) => Math.round(n * 100) / 100;
const splitPay = (shiftHrs, adminHrs, rate, exp) => ({ sk: r2c(shiftHrs * rate), zl: r2c(adminHrs * rate + exp) });
const splitHint = (sp) => `<div class="hint"><b>${money(sp.sk)} through Sidekick</b> (shifts) · <b>${money(sp.zl)} with Zelle</b> (admin hours${sp.exp ? ' + expenses' : ''})</div>`;
const round2 = (h) => Math.round(h * 100) / 100;
const fmtH = (h) => { const v = round2(h); return v + (v === 1 ? ' hr' : ' hrs'); };
const money = (n) => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
// chat headers: "Today 3:14 PM", "Yesterday 9 AM", "Mon, Nov 30 · 12:21 PM"
const whenShort = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; const day = ymd(d), t = t12(pad(d.getHours()) + ':' + pad(d.getMinutes()));
  return day === today() ? 'Today ' + t : day === addDays(today(), -1) ? 'Yesterday ' + t : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + t; };
const when = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; return relDay(ymd(d)) + ' at ' + t12(pad(d.getHours()) + ':' + pad(d.getMinutes())); };
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const COLORS = ['#0071e3', '#34a853', '#ff9500', '#af52de', '#ff2d55', '#30b0c7', '#5856d6', '#a2845e'];
const colorOf = (id) => S.colors?.[id] || colorOf0(id);
const colorOf0 = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const genPassword = () => { const w = ['maple', 'river', 'cedar', 'sunny', 'harbor', 'meadow', 'garden', 'willow', 'amber', 'orchard', 'pebble', 'lantern']; const r = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n; return w[r(w.length)] + '-' + w[r(w.length)] + '-' + (10 + r(90)); };
const CATS = ['Groceries', 'Pharmacy', 'Transport', 'Household', 'Meals', 'Activities', 'Other'];

const I = {
  today: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="4.5" y="6" width="19" height="17.5" rx="3.5"/><path d="M4.5 11h19M9.5 3.5v4M18.5 3.5v4"/><circle cx="14" cy="16.5" r="1.6" fill="currentColor" stroke="none"/></svg>',
  clock: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="14" cy="14" r="9.5"/><path d="M14 8.5V14l3.5 2.5"/></svg>',
  receipt: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h14v20l-2.3-1.6L16.3 24 14 22.4 11.7 24l-2.4-1.6L7 24z"/><path d="M10.5 10h7M10.5 14h7M10.5 18h4"/></svg>',
  notes: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6.5A2.5 2.5 0 0 1 8.5 4h11A2.5 2.5 0 0 1 22 6.5V18l-6 6H8.5A2.5 2.5 0 0 1 6 21.5z"/><path d="M22 18h-3.5a2.5 2.5 0 0 0-2.5 2.5V24M10 10h8M10 14h5"/></svg>',
  week: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M7 22V14M14 22V7M21 22v-5"/></svg>',
  team: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="10" r="4"/><path d="M3.5 23c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5"/><circle cx="20" cy="9.5" r="3"/><path d="M19.5 15.5c2.8.2 4.6 2.4 5 5.5"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 9 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5l6 6-6 6"/></svg>',
  left: '<svg viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 1.5l-5 5 5 5"/></svg>',
  right: '<svg viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5l5 5-5 5"/></svg>',
  camera: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 9.5A2.5 2.5 0 0 1 6.5 7h3l2-2.5h5l2 2.5h3A2.5 2.5 0 0 1 24 9.5v11a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 4 20.5z"/><circle cx="14" cy="14.5" r="4.2"/></svg>',
  check: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="4.5" width="19" height="19" rx="5"/><path d="M9.5 14.5l3 3 6-7"/></svg>',
  chat: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 7.5A3.5 3.5 0 0 1 8.5 4h11A3.5 3.5 0 0 1 23 7.5v8a3.5 3.5 0 0 1-3.5 3.5H12l-5 4.5V19h0a2 2 0 0 1-2-2z"/></svg>',
  x: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9"/></svg>',
  heart: '<svg viewBox="0 0 180 180"><rect width="180" height="180" rx="40" fill="#0071e3"/><path d="M90 134s-40-23-40-53a21 21 0 0 1 40-9 21 21 0 0 1 40 9c0 30-40 53-40 53z" fill="#fff"/></svg>',
};

/* ---------- state & api ---------- */
const S = { me: null, title: '', tab: '', week: mondayOf(today()), data: {}, settings: {} };
/* ---------- language: English or Georgian (ქართული) ----------
   The app is written in English. For someone who picks Georgian, every screen is translated
   on the phone as it appears, from the word list below. What people type (chat, notes, to-dos,
   visits) is marked with class "ux" and translated by the server instead, in both directions. */
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const curLang = () => (S.me ? (S.me.role === 'aide' && S.me.lang === 'ka' ? 'ka' : S.me.role === 'helper' && S.me.lang === 'he' ? 'he' : 'en') : (['ka', 'he'].includes(lsGet('cl_lang')) ? lsGet('cl_lang') : 'en'));
const OTHER_LANG = { aide: ['ka', 'ქარ'], helper: ['he', 'עב'] }; // the second language each kind of user can switch to
const setDir = () => { const l = curLang(); document.documentElement.lang = l; document.documentElement.dir = l === 'he' ? 'rtl' : 'ltr'; };
const KA_RE = /[Ⴀ-ჿ]/;
const KD = { Sunday: 'კვირა', Monday: 'ორშაბათი', Tuesday: 'სამშაბათი', Wednesday: 'ოთხშაბათი', Thursday: 'ხუთშაბათი', Friday: 'პარასკევი', Saturday: 'შაბათი' };
const KDS = { Sun: 'კვ', Mon: 'ორშ', Tue: 'სამ', Wed: 'ოთხ', Thu: 'ხუთ', Fri: 'პარ', Sat: 'შაბ' };
const KM = { January: 'იანვარი', February: 'თებერვალი', March: 'მარტი', April: 'აპრილი', May: 'მაისი', June: 'ივნისი', July: 'ივლისი', August: 'აგვისტო', September: 'სექტემბერი', October: 'ოქტომბერი', November: 'ნოემბერი', December: 'დეკემბერი' };
const KMS = { Jan: 'იან', Feb: 'თებ', Mar: 'მარ', Apr: 'აპრ', May: 'მაი', Jun: 'ივნ', Jul: 'ივლ', Aug: 'აგვ', Sep: 'სექ', Oct: 'ოქტ', Nov: 'ნოე', Dec: 'დეკ' };
const KA = {
  'Happy Holidays! 🎁': 'გილოცავ დღესასწაულებს! 🎁',
  'Send to': 'ვის', 'Change who it’s to': 'მიმღების შეცვლა',
  Delete: 'წაშლა', Copy: 'კოპირება', Reply: 'პასუხი', 'Delete this message?': 'წავშალო ეს შეტყობინება?', 'It disappears for everyone. This can’t be undone.': 'ყველასთვის გაქრება. ამის დაბრუნება შეუძლებელია.', 'Message deleted': 'შეტყობინება წაიშალა', 'Replying to everyone': 'პასუხი ყველას',
  When: 'როდის', Time: 'დრო', Where: 'სად', Note: 'შენიშვნა', 'Added by': 'დაამატა', 'All day': 'მთელი დღე', 'Open in Maps': 'რუკაზე გახსნა',
  'There are gaps in this week': 'ამ კვირაში არის ცარიელი დრო', 'Nobody is scheduled at these times:': 'ამ დროს არავინაა დაგეგმილი:', 'Go back and fix': 'დაბრუნება და შესწორება', 'Submit anyway': 'მაინც გაგზავნა',
  'Remember to click Submit': 'არ დაგავიწყდეს „გაგზავნის“ დაჭერა',
  'Who’s next': 'ვინ მოდის შემდეგ', 'Add a note': 'შენიშვნის დამატება', 'Nobody else is on the schedule yet.': 'განრიგში ჯერ სხვა არავინაა.',
  'Schedule': 'განრიგი', 'The schedule': 'განრიგი', 'Everyone’s shifts by day, week or month. Yours are the bright ones, so you can see who comes after you.': 'ყველას ცვლები დღის, კვირის ან თვის მიხედვით. შენი ცვლები ნათელია, ასე ნახავ, ვინ მოდის შენ შემდეგ.',
  'Next 7 days': 'შემდეგი 7 დღე', 'The 7 days after': 'მომდევნო 7 დღე', 'Last 7 days': 'ბოლო 7 დღე',
  'Tap View More, then “Add to Home Screen”': 'დააჭირე View More-ს, შემდეგ „Add to Home Screen“-ს', 'View More is the round ⌄ button at the bottom right of the menu.': 'View More არის მრგვალი ⌄ ღილაკი მენიუს ქვედა მარჯვენა კუთხეში.', '3. Tap View More': '3. დააჭირე View More-ს', '4. Tap “Add to Home Screen”': '4. დააჭირე „Add to Home Screen“', '5. Tap Add': '5. დააჭირე Add-ს', '6. Done! Open Care Log': '6. მზადაა! გახსენი Care Log',
  'Example, just watch': 'მაგალითი, უბრალოდ უყურე', '1. Tap ☰': '1. დააჭირე ☰', '2. Tap Share': '2. დააჭირე Share-ს', '3. Tap “Add to Home Screen”': '3. დააჭირე „Add to Home Screen“', '4. Tap Add': '4. დააჭირე Add-ს', '5. Done! Open Care Log': '5. მზადაა! გახსენი Care Log',
  'My web address is at the top': 'ჩემი მისამართის ზოლი ზემოთაა', 'My web address is at the bottom': 'ჩემი მისამართის ზოლი ქვემოთაა',
  'At the top of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)': 'ეკრანის ზედა ნაწილში, მისამართის ზოლის მარცხენა კიდეში. (ზოგ iPhone-ზე ასე გამოიყურება: •••.)',
  'Tap ☰ here': 'დააჭირე ☰ აქ',
  'Open this page in Safari': 'გახსენი ეს გვერდი Safari-ში', 'Tap “Copy link” below, open the Safari app, paste it into the address bar and go. Then follow the steps there.': 'დააჭირე „ბმულის კოპირებას“ ქვემოთ, გახსენი Safari, ჩასვი მისამართის ველში და გადადი. შემდეგ მიჰყევი იქ მოცემულ ნაბიჯებს.',
  'Copy link': 'ბმულის კოპირება', 'Copied. Now open Safari and paste it.': 'დაკოპირდა. ახლა გახსენი Safari და ჩასვი.', 'Tap the ☰ button in the web address bar': 'დააჭირე ☰ ღილაკს მისამართის ზოლში', 'At the bottom of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)': 'ეკრანის ქვედა ნაწილში, მისამართის ზოლის მარცხენა კიდეში. (ზოგ iPhone-ზე ასე გამოიყურება: •••.)',
  'Tap Share': 'დააჭირე „გაზიარებას“ (Share)', 'It’s at the top of the menu that opens.': 'ის გახსნილი მენიუს ზედა ნაწილშია.', 'Leave “Open as Web App” on, then tap Add': 'დატოვე „Open as Web App“ ჩართული და დააჭირე Add-ს', 'Add is at the top right.': 'Add ზედა მარჯვენა კუთხეშია.',
  'Scroll down the list. If it isn’t there, tap View More.': 'ჩამოსქროლე სია. თუ იქ არ არის, დააჭირე View More-ს.', 'At the bottom of the screen (the square with the arrow). If you don’t see it, tap ••• first.': 'ეკრანის ქვედა ნაწილში (კვადრატი ისრით). თუ ვერ ხედავ, ჯერ დააჭირე •••-ს.',
  'Don’t see these buttons? This page may be open inside another app. Open it in Safari instead.': 'ვერ ხედავ ამ ღილაკებს? შესაძლოა გვერდი სხვა აპლიკაციაშია გახსნილი. გახსენი Safari-ში.',
  'Enter your hours': 'შეიყვანე საათები', 'For each day you worked, enter your hours from the list. Stayed longer or left early? Enter the real number. It saves by itself.': 'ყოველი სამუშაო დღისთვის შეიყვანე საათები სიიდან. დიდხანს დარჩი ან ადრე წახვედი? შეიყვანე რეალური რიცხვი. თავისით ინახება.',
  'Enter the hours you actually worked. More or less than scheduled is fine.': 'შეიყვანე, რამდენი საათი რეალურად იმუშავე. დაგეგმილზე მეტი ან ნაკლები არაა პრობლემა.', 'Enter hours': 'საათები',
  'Type the hours you actually worked. More or less than scheduled is fine.': 'ჩაწერე, რამდენი საათი რეალურად იმუშავე. დაგეგმილზე მეტი ან ნაკლები არაა პრობლემა.',
  'Overnight: put all the hours here, on the day it started.': 'ღამის ცვლა: ყველა საათი ჩაწერე აქ, იმ დღეს, როცა დაიწყო.', 'Overnight:': 'ღამის ცვლა:', 'put all hours here on the day it started.': 'ყველა საათი ჩაწერე აქ, იმ დღეს, როცა დაიწყო.',
  'To everyone': 'ყველას', 'Read by everyone': 'ყველამ წაიკითხა', 'Not read yet': 'ჯერ არ წაუკითხავთ', Read: 'წაკითხულია',
  'Add appointment': 'ვიზიტის დამატება', Starts: 'იწყება', Ends: 'მთავრდება', 'Only Keighly or the family can change that one.': 'ამის შეცვლა მხოლოდ ქეილის ან ოჯახს შეუძლია.',
  'Your Home page shows who works after you. Before you leave, write them a note here.': 'მთავარ გვერდზე ჩანს, ვინ მუშაობს შენ შემდეგ. წასვლამდე დაუტოვე შენიშვნა აქ.',
  'All your shifts, by day, week or month. Overnight shifts carry on into the next morning.': 'ყველა შენი ცვლა დღის, კვირის ან თვის მიხედვით. ღამის ცვლა გრძელდება მეორე დილამდე.',
  'Who’s next': 'ვინ არის შემდეგი',
  'Scroll for all 24 hours. Tap a block to see it.': 'გადაახვიეთ 24 საათის სანახავად. შეეხეთ ბლოკს სანახავად.',
  'My schedule': 'ჩემი განრიგი',
  // tabs, headings
  'Home': 'მთავარი', 'Hours & Expenses': 'საათები და ხარჯები', 'My Hours & Expenses': 'ჩემი საათები და ხარჯები', 'Chat': 'ჩატი',
  'Hours & Expenses.': 'საათები და ხარჯები.', 'My Hours & Expenses.': 'ჩემი საათები და ხარჯები.', 'Hours': 'საათები', 'Expenses': 'ხარჯები',
  'Today': 'დღეს', 'To-do': 'დავალებები', 'Coming up': 'მომავალი', 'Your upcoming shifts': 'შენი მომავალი ცვლები', 'Team chat': 'გუნდის ჩატი', 'Chat.': 'ჩატი.',
  'Good morning': 'დილა მშვიდობისა', 'Good afternoon': 'შუადღე მშვიდობისა', 'Good evening': 'საღამო მშვიდობისა',
  // home
  'Log today’s hours when you’re done': 'როცა დაამთავრებ, ჩაწერე დღევანდელი საათები', 'Hours submitted for this week': 'ამ კვირის საათები გაგზავნილია',
  'You’re not working today': 'დღეს არ მუშაობ', 'Got it': 'გასაგებია', 'Seen': 'ნანახია', 'Open': 'გახსნა', 'Write': 'დაწერა',
  'It’s Friday. Log your hours to get paid': 'დღეს პარასკევია. ჩაწერე საათები, რომ ხელფასი მიიღო', 'Your hours aren’t in yet': 'საათები ჯერ არ გაგიგზავნია',
  'Enter this week’s hours, then tap Submit': 'ჩაწერე ამ კვირის საათები და დააჭირე „გაგზავნას“',
  'Leave a note for the next person': 'დაუტოვე შენიშვნა შემდეგ ადამიანს', 'It pops up for whoever works next': 'გამოჩნდება მასთან, ვინც შემდეგ მუშაობს',
  'To buy': 'საყიდელი', 'Everyone': 'ყველა', 'Done': 'შესრულებულია', 'No more shifts scheduled.': 'სხვა ცვლა არ არის დაგეგმილი.',
  'When Keighly adds your shifts, they’ll show up here.': 'როცა Keighly დაგიმატებს ცვლებს, აქ გამოჩნდება.', 'Sent a photo': 'ფოტო გამოგზავნა',
  // hours & expenses
  'Type how many hours you worked on each scheduled day, like 8 or 7.5.': 'ჩაწერე, რამდენი საათი იმუშავე თითოეულ დაგეგმილ დღეს, მაგალითად 8 ან 7.5.',
  'Your hours for the week.': 'შენი ამ კვირის საათები.', 'You’re not on the schedule this week, so there’s nothing to log.': 'ამ კვირაში განრიგში არ ხარ, ამიტომ ჩასაწერი არაფერია.',
  'Total this week': 'სულ ამ კვირაში', 'hrs': 'სთ', 'Not scheduled': 'არ არის დაგეგმილი', 'Approved': 'დამტკიცებულია', 'The family approved this week.': 'ოჯახმა ეს კვირა დაამტკიცა.',
  'Submitted': 'გაგზავნილია', 'Make changes': 'შეცვლა', 'Edit': 'რედაქტირება', 'Your week is submitted.': 'შენი კვირა გაგზავნილია.', 'Tap Edit to change something, then submit again.': 'შესაცვლელად დააჭირე „რედაქტირებას“, მერე ისევ გაგზავნე.',
  'This week is open for you: enter the hours you worked each day, up to 24.': 'ეს კვირა შენთვის ღიაა: შეიყვანე, რამდენი საათი იმუშავე ყოველ დღეს, მაქსიმუმ 24.', 'Enter up to 24 hours for one day.': 'ერთ დღეზე შეიყვანე მაქსიმუმ 24 საათი.', 'You can make changes now. Submit again when you’re done.': 'ახლა შეგიძლია შეცვალო. როცა მორჩები, ისევ გაგზავნე.', 'Submit my week': 'ჩემი კვირის გაგზავნა',
  'Everything saves as you go. Submit once at the end of the week so you get paid.': 'ყველაფერი თავისით ინახება. კვირის ბოლოს ერთხელ გაგზავნე, რომ ხელფასი მიიღო.',
  'Anything you paid for out of pocket.': 'ყველაფერი, რაც საკუთარი ფულით გადაიხადე.', 'Add a receipt': 'ქვითრის დამატება', 'Snap a photo and the amount fills in': 'გადაუღე ფოტო და თანხა თავისით ჩაიწერება',
  'No receipt? Log it by hand': 'ქვითარი არ გაქვს? ჩაწერე ხელით', 'Type in what you paid and what it was for': 'ჩაწერე, რამდენი გადაიხადე და რისთვის',
  'To be paid back': 'დასაბრუნებელი თანხა', 'Nothing logged this week.': 'ამ კვირაში არაფერია ჩაწერილი.', 'Tap Add a receipt when you buy something for her.': 'როცა მისთვის რამეს იყიდი, დააჭირე „ქვითრის დამატებას“.',
  'No receipt': 'ქვითრის გარეშე', 'Reimbursed': 'ანაზღაურებულია', 'The family paid you back for this week.': 'ოჯახმა ამ კვირის ხარჯები აგინაზღაურა.',
  'You’re not scheduled this week.': 'ამ კვირაში განრიგში არ ხარ.', 'You can add expenses for days you’re on the schedule.': 'ხარჯის დამატება შეგიძლია მხოლოდ იმ დღეებისთვის, როცა განრიგში ხარ.',
  'Groceries': 'საკვები', 'Pharmacy': 'აფთიაქი', 'Transport': 'ტრანსპორტი', 'Household': 'საოჯახო ნივთები', 'Meals': 'კვება', 'Activities': 'აქტივობები', 'Other': 'სხვა',
  'Log an expense': 'ხარჯის ჩაწერა', 'No receipt? Type in what you paid and what it was for.': 'ქვითარი არ გაქვს? ჩაწერე, რამდენი გადაიხადე და რისთვის.',
  'Retake photo': 'ხელახლა გადაღება', 'Amount': 'თანხა', 'What was it for?': 'რისთვის იყო?', 'Category': 'კატეგორია', 'Day': 'დღე', 'Add expense': 'ხარჯის დამატება',
  'Take photo': 'ფოტოს გადაღება', 'Choose from photos': 'ფოტოს არჩევა', 'Reading the receipt…': 'ქვითარს ვკითხულობ…', 'Preparing photo…': 'ფოტოს ვამზადებ…',
  'Couldn’t read the total. Please type it in.': 'ჯამი ვერ წავიკითხე. გთხოვ, ხელით ჩაწერე.', 'No receipt photo yet.': 'ქვითრის ფოტო ჯერ არ არის.', 'Remove expense': 'ხარჯის წაშლა',
  'Expense added': 'ხარჯი დაემატა', 'Expense removed': 'ხარჯი წაიშალა', 'Receipt added': 'ქვითარი დაემატა', 'Enter the amount.': 'ჩაწერე თანხა.',
  'No receipt photo yet. Tap Add expense again to save it without one.': 'ქვითრის ფოტო ჯერ არ არის. ფოტოს გარეშე შესანახად კიდევ ერთხელ დააჭირე „ხარჯის დამატებას“.',
  'Your week is sent to Josh': 'შენი კვირა გაეგზავნა Josh-ს', 'Prescription pickup': 'მაგ.: წამლის აღება', 'Tap a receipt to see it full size.': 'დააჭირე ქვითარს, რომ დიდად ნახო.',
  'Previous week': 'წინა კვირა', 'Next week': 'შემდეგი კვირა', 'Undo': 'გაუქმება', 'Remove': 'წაშლა',
  // chat and notes
  'Put Care Log on your phone': 'დაიმატე Care Log ტელეფონში', 'Then it opens like an app': 'შემდეგ აპივით გაიხსნება', 'Add': 'დამატება', 'Add to my phone': 'ტელეფონში დამატება',
  'Two taps. After that it opens like any other app.': 'ორი შეხება. შემდეგ ჩვეულებრივი აპივით გაიხსნება.', 'Tap the Share button': 'დააჭირე „გაზიარების“ ღილაკს',
  'The square with the arrow, at the bottom of the screen (top right in Chrome).': 'კვადრატი ისრით, ეკრანის ქვედა ნაწილში (Chrome-ში ზედა მარჯვენა კუთხეში).', 'Tap “Add to Home Screen”': 'დააჭირე „Add to Home Screen“-ს',
  'Scroll down the list if you don’t see it, then tap Add.': 'თუ ვერ ხედავ, სია ქვემოთ ჩამოწიე, შემდეგ დააჭირე Add-ს.', 'Tap the menu': 'დააჭირე მენიუს', 'The three dots at the top right of the screen.': 'სამი წერტილი ეკრანის ზედა მარჯვენა კუთხეში.',
  'First, put Care Log on your phone.': 'ჯერ დაიმატე Care Log ტელეფონში.', 'It takes a moment. After that it opens like any other app.': 'ერთი წუთი სჭირდება. შემდეგ ჩვეულებრივი აპივით გაიხსნება.',
  'Open Care Log from your home screen': 'გახსენი Care Log მთავარი ეკრანიდან', 'Look for the blue heart. You can close this page.': 'მოძებნე ლურჯი გული. ეს გვერდი შეგიძლია დახურო.',
  'At the top right, next to the web address.': 'ზედა მარჯვენა კუთხეში, ვებ-მისამართის გვერდით.',
  'Scroll down the list. If it isn’t there, tap View More. Then tap Add.': 'ჩამოწიე სია. თუ იქ არ არის, დააჭირე View More-ს. შემდეგ დააჭირე Add-ს.',
  'Type your hours': 'ჩაწერე საათები', 'Tap the box for each day you worked and type the hours, like 8. It saves by itself.': 'დააჭირე ველს ყოველ დღეს, როცა იმუშავე, და ჩაწერე საათები, მაგალითად 8. თავისით ინახება.',
  'Your shift, notes left for you and your to-dos are here. Tap Got it on alerts so the family knows you saw them.': 'აქ არის შენი ცვლა, შენთვის დატოვებული შენიშვნები და დავალებები. შეტყობინებებზე დააჭირე „გასაგებია“-ს, რომ ოჯახმა იცოდეს, რომ ნახე.',
  'Add a receipt': 'ქვითრის დამატება', 'Bought something for Lisina? Tap here and take a photo of the receipt. The amount fills in for you.': 'ლისინასთვის რამე იყიდე? დააჭირე აქ და გადაუღე ქვითარს ფოტო. თანხა თავისით ჩაიწერება.',
  'Every Friday, tap Submit my week. Friday’s pay covers your hours up to Friday 12 PM. Anything after that, plus Saturday and Sunday, is paid the next Friday.': 'ყოველ პარასკევს დააჭირე „ჩემი კვირის გაგზავნა“-ს. პარასკევის ანაზღაურება მოიცავს შენს საათებს პარასკევის 12 საათამდე. ამის შემდეგ, ასევე შაბათისა და კვირის საათები, მომდევნო პარასკევს გადაიხდება.',
  'How pay works now': 'როგორ ხდება ანაზღაურება ახლა', 'Keep entering your hours every day and submit on Friday. Friday’s pay covers your hours up to Friday 12 PM. Anything after that, plus Saturday and Sunday, rolls into the next Friday’s pay. Your Hours tab shows what’s paid this Friday and what carries over.': 'განაგრძე საათების ყოველდღე ჩაწერა და პარასკევს გაგზავნე. პარასკევის ანაზღაურება მოიცავს შენს საათებს პარასკევის 12 საათამდე. ამის შემდეგ, ასევე შაბათისა და კვირის საათები, გადადის მომდევნო პარასკევის ანაზღაურებაში. „საათების“ გვერდზე ჩანს, რა გადაიხდება ამ პარასკევს და რა გადადის.',
  'Paid this Friday': 'გადაიხდება ამ პარასკევს', 'Carries over to next week': 'გადადის მომდევნო კვირაზე', 'Nothing yet': 'ჯერ არაფერი', 'Your rate': 'შენი განაკვეთი', 'per hour': 'საათში',
  'Hours after Friday 12 PM, Saturday and Sunday get paid next Friday.': 'პარასკევის 12 საათის შემდეგ, შაბათისა და კვირის საათები მომდევნო პარასკევს გადაიხდება.',
  'After 12 PM → next week’s pay': '12 საათის შემდეგ → მომდევნო კვირის ანაზღაურება', '→ Next week’s pay': '→ მომდევნო კვირის ანაზღაურება',
  'Add a weekend receipt': 'შაბათ-კვირის ქვითრის დამატება', 'Saturday and Sunday receipts are paid back next Friday': 'შაბათ-კვირის ქვითრები მომდევნო პარასკევს ანაზღაურდება',
  'You can still add hours for Friday after 12 PM. They’re paid next Friday. To change anything else, tap Edit.': 'პარასკევის 12 საათის შემდეგ საათების დამატება ისევ შეგიძლია. ისინი მომდევნო პარასკევს გადაიხდება. სხვა ცვლილებისთვის დააჭირე „რედაქტირებას“.', 'Only after 12 PM counts here': 'აქ მხოლოდ 12 საათის შემდეგ ითვლება', 'Total this pay period': 'სულ ამ პერიოდში',
  'Submit on Friday': 'პარასკევს გაგზავნე', 'Every Friday, tap Submit my week. Josh checks it and pays you with Zelle.': 'ყოველ პარასკევს დააჭირე „ჩემი კვირის გაგზავნა“-ს. Josh შეამოწმებს და Zelle-ით გადაგიხდის.',
  'Leave a note': 'დატოვე შენიშვნა', 'Before you leave, write a note here for the next person. They see it when they start.': 'წასვლამდე აქ დაწერე შენიშვნა შემდეგი ადამიანისთვის. დაწყებისას ნახავს.',
  'Talk to the team': 'ესაუბრე გუნდს', 'Write to everyone here: the aides, Keighly and Josh. Then tap Send.': 'აქ მისწერე ყველას: აიდებს, Keighly-ს და Josh-ს. შემდეგ დააჭირე „გაგზავნა“-ს.',
  'Example': 'მაგალითი', 'Here’s a quick walkthrough.': 'აი, მოკლე გზამკვლევი.',
  'Turn on notifications': 'შეტყობინებების ჩართვა', "Your notifications are off": "შენი შეტყობინებები გამორთულია", "Turn them on so you don’t miss messages from the team, schedule changes, or the reminder to enter your hours.": "ჩართე, რომ არ გამოგრჩეს გუნდის წერილები, განრიგის ცვლილებები და საათების შეყვანის შეხსენება.", "Please turn them on in your phone’s Settings so you don’t miss messages from the team or schedule changes.": "გთხოვ, ჩართე ისინი ტელეფონის პარამეტრებში, რომ არ გამოგრჩეს გუნდის წერილები და განრიგის ცვლილებები.", "Open the Settings app": "გახსენი Settings (პარამეტრები)", "Tap Notifications": "დააჭირე Notifications-ს (შეტყობინებები)", "Tap Care Log": "დააჭირე Care Log-ს", "Scroll down the list of apps to find it.": "ჩამოსქროლე აპლიკაციების სია, რომ იპოვო.", "Turn on Allow Notifications": "ჩართე Allow Notifications", "Press and hold the Care Log icon": "დააჭირე და გეჭიროს Care Log-ის ხატულა", "On your home screen.": "მთავარ ეკრანზე.", "Tap App info (ⓘ)": "დააჭირე App info-ს (ⓘ)", 'Earlier messages': 'ძველი შეტყობინებები', 'Back to bottom': 'ბოლოში დაბრუნება', 'Your pay this week': 'შენი ანაზღაურება ამ კვირაში', 'Your pay': 'შენი ანაზღაურება', 'Skip for now': 'ახლა გამოტოვება', 'So your phone buzzes for new messages, schedule changes, and a reminder to enter your hours after each shift.': 'რომ ტელეფონმა შეგატყობინოს ახალ შეტყობინებებზე, განრიგის ცვლილებებზე და ყოველი ცვლის შემდეგ საათების შეყვანაზე.', 'So your phone buzzes for new messages and schedule changes.': 'რომ ტელეფონმა შეგატყობინოს ახალი წერილებისა და განრიგის ცვლილებების შესახებ.', 'Turn on': 'ჩართვა', 'Not now': 'ახლა არა', 'Notifications are on.': 'შეტყობინებები ჩართულია.', 'Notifications are off. You can turn them on later in your phone’s Settings.': 'შეტყობინებები გამორთულია. მოგვიანებით შეგიძლია ჩართო ტელეფონის პარამეტრებში.', 'Couldn’t turn on notifications. Try again in a moment.': 'შეტყობინებები ვერ ჩაირთო. ცოტა ხანში სცადე.',
  'Week': 'კვირა', 'Month': 'თვე',
  'Edit': 'რედაქტირება', 'Edited': 'შესწორებულია', 'Edit message': 'შეტყობინების შესწორება', 'Save': 'შენახვა', 'Message updated': 'შეტყობინება განახლდა', 'You can only edit your own messages.': 'მხოლოდ შენი შეტყობინებების შესწორება შეგიძლია.',
  'Care Log was updated.': 'Care Log განახლდა.',
  'Pinch or double-tap to zoom': 'გასადიდებლად გაწიე თითებით ან ორჯერ შეეხე',
  'Schedule': 'განრიგი', 'This week': 'ეს კვირა', 'Next week': 'შემდეგი კვირა', 'Last week': 'წინა კვირა', 'Tap a block to see it.': 'დააჭირე ბლოკს დეტალების სანახავად.', '● appointment or visitor. Tap a day to see it.': '● ვიზიტი ან სტუმარი. დააჭირე დღეს სანახავად.', 'Nobody scheduled and nothing on the calendar.': 'ამ დღეს არავინ მუშაობს და კალენდარი ცარიელია.',
  'Now open Care Log from your home screen.': 'ახლა გახსენი Care Log მთავარი ეკრანიდან.', 'At the bottom of the screen. If you don’t see it, tap ••• first.': 'ეკრანის ქვედა ნაწილში. თუ ვერ ხედავ, ჯერ დააჭირე •••-ს.',
  'Tap “Add to Home screen” or “Install app”': 'დააჭირე „Add to Home screen“-ს ან „Install app“-ს', 'Then tap Add or Install.': 'შემდეგ დააჭირე Add-ს ან Install-ს.', 'Not now': 'ახლა არა',
  'Your schedule is ready': 'შენი განრიგი მზადაა', 'Note for the next person': 'შენიშვნა შემდეგი ადამიანისთვის', 'Nobody else is on the schedule yet.': 'განრიგში სხვა ჯერ არავინაა.',
  'Add a photo (optional)': 'ფოტოს დამატება (არასავალდებულო)', 'Add a photo': 'ფოტოს დამატება', 'To': 'ვის:', 'Message': 'შეტყობინება', 'Send': 'გაგზავნა',
  'No messages yet. Say hello to the team.': 'შეტყობინებები ჯერ არ არის. მიესალმე გუნდს.', 'You': 'შენ', 'Note saved': 'შენიშვნა შენახულია', 'Write a note first.': 'ჯერ შენიშვნა დაწერე.',
  'Note posted': 'შენიშვნა გამოქვეყნდა', 'Save note': 'შენიშვნის შენახვა', 'That photo couldn’t be opened. Try taking it again.': 'ფოტო ვერ გაიხსნა. სცადე ხელახლა გადაღება.',
  // account, sign in
  'Signed in as': 'შესული ხარ როგორც', 'Change password': 'პაროლის შეცვლა', 'Current password': 'მიმდინარე პაროლი', 'New password': 'ახალი პაროლი',
  'Update password': 'პაროლის განახლება', 'How the app works': 'როგორ მუშაობს აპი', 'Sign out': 'გასვლა', 'Password updated': 'პაროლი განახლდა', 'Language': 'ენა',
  'Welcome to the care log.': 'მოგესალმებით მოვლის ჟურნალში.', 'Sign in.': 'შესვლა.', 'Sign in': 'შესვლა', 'First and last name': 'სახელი და გვარი', 'Your username is your name. Just choose a password.': 'შენი მომხმარებლის სახელი შენი სახელია. უბრალოდ აირჩიე პაროლი.', 'That name and password don’t match.': 'სახელი და პაროლი არ ემთხვევა.', 'Use your first and last name as your username.': 'მომხმარებლის სახელად გამოიყენე სახელი და გვარი.', 'Username': 'მომხმარებლის სახელი', 'Password': 'პაროლი',
  'Password (8+ characters)': 'პაროლი (მინიმუმ 8 სიმბოლო)', 'Forgot your password? Ask the family to reset it for you.': 'დაგავიწყდა პაროლი? სთხოვე ოჯახს, აღგიდგინოს.',
  'Create my account': 'ანგარიშის შექმნა', 'Tip: after you sign in, tap Share, then Add to Home Screen, so it opens like an app.': 'რჩევა: შესვლის შემდეგ დააჭირე „გაზიარებას“, შემდეგ „Add to Home Screen“-ს, რომ აპივით გაიხსნას.',
  'Can’t reach the site right now. Check your connection.': 'საიტთან კავშირი ვერ დამყარდა. შეამოწმე ინტერნეტი.', 'Something went wrong. Please try again.': 'რაღაც შეცდომა მოხდა. სცადე თავიდან.',
  'You’ve been signed out. Please sign in again.': 'სისტემიდან გამოხვედი. გთხოვ, თავიდან შედი.', 'Couldn’t load this page.': 'გვერდი ვერ ჩაიტვირთა.', 'Try again': 'თავიდან ცდა',
  'Wrong username or password.': 'მომხმარებლის სახელი ან პაროლი არასწორია.', 'Copied': 'დაკოპირდა', 'Saved': 'შენახულია',
  'Thanks, the family will see you got it': 'მადლობა, ოჯახი დაინახავს, რომ ნახე', 'Done. Thank you!': 'შესრულებულია. მადლობა!', 'Done. Add the receipt for it.': 'შესრულებულია. დაამატე ქვითარი.',
  'Marked as not done': 'მონიშნულია, როგორც შეუსრულებელი', 'Account': 'ანგარიში', 'Close': 'დახურვა',
  // walkthrough
  'Start at Home': 'დაიწყე მთავარი გვერდიდან',
  'Home starts with Today: your shift, notes left for you, her appointments and visitors like Ken. Then your to-dos, what’s coming up, and your shifts. Tap Got it on alerts so the family knows you saw them.': 'მთავარ გვერდზე პირველია „დღეს“: შენი ცვლა, შენთვის დატოვებული შენიშვნები, მისი ვიზიტები და სტუმრები, მაგალითად Ken. შემდეგ დავალებები, მომავალი მოვლენები და შენი ცვლები. დააჭირე „გასაგებია“, რომ ოჯახმა იცოდეს, რომ ნახე.',
  'Log your hours': 'ჩაწერე საათები',
  'In Hours & Expenses, type how many hours you worked each day, like 8 or 7.5. It saves as you type. You can only log hours on days you’re on the schedule.': '„საათები და ხარჯებში“ ჩაწერე, რამდენი საათი იმუშავე ყოველდღე, მაგალითად 8 ან 7.5. თავისით ინახება. საათების ჩაწერა მხოლოდ განრიგის დღეებშია შესაძლებელი.',
  'Snap your receipts': 'გადაუღე ქვითრებს',
  'Bought something for Lisina? In Hours & Expenses, tap Add a receipt. Snap a photo and the amount fills in for you. No receipt? Tap Log it by hand instead.': 'ლისინასთვის რამე იყიდე? „საათები და ხარჯებში“ დააჭირე „ქვითრის დამატებას“. გადაუღე ფოტო და თანხა თავისით ჩაიწერება. ქვითარი არ გაქვს? დააჭირე „ჩაწერე ხელით“.',
  'Submit on Fridays': 'პარასკევობით გაგზავნე',
  'Every Friday, tap Submit my week. Josh reviews the week and pays you with Zelle. You’ll see Paid when it’s done.': 'ყოველ პარასკევს დააჭირე „ჩემი კვირის გაგზავნას“. Josh გადახედავს კვირას და Zelle-ით გადაგიხდის. როცა გადახდილი იქნება, დაინახავ „გადახდილია“.',
  'Pass it on': 'გადაეცი ინფორმაცია',
  'Before you leave, tap Leave a note for the next person. It pops up for whoever works next. You can also write it at the top of Chat.': 'წასვლამდე დააჭირე „დაუტოვე შენიშვნა შემდეგ ადამიანს“. ის გამოჩნდება მასთან, ვინც შემდეგ მუშაობს. ასევე შეგიძლია დაწერო ჩატის ზედა ნაწილში.',
  'Talk to the team': 'ესაუბრე გუნდს',
  'Chat is one conversation for the whole care team: aides, Keighly and Josh. The box at the top sends a note to whoever works next.': 'ჩატი ერთი საერთო საუბარია მთელი გუნდისთვის: მომვლელები, Keighly და Josh. ზედა ველი შენიშვნას უგზავნის მას, ვინც შემდეგ მუშაობს.',
  'Keep it on your home screen': 'დაიმატე მთავარ ეკრანზე',
  'On iPhone, tap the Share button, then Add to Home Screen. On Android, tap the ⋮ menu, then Add to Home screen. It will open like an app.': 'iPhone-ზე დააჭირე „გაზიარებას“, შემდეგ „Add to Home Screen“-ს. Android-ზე დააჭირე ⋮ მენიუს, შემდეგ „Add to Home screen“-ს. აპივით გაიხსნება.',
  'Back': 'უკან', 'Next': 'შემდეგი', 'Get started': 'დავიწყოთ', 'Skip the tour': 'გამოტოვება',
  'You can see this again any time from your initials at the top right.': 'ამის ხელახლა ნახვა ნებისმიერ დროს შეგიძლია ზედა მარჯვენა კუთხეში, შენი ინიციალებიდან.',
  // server messages an aide can see
  'You can only log hours on days you’re scheduled. Ask Keighly to add the shift.': 'საათების ჩაწერა მხოლოდ განრიგის დღეებშია შესაძლებელი. სთხოვე Keighly-ს, დაამატოს ცვლა.',
  'You can only add expenses on days you’re scheduled.': 'ხარჯის დამატება მხოლოდ განრიგის დღეებშია შესაძლებელი.',
  'This week’s hours are already submitted. Tap “Make changes” first.': 'ამ კვირის საათები უკვე გაგზავნილია. ჯერ დააჭირე „შეცვლას“.',
  'This week’s expenses are already submitted. Tap “Make changes” first.': 'ამ კვირის ხარჯები უკვე გაგზავნილია. ჯერ დააჭირე „შეცვლას“.',
  'Hours for a day must be between 0 and 24.': 'დღის საათები უნდა იყოს 0-დან 24-მდე.',
};
const KA_P = [
  [/^(.+) added after last week was paid$/, '$1 დაემატა წინა კვირის გადახდის შემდეგ'],
  [/^(.+) carried over from last week$/, 'წინა კვირიდან გადმოსული: $1'], [/^(.+) last Friday 12 PM to Sunday$/, 'წინა პარასკევის 12 საათიდან კვირამდე: $1'], [/^(.+) Monday to Friday 12 PM$/, 'ორშაბათიდან პარასკევის 12 საათამდე: $1'],
  [/^(.+) from Friday 12 PM to Sunday$/, 'პარასკევის 12 საათიდან კვირამდე: $1'], [/^(.+) weekend expenses$/, 'შაბათ-კვირის ხარჯები: $1'],
  [/^Use (.+) hrs$/, 'ჩაწერე $1 სთ'],
  [/^Read by (.+)$/, 'წაიკითხა: $1'], [/^To (.+)$/, 'ვის: $1'],
  [/^(Good morning|Good afternoon|Good evening), (.+)\.$/, (m, g, n) => KA[g] + ', ' + n + '.'],
  [/^You’re working (.+)$/, 'დღეს მუშაობ $1'],
  [/^Logged (.+) today$/, 'დღეს ჩაწერილია $1'],
  [/^(.+) logged so far this week$/, 'ამ კვირაში ჩაწერილია $1'],
  [/^(.+) left you a note$/, '$1-მ შენიშვნა დაგიტოვა'],
  [/^(.+) is coming (.+)$/, '$1 მოდის $2'],
  [/^(\d+) new messages from (.+?)( to you)?$/, (m, c, n, y) => c + ' ახალი შეტყობინება: ' + n + (y ? ' (შენთვის)' : '')],
  [/^New message from (.+?)( to you)?$/, (m, n, y) => 'ახალი შეტყობინება: ' + n + (y ? ' (შენთვის)' : '')],
  [/^(.+) has$/, '$1-ს აქვს'],
  [/^Signed in as (.+)$/, 'შესული ხარ როგორც: $1'],
  [/^Note for (.+)$/, 'შენიშვნა: $1'],
  [/^(.+) is on next: (.+)$/, 'შემდეგი ცვლა: $1, $2'],
  [/^What should (.+) know\?$/, 'რა უნდა იცოდეს $1-მ?'],
  [/^Send to (.+)$/, 'გაუგზავნე: $1'],
  [/^Now text (.+)\.$/, 'ახლა SMS-ით მიწერე: $1.'],
  [/^Text (.+) the note$/, 'SMS-ის გაგზავნა: $1'],
  [/^The note is on (.+)’s app\. Tap below to text it too\. The message is already written\.$/, 'შენიშვნა უკვე $1-ის აპშია. დააჭირე ქვემოთ, რომ SMS-ითაც გაუგზავნო. ტექსტი უკვე დაწერილია.'],
  [/^Sent and texted to (.+)$/, 'გაიგზავნა, SMS მიუვიდა: $1'],
  [/^Sent\. (.+) will see it when they open the app\.$/, 'გაიგზავნა. $1 ნახავს, როცა აპს გახსნის.'],
  [/^Care for (.+)$/, '$1 — მოვლა'],
  [/^About (\$[\d.,]+) at (\$[\d.,]+)\/hr$/, 'დაახლოებით $1 ($2/სთ)'],
  [/^Paid (\$[\d.,]+)$/, 'გადახდილია $1'],
  [/^Read (\$[\d.,]+)\. Check it’s right before adding\.$/, 'წავიკითხე $1. დამატებამდე გადაამოწმე.'],
  [/^Step (\d+) of (\d+)$/, 'ნაბიჯი $1 / $2'],
  [/^Hi (.+), welcome to (.+)’s care app\.$/, 'გამარჯობა $1, მოგესალმებით $2-ს მოვლის აპში.'],
  [/^Welcome, (.+)\.$/, 'მოგესალმებით, $1.'],
  [/^Done by (.+)$/, 'შეასრულა: $1'],
  [/^A (\$[\d.,]+) gift was sent to you with Zelle\.$/, 'საჩუქრად $1 გამოგიგზავნეს Zelle-ით.'],
  [/^Sent with Zelle (.+)\.$/, 'გაიგზავნა Zelle-ით $1.'],
  [/^Sent (.+)\.$/, 'გაიგზავნა $1.'],
  [/^Week of (.+)$/, 'კვირა: $1'], [/^Pay period (.+)$/, 'ანაზღაურების პერიოდი: $1'],
  [/^to (.+)$/, '→ $1'],
  [/^Choose a username and password for the care log( for (.+))?\.$/, 'აირჩიე მომხმარებლის სახელი და პაროლი მოვლის ჟურნალისთვის.'],
  [/^Hours worked (.+)$/, 'ნამუშევარი საათები: $1'],
];
const KA_W = Object.entries({ ...KD, Today: 'დღეს', Tomorrow: 'ხვალ', Yesterday: 'გუშინ', today: 'დღეს', tomorrow: 'ხვალ', 'Not scheduled': 'არ არის დაგეგმილი', Scheduled: 'განრიგში:', 'next day': 'მეორე დღეს', scheduled: 'დაგეგმილი', hrs: 'სთ', 'No receipt': 'ქვითრის გარეშე', 'To buy': 'საყიდელი', 'Groceries': 'საკვები', 'Pharmacy': 'აფთიაქი', 'Transport': 'ტრანსპორტი', 'Household': 'საოჯახო ნივთები', 'Meals': 'კვება', 'Activities': 'აქტივობები', 'Other': 'სხვა', Doctor: 'ექიმი', Therapy: 'თერაპია', Outing: 'გასეირნება', Family: 'ოჯახი', Appointment: 'ვიზიტი' })
  .sort((a, b) => b[0].length - a[0].length).map(([k, v]) => [new RegExp('(^|[^A-Za-z])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z])', 'g'), v]);
function kaTok(t) {
  t = t.replace(/\b(\d{1,2})(?::(\d{2}))?\s?(AM|PM)\b/g, (m, h, mm, ap) => ((+h % 12) + (ap === 'PM' ? 12 : 0)) + ':' + (mm || '00'));
  t = t.replace(/\b(?:at|around) (\d{1,2}:\d{2})/g, '$1-ზე');
  t = t.replace(new RegExp('\\b(' + Object.keys(KM).join('|') + ') (\\d{1,2})\\b', 'g'), (m, mo, d) => d + ' ' + KM[mo]);
  t = t.replace(new RegExp('\\b(' + Object.keys(KMS).join('|') + ') (\\d{1,2})\\b', 'g'), (m, mo, d) => d + ' ' + KMS[mo]);
  t = t.replace(new RegExp('\\b(' + Object.keys(KDS).join('|') + ')\\b', 'g'), (m, d) => KDS[d]);
  for (const [re, v] of KA_W) t = t.replace(re, (m, pre) => pre + v);
  t = t.replace(/\bby (\d)/g, 'ვადა: $1');
  return t;
}
// start and end times, overlapping hours
Object.assign(KA, { 'Start': 'დაწყება', 'End': 'დასრულება', 'to': '–', 'Start time': 'დაწყების დრო', 'End time': 'დასრულების დრო', '(day before)': '(წინა დღე)', 'Worked': 'იმუშავე', 'overlap': 'გადაფარვა', 'End is before start': 'დასრულება დაწყებამდეა',
  'Pick the time you started and the time you left. Earlier or later than scheduled is fine.': 'აირჩიე, როდის დაიწყე და როდის წახვედი. დაგეგმილზე ადრე ან გვიან — არაუშავს.',
  'These hours overlap with someone else’s:': 'ეს საათები სხვის საათებს ემთხვევა:',
  'Change your times if they’re wrong. If you submit like this, Keighly will fix it.': 'თუ დრო არასწორია, შეცვალე. თუ ასე გაგზავნი, კეილი გაასწორებს.',
  'Some days have no hours yet': 'ზოგ დღეს საათები ჯერ არ არის',
  'Use your scheduled times for these days? If you worked different hours on one, go back and change it.': 'ამ დღეებისთვის დაგეგმილი დრო გამოვიყენოთ? თუ რომელიმე დღეს სხვა საათებში იმუშავე, დაბრუნდი და შეცვალე.',
  'Use scheduled times': 'დაგეგმილი დროის გამოყენება', 'Go back': 'უკან დაბრუნება',
  'Your hours overlap with someone else’s': 'შენი საათები სხვის საათებს ემთხვევა',
  'Only one person gets paid for the same time. Fix your times if they’re wrong. If you submit anyway, Keighly gets an alert and will fix it.': 'ერთსა და იმავე დროზე მხოლოდ ერთი ადამიანი იღებს ხელფასს. თუ დრო არასწორია, გაასწორე. თუ მაინც გაგზავნი, კეილი მიიღებს შეტყობინებას და გაასწორებს.',
  'For each day you worked, pick the time you started and the time you left. The hours add up next to them. Came early or stayed late? Pick the real times. It saves by itself.': 'ყოველ სამუშაო დღეს აირჩიე, როდის დაიწყე და როდის წახვედი. საათები გვერდით დაითვლება. ადრე მოხვედი ან გვიან დარჩი? აირჩიე ნამდვილი დრო. თავისით ინახება.',
  'Fix my hours': 'ჩემი საათების გასწორება', 'Note to Keighly (optional)': 'შენიშვნა კეილის (არასავალდებულო)', 'For example: Sofia came in late, so I stayed until 1:30.': 'მაგალითად: სოფია დააგვიანდა, ამიტომ 1:30-მდე დავრჩი.', 'Submit anyway': 'მაინც გაგზავნა' });
const HE = {
  'Send to': 'למי', 'Change who it’s to': 'שינוי נמענים',
  Copy: 'העתקה', Reply: 'תשובה', 'Delete this message?': 'למחוק את ההודעה?', 'It disappears for everyone. This can’t be undone.': 'היא תיעלם לכולם. אי אפשר לבטל.', 'Message deleted': 'ההודעה נמחקה', 'Replying to everyone': 'תשובה לכולם',
  When: 'מתי', Time: 'שעה', Where: 'איפה', Note: 'הערה', 'Added by': 'נוסף על ידי', 'All day': 'כל היום', 'Open in Maps': 'פתיחה במפות', Appointment: 'תור',
  Schedule: 'לוח זמנים', Receipts: 'קבלות', Chat: 'צ׳אט', Day: 'יום', Week: 'שבוע', Month: 'חודש', Today: 'היום', Tomorrow: 'מחר', Yesterday: 'אתמול',
  'This week': 'השבוע', 'Next week': 'השבוע הבא', 'Last week': 'השבוע שעבר', 'Tap a block to see it.': 'הקישי על משבצת כדי לראות פרטים.', 'Scroll for all 24 hours. Tap a block to see it.': 'גללי כדי לראות את כל 24 השעות. הקישי על משבצת לפרטים.',
  '● appointment or visitor. Tap a day to see it.': '● תור או ביקור. הקישי על יום כדי לראות.', 'Nobody scheduled and nothing on the calendar.': 'אין משמרות ואין אירועים ביום הזה.',
  'Receipts.': 'קבלות.', 'Bought something for Lisina? Add the receipt here and Josh pays you back.': 'קנית משהו לליסינה? הוסיפי כאן את הקבלה וג׳וש יחזיר לך את הכסף.',
  'Add a receipt': 'הוספת קבלה', 'Snap a photo and the amount fills in': 'צלמי את הקבלה והסכום יתמלא לבד', 'No receipt?': 'אין קבלה?', 'Type in what you paid': 'הקלידי כמה שילמת',
  'To be paid back': 'להחזר', 'Nothing added this week.': 'לא נוספו קבלות השבוע.', 'Send to Josh': 'שליחה לג׳וש', 'Sent to Josh': 'נשלח לג׳וש', 'Paid back': 'הוחזר',
  'Make changes': 'עריכה', 'Josh paid you back for this week.': 'ג׳וש החזיר לך את הכסף על השבוע הזה.', 'Send once you’ve added everything for the week.': 'שלחי אחרי שהוספת את כל הקבלות של השבוע.',
  'Log an expense': 'רישום הוצאה', 'No receipt? Type in what you paid and what it was for.': 'אין קבלה? הקלידי כמה שילמת ועל מה.', Amount: 'סכום',
  Save: 'שמירה', Cancel: 'ביטול', Close: 'סגירה', Delete: 'מחיקה', Done: 'סיום', Edit: 'עריכה', Edited: 'נערך', 'Edit message': 'עריכת הודעה', 'Message updated': 'ההודעה עודכנה',
  Everyone: 'כולם', Home: 'בית', 'Next 7 days': '7 הימים הבאים', 'The 7 days after': '7 הימים שאחר כך', 'Last 7 days': '7 הימים האחרונים', 'Tap View More, then “Add to Home Screen”': 'הקישי על „עוד” ואז על „הוספה למסך הבית”', 'View More is the round ⌄ button at the bottom right of the menu.': '„עוד” הוא הכפתור העגול ⌄ בפינה הימנית התחתונה של התפריט.', '3. Tap View More': '3. הקישי על „עוד”', '4. Tap “Add to Home Screen”': '4. הקישי על „הוספה למסך הבית”', '5. Tap Add': '5. הקישי על „הוספה”', '6. Done! Open Care Log': '6. מוכן! פתחי את Care Log', 'Example, just watch': 'דוגמה, רק לצפות', '1. Tap ☰': '1. הקישי על ☰', '2. Tap Share': '2. הקישי על „שיתוף”', '3. Tap “Add to Home Screen”': '3. הקישי על „הוספה למסך הבית”', '4. Tap Add': '4. הקישי על „הוספה”', '5. Done! Open Care Log': '5. מוכן! פתחי את Care Log', 'My web address is at the top': 'שורת הכתובת שלי למעלה', 'My web address is at the bottom': 'שורת הכתובת שלי למטה', 'At the top of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)': 'בראש המסך, בקצה השמאלי של שורת הכתובת. (בחלק מהאייפונים זה נראה כך: •••.)', 'Tap ☰ here': 'הקישי כאן על ☰', 'Open this page in Safari': 'פתחי את הדף בספארי', 'Copy link': 'העתקת קישור', 'Copied. Now open Safari and paste it.': 'הועתק. עכשיו פתחי את ספארי והדביקי.', 'Tap the ☰ button in the web address bar': 'הקישי על כפתור ☰ בשורת הכתובת', 'At the bottom of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)': 'בתחתית המסך, בקצה השמאלי של שורת הכתובת. (בחלק מהאייפונים זה נראה כך: •••.)', 'Tap Share': 'הקישי על „שיתוף”', 'It’s at the top of the menu that opens.': 'זה בראש התפריט שנפתח.', 'Leave “Open as Web App” on, then tap Add': 'השאירי את „פתיחה כאפליקציית רשת” מופעל והקישי על „הוספה”', 'Add is at the top right.': '„הוספה” נמצא למעלה מימין.', 'Scroll down the list. If it isn’t there, tap View More.': 'גללי למטה ברשימה. אם זה לא שם, הקישי על „עוד”.', 'Don’t see these buttons? This page may be open inside another app. Open it in Safari instead.': 'לא רואה את הכפתורים? ייתכן שהדף פתוח בתוך אפליקציה אחרת. פתחי אותו בספארי.', Open: 'פתיחה', 'Chat.': 'צ׳אט.', 'My schedule': 'הלוח שלי', To: 'אל', Send: 'שליחה', 'Sign out': 'יציאה', 'Pinch or double-tap to zoom': 'צביטה או הקשה כפולה להגדלה', 'Care Log was updated.': 'האפליקציה עודכנה.',
  'Turn on notifications': 'הפעלת התראות', 'Skip for now': 'דילוג בינתיים', 'So your phone buzzes for new messages and schedule changes.': 'כדי שהטלפון יצלצל כשיש הודעות חדשות או שינויים בלוח הזמנים.', 'So your phone buzzes for new messages and schedule changes.': 'כדי שהטלפון יודיע לך על הודעות חדשות ועל שינויים בלוח הזמנים.',
  'Turn on': 'הפעלה', 'Not now': 'לא עכשיו', 'Notifications are on.': 'ההתראות פועלות.',
  'First, put Care Log on your phone.': 'קודם כול, הוסיפי את Care Log לטלפון.', 'It takes a moment. After that it opens like any other app.': 'זה לוקח רגע. אחר כך היא נפתחת כמו כל אפליקציה.',
  'Tap the Share button': 'הקישי על כפתור השיתוף', 'At the bottom of the screen. If you don’t see it, tap ••• first.': 'בתחתית המסך. אם לא רואים אותו, הקישי קודם על •••.',
  'At the top right, next to the web address.': 'למעלה בצד ימין, ליד כתובת האתר.', 'Tap “Add to Home Screen”': 'הקישי על „הוספה למסך הבית”',
  'Scroll down the list. If it isn’t there, tap View More. Then tap Add.': 'גללי למטה ברשימה. אם זה לא שם, הקישי על „עוד”. אחר כך הקישי על „הוספה”.',
  'Open Care Log from your home screen': 'פתחי את Care Log ממסך הבית', 'Look for the blue heart. You can close this page.': 'חפשי את הלב הכחול. אפשר לסגור את הדף הזה.',
  'Now open Care Log from your home screen.': 'עכשיו פתחי את Care Log ממסך הבית.', 'Add to my phone': 'הוספה לטלפון', 'Tap the menu': 'הקישי על התפריט',
  'The three dots at the top right of the screen.': 'שלוש הנקודות למעלה בצד ימין של המסך.', 'Tap “Add to Home screen” or “Install app”': 'הקישי על „הוספה למסך הבית” או „התקנת האפליקציה”', 'Then tap Add or Install.': 'אחר כך הקישי על „הוספה” או „התקנה”.',
  'Here’s a quick walkthrough.': 'הנה סיור קצר.', Next: 'הבא', Back: 'הקודם', 'Skip the tour': 'דלגי על הסיור', 'Get started': 'בואי נתחיל', Example: 'דוגמה',
  'The schedule': 'לוח הזמנים', 'See who’s with Lisina and when. Switch between Day, Week and Month.': 'כאן רואים מי נמצא עם ליסינה ומתי. אפשר לעבור בין יום, שבוע וחודש.',
  'Bought something for Lisina? Tap here and take a photo of the receipt. The amount fills in for you.': 'קנית משהו לליסינה? הקישי כאן וצלמי את הקבלה. הסכום יתמלא לבד.',
  'Send them to Josh': 'שליחה לג׳וש', 'When you’ve added them, tap Send to Josh. He pays you back.': 'אחרי שהוספת אותן, הקישי על „שליחה לג׳וש”. הוא יחזיר לך את הכסף.',
  'Talk to the team': 'דברי עם הצוות', 'Write to the family and Keighly here. Then tap Send.': 'כאן כותבים למשפחה ולקיילי. אחר כך הקישי על „שליחה”.',
  Password: 'סיסמה', 'Sign in': 'כניסה', 'First and last name': 'שם פרטי ומשפחה', 'Your username is your name. Just choose a password.': 'שם המשתמש שלך הוא השם שלך. רק בחרי סיסמה.',
};
const HE_P = [
  [/^Care for (.+)$/, 'הטיפול ב$1'], [/^Step (\d+) of (\d+)$/, 'שלב $1 מתוך $2'], [/^Hi (.+), welcome to (.+)’s care app\.$/, 'היי $1, ברוכה הבאה לאפליקציית הטיפול של $2.'],
  [/^Week of (.+)$/, 'שבוע $1'], [/^To everyone$/, 'לכולם'], [/^Read by everyone$/, 'כולם קראו'], [/^Not read yet$/, 'עוד לא נקרא'], [/^Read$/, 'נקרא'], [/^Read by (.+)$/, 'נקרא על ידי $1'], [/^To (.+)$/, 'אל $1'], [/^Hi (.+)\.$/, 'היי $1.'], [/^New message from (.+)$/, 'הודעה חדשה מ$1'], [/^(\d+) new messages from (.+)$/, '$1 הודעות חדשות מ$2'], [/^Welcome, (.+)\.$/, 'ברוכה הבאה, $1.'], [/^to (.+)$/, 'אל $1'],
];
const HE_D = { Sunday: 'ראשון', Monday: 'שני', Tuesday: 'שלישי', Wednesday: 'רביעי', Thursday: 'חמישי', Friday: 'שישי', Saturday: 'שבת', Sun: 'א׳', Mon: 'ב׳', Tue: 'ג׳', Wed: 'ד׳', Thu: 'ה׳', Fri: 'ו׳', Sat: 'ש׳' };
const HE_M = { January: 'ינואר', February: 'פברואר', March: 'מרץ', April: 'אפריל', May: 'מאי', June: 'יוני', July: 'יולי', August: 'אוגוסט', September: 'ספטמבר', October: 'אוקטובר', November: 'נובמבר', December: 'דצמבר',
  Jan: 'ינו׳', Feb: 'פבר׳', Mar: 'מרץ', Apr: 'אפר׳', Jun: 'יוני', Jul: 'יולי', Aug: 'אוג׳', Sep: 'ספט׳', Oct: 'אוק׳', Nov: 'נוב׳', Dec: 'דצמ׳' };
let HE_AI = {}; try { HE_AI = JSON.parse(lsGet('cl_heui') || '{}'); } catch (e) { /* fresh */ }
const heQueue = new Set(); let heT = 0;
function heTr(str) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str), core = m[2];
  if (!/[A-Za-z]/.test(core)) return str;
  let t = HE[core] ?? HE_AI[core];
  if (t === undefined) for (const [re, r] of HE_P) if (re.test(core)) { t = core.replace(re, r); break; }
  if (t === undefined) {
    const tok = core.replace(new RegExp('\\b(' + Object.keys(HE_D).join('|') + ')\\b', 'g'), (x) => HE_D[x]).replace(new RegExp('\\b(' + Object.keys(HE_M).join('|') + ')\\b', 'g'), (x) => HE_M[x]);
    if (!/[A-Za-z]{2}/.test(tok.replace(/\b(AM|PM|am|pm|hrs?|Zelle|Care Log|Josh|Keighly|Casey|Lisina|Ken|Eva)\b/g, ''))) t = tok;
    else { heQueue.add(core); clearTimeout(heT); heT = setTimeout(heFetch, 300); return str; }
  }
  return m[1] + t + m[3];
}
async function heFetch() { // anything without a hand-written Hebrew version: translated once by the server, then kept on this phone
  const todo = [...heQueue].filter((x) => HE_AI[x] === undefined).slice(0, 40); heQueue.clear();
  if (!todo.length || !S.me) return;
  try { const r = await api('translate', 'POST', { to: 'he', texts: todo }); todo.forEach((x, i) => { if (r.texts[i] && r.texts[i] !== x) HE_AI[x] = r.texts[i]; }); lsSet('cl_heui', JSON.stringify(HE_AI)); }
  catch (e) { return; }
  if (curLang() !== 'he') return;
  document.querySelectorAll('*').forEach((el) => { for (const n of el.childNodes) if (n.nodeType === 3) n.__k = null; }); trTree(document.body);
}
const uiTr = (str) => { const l = curLang(); return l === 'he' ? heTr(str) : l === 'ka' ? kaTr(str) : str; };
function kaTr(str) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str), core = m[2];
  if (!/[A-Za-z]/.test(core)) return str;
  const one = (c) => { if (KA[c] !== undefined) return KA[c]; let t = c; for (const [re, r] of KA_P) if (re.test(t)) { t = t.replace(re, r); break; } return kaTok(t); };
  let t = KA[core];
  if (t === undefined) t = core.includes(' · ') ? core.split(' · ').map((x) => (x ? one(x) : x)).join(' · ') : core.endsWith(' ·') ? one(core.slice(0, -2)) + ' ·' : one(core);
  return m[1] + t + m[3];
}
const skipTr = (el) => el && el.closest && el.closest('.ux, script, style, textarea, .notr');
function trText(n) {
  if (n.__k === n.data || skipTr(n.parentElement)) return;
  const v = uiTr(n.data); n.__k = v; if (v !== n.data) n.data = v;
}
function trEl(el) {
  if (skipTr(el)) return;
  for (const a of ['placeholder', 'aria-label']) { const v = el.getAttribute && el.getAttribute(a); if (v && /[A-Za-z]/.test(v)) { const t = uiTr(v); if (t !== v) el.setAttribute(a, t); } }
}
function trTree(root) {
  if (root.nodeType === 3) return trText(root);
  if (root.nodeType !== 1 || skipTr(root)) return;
  trEl(root); root.querySelectorAll('[placeholder], [aria-label]').forEach(trEl);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; const list = [];
  while ((n = w.nextNode())) list.push(n);
  list.forEach(trText);
}
/* what people typed: ask the server to translate it into the reader's language */
const txCache = new Map(); let txBusy = false, txT = 0;
const HE_RE = /[\u0590-\u05FF]/;
const needsTx = (t, to) => (to === 'en' ? KA_RE.test(t) || HE_RE.test(t) : to === 'he' ? (/[A-Za-z]{2}/.test(t) || KA_RE.test(t)) && !HE_RE.test(t) : (/[A-Za-z]{2}/.test(t) || HE_RE.test(t)) && !KA_RE.test(t));
const schedTx = () => { clearTimeout(txT); txT = setTimeout(txPass, 60); };
async function txPass() {
  if (!S.me || txBusy) return;
  const to = curLang(), els = [...document.querySelectorAll('.ux:not([data-txd])')].filter((e) => needsTx(e.textContent, to));
  if (!els.length) return;
  const todo = [...new Set(els.map((e) => e.textContent))].filter((t) => !txCache.has(to + '|' + t)).slice(0, 40);
  if (todo.length) {
    txBusy = true;
    try { const r = await api('translate', 'POST', { to, texts: todo }); todo.forEach((t, i) => txCache.set(to + '|' + t, r.texts[i] || t)); }
    catch (e) { todo.forEach((t) => txCache.set(to + '|' + t, t)); }
    finally { txBusy = false; }
  }
  for (const e of document.querySelectorAll('.ux:not([data-txd])')) {
    const t = e.textContent, o = txCache.get(to + '|' + t); if (o === undefined) continue;
    e.dataset.txd = '1';
    if (o !== t) { e.dataset.orig = t; e.textContent = o; e.classList.add('txd'); e.dataset.tl = to === 'ka' ? 'ნათარგმნია · ორიგინალი' : to === 'he' ? 'תורגם · להצגת המקור' : 'Translated · see original'; }
  }
  if (document.querySelector('.ux:not([data-txd])') && [...document.querySelectorAll('.ux:not([data-txd])')].some((e) => needsTx(e.textContent, to) && !txCache.has(to + '|' + e.textContent))) schedTx();
}
new MutationObserver((ms) => {
  if (curLang() !== 'en') for (const m of ms) { if (m.type === 'characterData') trText(m.target); else m.addedNodes.forEach(trTree); }
  schedTx();
}).observe(document.body, { subtree: true, childList: true, characterData: true });
const langPills = (cur, act) => `<div class="seg2 langseg notr" role="group" aria-label="Language"><button type="button" data-act="${act}" data-v="en" aria-pressed="${cur !== 'ka'}">English</button><button type="button" data-act="${act}" data-v="ka" aria-pressed="${cur === 'ka'}">ქართული</button></div>`;


async function api(path, method = 'GET', body) {
  const o = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(body || {}); }
  if (S.viewAs) o.headers['x-view-as'] = S.viewAs;
  let r;
  try { r = await fetch('/api/' + path, o); } catch (e) { throw new Error('Can’t reach the site right now. Check your connection.'); }
  let d = {}; try { d = await r.json(); } catch (e) { /* empty */ }
  if (r.status === 401 && S.me && !path.startsWith('password')) { S.me = null; closeSheet(); showLogin('You’ve been signed out. Please sign in again.'); throw new Error(''); }
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
}
let toastT;
function toast(m) { if (!m) return; const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200); }

/* ---------- sheet ---------- */
let onSheetClose = null;
function sheet(html, { wide = false, onClose } = {}) {
  const w = $('#sheet'), s = $('.sheet', w);
  s.className = 'sheet' + (wide ? ' wide' : '');
  s.innerHTML = `<button class="close" data-act="close" aria-label="Close">${I.x}</button>` + html;
  w.hidden = false; document.body.classList.add('lock'); onSheetClose = onClose || null;
  const f = s.querySelector('[autofocus]') || s.querySelector('input:not([type=hidden]):not([type=radio]),select,textarea');
  if (f && matchMedia('(min-width: 761px)').matches) f.focus(); else s.querySelector('.close').focus({ preventScroll: true });
}
function closeSheet() { const w = $('#sheet'); if (w.hidden) return; w.hidden = true; document.body.classList.remove('lock'); const f = onSheetClose; onSheetClose = null; f && f(); }
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

/* ---------- auth screens ---------- */
function authShell(inner) { $('#app').innerHTML = `<div class="auth"><div class="auth-box"><div class="logo">${I.heart}</div>${inner}</div></div>`; }
function showLogin(msg = '') {
  document.title = 'Sign in · Care Log';
  authShell(`<h1>Sign in.</h1><p class="lede">${S.title ? 'Care for ' + esc(S.title) + '.' : 'Welcome to the care log.'}</p>
  <form data-form="login" autocomplete="on"><div class="group">
    <input name="username" placeholder="First and last name" autocomplete="username" autocapitalize="words" spellcheck="false" required aria-label="First and last name">
    <input name="password" type="password" placeholder="Password" autocomplete="current-password" required aria-label="Password">
  </div><p class="err" id="err">${esc(msg)}</p><button class="btn big wide">Sign in</button></form>
  <p class="fine">Forgot your password? Ask the family to reset it for you.</p>`);
}
function showSetup() {
  document.title = 'Set up · Care Log';
  authShell(`<h1>Set up your care log.</h1><p class="lede">Create the family account first. You’ll add each aide after this.</p>
  <form data-form="setup"><div class="group">
    <input name="name" placeholder="Your name" autocomplete="name" required aria-label="Your name">
    <input name="username" placeholder="Username" autocomplete="username" autocapitalize="none" spellcheck="false" required aria-label="Username">
    <input name="password" type="password" placeholder="Password (8+ characters)" autocomplete="new-password" minlength="8" required aria-label="Password">
  </div><p class="err" id="err"></p><button class="btn big wide">Create account</button></form>`);
}

/* ---------- app shell ---------- */
const TABS = {
  aide: [['shifts', 'Home', I.today], ['hours', 'Hours & Expenses', I.clock], ['schedule', 'Schedule', I.week], ['chat', 'Chat', I.chat]],
  helper: [['home', 'Home', I.today], ['chat', 'Chat', I.chat]],
  owner: [['week', 'This Week', I.week], ['schedule', 'Schedule', I.today], ['todos', 'To-dos', I.check], ['chat', 'Chat', I.chat], ['team', 'Team', I.team]],
  admin: [['shifts', 'Home', I.today], ['schedule', 'Make schedule', I.notes], ['calendar', 'View schedule', I.week], ['chat', 'Chat', I.chat]],
  payer: [['week', 'Overview', I.week], ['schedule', 'Schedule', I.today], ['chat', 'Chat', I.chat], ['team', 'Team', I.team]],
};
function tabsFor() {
  let t = (TABS[S.me.role] || TABS.aide).slice();
  if (S.me.role !== 'aide' && S.me.works) { const at = t.findIndex((x) => x[0] === 'chat'); t.splice(at, 0, ['hours', 'My Hours & Expenses', I.clock]); }
  return t;
}
const isWorker = (u) => u.role === 'aide' || u.works;
function shell() {
  const tabs = tabsFor();
  $('#app').innerHTML = (S.owner ? `<div class="pvbar notr"><span>See as</span>${[{ id: '', name: 'Me' }].concat(S.pv || []).map((u) => `<button type="button" data-act="pview" data-id="${esc(u.id)}" aria-pressed="${(S.viewAs || '') === u.id}"${u.app ? ' class="hasapp" title="Has the app"' : ''}>${esc(u.name.split(' ')[0])}</button>`).join('')}</div>` : '') + `<header class="bar"><div class="bar-in"><div class="brand">${I.heart}<span id="brand"></span></div>
    <nav class="tabs" aria-label="Sections">${tabs.map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join('')}</nav>
    ${langTog()}<button class="me" data-act="account" aria-label="Account" style="background:${colorOf(S.me.id)}">${esc(initials(S.me.name))}</button></div></header>
    <main id="view"></main>
    <nav class="tabbar" aria-label="Sections">${tabs.map(([k, l, ic]) => `<button data-tab="${k}">${ic}<span>${l}</span></button>`).join('')}</nav>`;
  setBrand();
}
function setBrand() { const t = S.title ? 'Care for ' + S.title : 'Care Log'; const b = $('#brand'); if (b) b.textContent = t; document.title = t; }
let navTok = 0;
async function go(tab, keepScroll) {
  const tabs = tabsFor();
  if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
  if (S.tab !== tab) { keepScroll = false; S.chatToManual = false; if (['schedule', 'calendar', 'home'].includes(tab)) { S.schedMode = ''; S.gridD = today(); S.gridW = weekStart(); } } // the schedule always opens on this week, Week view
  S.tab = tab;
  checkSoon();
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  const v = $('#view'), tok = ++navTok, y = scrollY;
  if (!keepScroll) v.innerHTML = '<div class="loading"></div>';
  try {
    const home = tab === 'shifts', quiet = (tab === 'schedule' && S.me.canSchedule) || tab === 'chat' || tab === 'hours';
    const [html, vb, cb, olc] = await Promise.all([VIEWS[tab](), S.me.works && !home && !quiet ? visitBanner().catch(() => '') : '', tab === 'chat' || home || quiet ? (home || quiet ? updateBadge().then(() => '') : '') : chatBanner().catch(() => ''), S.me.role === 'admin' && home ? overlapCard().catch(() => '') : '']);
    if (tok !== navTok) return;
    v.innerHTML = installBar() + pushBar() + payNote(tab) + ((cb || '') + vb ? `<div class="card list ubar">${(cb || '') + vb}</div>` : '') + (olc || '') + html;
    fitOneLine();
    if (tab === 'chat') chatToBottom(); else if (keepScroll) scrollTo(0, y); else scrollTo(0, 0);
  } catch (e) { if (tok === navTok && e.message) v.innerHTML = `<div class="empty"><b>Couldn’t load this page.</b>${esc(e.message)}</div>`; }
}
const refresh = () => go(S.tab, true);
/* ---------- put the app on the phone's home screen ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (S.gate) renderGate(); else if (S.me && !$('.installbar')) refresh(); });
window.addEventListener('appinstalled', () => { installEvt = null; if (S.gate) renderGate(true); else if (S.me) refresh(); });
if ('serviceWorker' in navigator && !window.__rcpt) navigator.serviceWorker.register('/sw.js').catch(() => {});
const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isPhone = () => isIOS() || /Android/.test(navigator.userAgent);
/* ---------- notifications ---------- */
const canPush = () => !window.__rcpt && !S.viewAs && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushBar = () => (!canPush() || Notification.permission !== 'default' || Date.now() - (+lsGet('cl_nopush') || 0) < 3 * 864e5) ? ''
  : `<div class="card pushbar"><div class="main"><b>Turn on notifications</b><span>So your phone buzzes for new messages and schedule changes.</span></div><div class="actions"><button class="btn" data-act="pushon">Turn on</button><button class="link" data-act="pushlater">Not now</button></div></div>`;
const u8 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function pushSubscribe() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8((await api('pushkey')).key) });
  await api('pushsub', 'POST', sub.toJSON());
}
async function pushOn(inTour) {
  let perm = 'denied';
  try { perm = await Notification.requestPermission(); } catch (e) { /* older phones */ }
  if (!S.viewAs) api('seen', 'POST', { notif: perm }).catch(() => {});
  if (perm !== 'granted') { toast('Notifications are off. You can turn them on later in your phone’s Settings.'); if (!inTour) refresh(); return; }
  try { await pushSubscribe(); await api('pushtest', 'POST'); toast('Notifications are on.'); } catch (e) { toast('Couldn’t turn on notifications. Try again in a moment.'); }
  if (!inTour) refresh();
}
// keep this phone's notification address current (it can change)
const pushSync = () => { if (canPush() && Notification.permission === 'granted') pushSubscribe().catch(() => {}); };
// aides (and Keighly) get a reminder every time they open the app while notifications are off; they close it with the X
const BELL = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
let nagAt = 0, hidAt = 0;
function pushNag() {
  if (!S.me || S.viewAs || !['aide', 'admin'].includes(S.me.role) || !S.me.guided || !isApp() || !canPush() || document.hidden) return;
  const p = Notification.permission;
  if (p === 'granted' || !$('#sheet').hidden || $('#nagbar') || Date.now() - nagAt < 6e4) return;
  nagAt = Date.now();
  const d = document.createElement('div'); d.id = 'nagbar'; d.setAttribute('role', 'status');
  d.innerHTML = `<span class="nb-ic">${BELL}</span><div class="nb-t"><b>Your notifications are off</b>${p === 'default'
    ? '<button class="link" data-act="nagon">Turn them on</button>'
    : `<small>${isIOS() ? 'Settings → Notifications → Care Log' : 'Hold the app icon → App info → Notifications'}</small>`}</div><button class="nb-x" data-act="nagx" aria-label="Close">${I.x}</button>`;
  document.body.appendChild(d); requestAnimationFrame(() => d.classList.add('in'));
}
const nagClose = () => { const d = $('#nagbar'); if (d) { d.classList.remove('in'); setTimeout(() => d.remove(), 250); } };
// opening the app from the home screen after a while counts as opening it again
document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt = Date.now(); else if (hidAt && Date.now() - hidAt > 5 * 6e4) { hidAt = 0; setTimeout(pushNag, 600); } });
const installBar = () => (window.__rcpt || isApp() || !(installEvt || isPhone()) || Date.now() - (+lsGet('cl_noinstall') || 0) < 7 * 864e5) ? ''
  : `<div class="installbar"><div class="ib-ic">${I.heart}</div><div class="ib-t"><b>Put Care Log on your phone</b><small>Then it opens like an app</small></div><button class="btn" data-act="install">Add</button><button class="ib-x" data-act="noinstall" aria-label="Not now">${I.x}</button></div>`;
const SHARE = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#0071e3" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
async function install() {
  if (installEvt) { const e = installEvt; installEvt = null; e.prompt(); try { await e.userChoice; } catch (x) { /* closed */ } refresh(); return; }
  if (isIOS()) return sheet(`<h3>Put Care Log on your phone</h3><p class="lede">Two taps. After that it opens like any other app.</p>
    <ol class="isteps"><li><span class="ibig">${SHARE}</span><div><b>Tap the Share button</b><small>The square with the arrow, at the bottom of the screen (top right in Chrome).</small></div></li>
    <li><span class="ibig">${PLUS}</span><div><b>Tap “Add to Home Screen”</b><small>Scroll down the list if you don’t see it, then tap Add.</small></div></li></ol>
    <div class="iarrow" aria-hidden="true">↓</div>`);
  sheet(`<h3>Put Care Log on your phone</h3><p class="lede">Two taps. After that it opens like any other app.</p>
    <ol class="isteps"><li><span class="ibig">⋮</span><div><b>Tap the menu</b><small>The three dots at the top right of the screen.</small></div></li>
    <li><span class="ibig">${PLUS}</span><div><b>Tap “Add to Home screen” or “Install app”</b><small>Then tap Add or Install.</small></div></li></ol>`);
}
/* Everyone but Casey has to put the app on their phone before using it there. The page
   address and the app's start address carry a one-time key, so the home screen app opens signed in. */
const SHEETPIC = (() => {
  // two simplified share menus (no real contacts or apps): 1) tap View More  2) tap Add to Home Screen
  const ring = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="#ff3b30" stroke-width="3.5"/>`;
  const head = '<rect x="12" y="12" width="30" height="30" rx="8" fill="#fff"/><rect x="19" y="19" width="16" height="16" rx="3" fill="#0071e3"/><text x="50" y="25" font-size="10" font-weight="700" fill="#fff">Care Log</text><rect x="50" y="31" width="70" height="6" rx="3" fill="#6e6e73"/>';
  const circBtn = (cx, cy, label, icon) => `<circle cx="${cx}" cy="${cy}" r="14" fill="#48484a"/>${icon}<text x="${cx}" y="${cy + 25}" text-anchor="middle" font-size="7" fill="#e5e5ea">${label}</text>`;
  const chev = (cx, cy, up) => `<path d="M${cx - 6} ${cy + (up ? 3 : -3)}l6 ${up ? -6 : 6} 6 ${up ? 6 : -6}" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  const glyph = (cx, cy) => `<rect x="${cx - 4}" y="${cy - 5}" width="8" height="10" rx="1.5" stroke="#fff" stroke-width="1.4" fill="none"/>`;
  const p1 = `<g><rect width="150" height="232" rx="18" fill="#2c2c2e"/>${head}
    ${[0, 1, 2, 3].map((i) => `<circle cx="${28 + i * 32}" cy="70" r="12" fill="#636366"/><rect x="${18 + i * 32}" y="87" width="20" height="4" rx="2" fill="#636366"/>`).join('')}
    ${[0, 1, 2, 3].map((i) => `<rect x="${16 + i * 32}" y="104" width="24" height="24" rx="6" fill="#48484a"/><rect x="${18 + i * 32}" y="133" width="20" height="4" rx="2" fill="#636366"/>`).join('')}
    ${circBtn(28, 170, 'Copy', glyph(28, 170))}${circBtn(60, 170, 'Bookmark', glyph(60, 170))}${circBtn(92, 170, 'Reading', glyph(92, 170))}${circBtn(124, 170, 'View More', chev(124, 170))}
    ${ring(104, 150, 40, 56, 12)}</g>`;
  const item = (y, t, hi) => `<text x="22" y="${y}" font-size="9" fill="#fff"${hi ? ' font-weight="700"' : ''}>${t}</text>${hi ? '' : `<rect x="22" y="${y + 7}" width="112" height="0.8" fill="#636366"/>`}`;
  const p2 = `<g transform="translate(180,0)"><rect width="150" height="232" rx="18" fill="#2c2c2e"/>${head}
    ${circBtn(28, 62, 'Copy', glyph(28, 62))}${circBtn(60, 62, 'Bookmark', glyph(60, 62))}${circBtn(92, 62, 'Reading', glyph(92, 62))}${circBtn(124, 62, 'View Less', chev(124, 62, 1))}
    <rect x="10" y="100" width="130" height="120" rx="12" fill="#3a3a3c"/>
    ${item(118, 'Add Bookmark to…')}${item(140, 'Add to Favorites')}${item(162, 'Add to Quick Note')}${item(184, 'Find on Page')}${item(206, '⊞  Add to Home Screen', 1)}
    ${ring(14, 192, 122, 22, 8)}</g>`;
  return `<svg class="sheetpic" viewBox="0 0 330 252" role="img" aria-label="The share menu: tap View More, then Add to Home Screen">${p1}
    <path d="M156 116h14m-5-5 5 5-5 5" stroke="#86868b" stroke-width="2" fill="none" stroke-linecap="round"/>${p2}
    <text x="75" y="248" text-anchor="middle" font-size="10" fill="#86868b">1. Tap View More</text><text x="255" y="248" text-anchor="middle" font-size="10" fill="#86868b">2. Tap Add to Home Screen</text></svg>`;
})();
const mustInstall = () => !window.__rcpt && S.me.role !== 'owner' && isPhone() && !isApp();
async function showGate() {
  S.gate = true; document.title = 'Care Log';
  try {
    const { k } = await api('carry', 'POST');
    history.replaceState(null, '', '/?k=' + k);
    const l = document.querySelector('link[rel=manifest]'); if (l) l.href = '/api/manifest?k=' + k;
  } catch (e) { /* they can still sign in again inside the app */ }
  renderGate();
}
function renderGate(done) {
  const open = [I.heart, 'Open Care Log from your home screen', 'Look for the blue heart. You can close this page.'];
  const ua = navigator.userAgent, chromeIOS = /CriOS|FxiOS|EdgiOS/.test(ua), sv = +((ua.match(/Version\/(\d+)/) || [])[1] || 0);
  // opened inside Gmail, WhatsApp, Instagram etc.: there is no Add to Home Screen there, so send them to Safari first
  const inApp = isIOS() && (!/Safari\//.test(ua) || /FBAN|FBAV|Instagram|GSA\/|Line\//.test(ua));
  // the address bar can be at the bottom (newer default) or the top (Settings > Safari): when the page reaches under the
  // status bar, Safari's bar is at the bottom; when it doesn't, the bar is on top
  const topBar = S.barTop === true; // starts at the bottom (newer iPhones); a button below flips it if their bar is on top
  const DOTS = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#0071e3" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h12M4 17h8"/></svg>', TOG = '<span class="itog"><i></i></span>';
  const steps = !isIOS() ? null : inApp ? [[I.heart, 'Open this page in Safari', 'Tap “Copy link” below, open the Safari app, paste it into the address bar and go. Then follow the steps there.']]
    : chromeIOS ? [[SHARE, 'Tap the Share button', 'At the top right, next to the web address.'], [PLUS, 'Tap “Add to Home Screen”', 'Scroll down the list. If it isn’t there, tap View More. Then tap Add.', SHEETPIC], open]
    : sv >= 26 ? [[DOTS, 'Tap the ☰ button in the web address bar', topBar ? 'At the top of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)' : 'At the bottom of the screen, at the left end of the bar with the web address. (On some iPhones it looks like •••.)'], [SHARE, 'Tap Share', 'It’s at the top of the menu that opens.'], [PLUS, 'Tap View More, then “Add to Home Screen”', 'View More is the round ⌄ button at the bottom right of the menu.', SHEETPIC], [TOG, 'Leave “Open as Web App” on, then tap Add', 'Add is at the top right.'], open]
    : [[SHARE, 'Tap the Share button', 'At the bottom of the screen (the square with the arrow). If you don’t see it, tap ••• first.'], [PLUS, 'Tap “Add to Home Screen”', 'Scroll down the list. If it isn’t there, tap View More. Then tap Add.', SHEETPIC], open];
  const isteps = isIOS() ? steps : installEvt ? null : [['⋮', 'Tap the menu', 'The three dots at the top right of the screen.'], [PLUS, 'Tap “Add to Home screen” or “Install app”', 'Then tap Add or Install.'], open];
  // newer Safari: a bouncing arrow pointing at the ☰ button at the left of the address bar
  const svgDown = '<svg viewBox="0 0 40 52" width="40" height="52"><path d="M20 2v40M6 30l14 16 14-16" fill="none" stroke="#ff3b30" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const arrow = !done && isIOS() && !inApp && !chromeIOS && sv >= 26 ? `<div class="garrow${topBar ? ' top' : ''}" aria-hidden="true">${topBar ? svgDown + '<span>Tap ☰ here</span>' : '<span>Tap ☰ here</span>' + svgDown}</div>` : '';
  setTimeout(runDemo, 0);
  $('#app').innerHTML = arrow + `<div class="auth gate">${langTog() ? `<div class="gatelang">${langTog()}</div>` : ''}<div class="auth-box"><div class="logo">${I.heart}</div>
    <h1>${done ? 'Now open Care Log from your home screen.' : 'First, put Care Log on your phone.'}</h1>
    <p class="lede">${done ? 'Look for the blue heart. You can close this page.' : 'It takes a moment. After that it opens like any other app.'}</p>${arrow ? installDemo(topBar) : ''}${arrow ? `<div class="actions gbar"><button type="button" class="btn gray wide" data-act="gatebar">${topBar ? 'My web address is at the bottom' : 'My web address is at the top'}</button></div>` : ''}
    ${done ? '' : isteps ? `<ol class="isteps">${isteps.map(([ic, b, sm, pic]) => `<li><span class="ibig">${ic}</span><div><b>${b}</b><small>${sm}</small></div></li>${pic ? `<li class="picrow">${pic}</li>` : ''}`).join('')}</ol>${isIOS() && inApp ? '<div class="actions"><button class="btn big wide" data-act="gatecopy">Copy link</button></div>' : isIOS() ? '<p class="hint gatehelp">Don’t see these buttons? This page may be open inside another app. Open it in Safari instead.</p>' : ''}`
      : '<div class="actions"><button class="btn big wide" data-act="gateadd">Add to my phone</button></div>'}</div></div>`;
}
// a short looping demo of the Safari steps: a pretend phone with a finger tapping each button in order
const DEMO_STEPS = ['1. Tap ☰', '2. Tap Share', '3. Tap View More', '4. Tap “Add to Home Screen”', '5. Tap Add', '6. Done! Open Care Log'];
function installDemo(top) {
  const heart = '<svg viewBox="0 0 24 24" width="14" height="14" fill="#fff"><path d="M12 21s-7.5-4.6-9.3-9.2C1.4 8.4 3.6 5 7 5c2 0 3.3 1.1 5 3 1.7-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8C19.5 16.4 12 21 12 21z"/></svg>';
  const bar = `<div class="db-bar${top ? ' top' : ''}"><span class="db-back">‹</span><span class="db-addr"><b class="db-ham">☰</b>care-log…<i>↻</i></span><span class="db-tabs">⧉</span></div>`;
  const row = (t, hi) => `<div class="db-row${hi ? ' hi' : ''}">${t}</div>`;
  const scenes = [
    `<div class="db-page"><div class="db-h">First, put Care Log on your phone.</div><div class="db-l"></div><div class="db-l s"></div></div>${bar}<span class="db-finger f0${top ? ' top' : ''}"></span>`,
    `<div class="db-page dim"></div>${bar}<div class="db-menu${top ? ' top' : ''}">${row('↑ Share', 1)}${row('Add Bookmark')}${row('Find on Page')}</div><span class="db-finger f1${top ? ' top' : ''}"></span>`,
    `<div class="db-page dim"></div><div class="db-sheet dark"><div class="db-grey">${'<i></i>'.repeat(8)}</div><div class="db-acts"><span>⧉<small>Copy</small></span><span>▢<small>Bookmarks</small></span><span>◎<small>Reading</small></span><span class="hi">⌄<small>View More</small></span></div></div><span class="db-finger f2v"></span>`,
    `<div class="db-page dim"></div><div class="db-sheet dark tall"><div class="db-list">${['Add Bookmark to…', 'Add to Favorites', 'Find on Page'].map((t) => `<div>${t}</div>`).join('')}<div class="hi">⊞ Add to Home Screen</div></div></div><span class="db-finger f2"></span>`,
    `<div class="db-page dim"></div><div class="db-add"><div class="db-addtop"><span>Cancel</span><b>Add to Home Screen</b><em>Add</em></div><div class="db-app"><span class="db-icon">${heart}</span>Care Log</div><div class="db-tog">Open as Web App <i></i></div></div><span class="db-finger f3"></span>`,
    `<div class="db-home">${'<span class="db-ic"></span>'.repeat(7)}<span class="db-ic care">${heart}</span><span class="db-cap">Care Log</span></div><span class="db-finger f4"></span>`,
  ];
  return `<div class="demo" aria-hidden="true"><div class="demo-tag">Example, just watch</div><div class="demo-phone">${scenes.map((x, i) => `<div class="db-scene" data-i="${i}">${x}</div>`).join('')}</div><div class="demo-cap"></div></div>`;
}
let demoT = 0;
function runDemo() {
  clearInterval(demoT); let i = 0;
  const show = () => { const d = document.querySelector('.demo'); if (!d) { clearInterval(demoT); return; } d.querySelectorAll('.db-scene').forEach((x) => x.classList.toggle('on', +x.dataset.i === i)); const c = d.querySelector('.demo-cap'); c.textContent = DEMO_STEPS[i]; trTree(c); i = (i + 1) % DEMO_STEPS.length; };
  show(); demoT = setInterval(show, 2600);
}
async function gateAdd() {
  const e = installEvt; if (!e) return renderGate(); installEvt = null;
  e.prompt(); let ok = false; try { ok = (await e.userChoice).outcome === 'accepted'; } catch (x) { /* closed */ }
  renderGate(ok);
}
/* After an update, phones that kept the app open in the background reload into the new version
   the next time it comes to the front (unless they're in the middle of typing something). */
const BUILD = (document.querySelector('script[src*="app.js"]')?.src.match(/[?&]v=(\w+)/) || [])[1] || '';
let updChecking = false;
async function checkUpdate() {
  if (document.hidden || !BUILD || updChecking) return;
  updChecking = true;
  try {
    const v = (await (await fetch('/version.txt', { cache: 'no-store' })).text()).trim();
    if (!v || v === BUILD) return;
    // never pull the page out from under someone typing, in a form, or in the walkthrough
    const typing = [...document.querySelectorAll('textarea, input[type=text], input:not([type])')].some((e) => e.value && e.offsetParent);
    if (typing || $('#sheet:not([hidden])') || $('#tour') || document.activeElement?.matches?.('input, textarea, select')) return;
    try { sessionStorage.setItem('cl_updated', '1'); } catch (e) { /* private mode */ }
    location.reload();
  } catch (e) { /* offline: try again later */ } finally { updChecking = false; }
}
// checked often: when the app comes to the front (iPhones don't always say so, hence focus/pageshow too),
// on every tab change, and every 30 seconds; if someone is mid-message it waits and tries again
var updLast = 0;
function checkSoon() { if (Date.now() - updLast > 10000) { updLast = Date.now(); checkUpdate(); } }
document.addEventListener('visibilitychange', checkSoon);
addEventListener('focus', checkSoon); addEventListener('pageshow', checkSoon);
document.addEventListener('focusout', () => setTimeout(checkSoon, 400));
setInterval(checkUpdate, 30000);
try { if (sessionStorage.getItem('cl_updated')) { sessionStorage.removeItem('cl_updated'); setTimeout(() => toast('Care Log was updated.'), 1200); } } catch (e) { /* private mode */ }
/* Photos open in a viewer inside the app. A home screen app has no back button, so leaving
   the app to show a picture would strand people on it. */
function viewPhoto(src, alt) {
  closePhoto();
  document.body.insertAdjacentHTML('beforeend', `<div id="lightbox" role="dialog" aria-modal="true" aria-label="Photo"><img src="${esc(src)}" alt="${esc(alt || 'Photo')}" draggable="false"><button type="button" class="lbx" aria-label="Close photo">×</button><p class="lbh">Pinch or double-tap to zoom</p></div>`);
  const lb = $('#lightbox'), img = $('img', lb);
  document.documentElement.classList.add('lbopen');
  // zoom state: scale s, offset x/y from the centre of the screen
  let s = 1, x = 0, y = 0, g = null, lastTap = 0, lastTouch = 0;
  const show = (anim) => { img.style.transition = anim ? 'transform .2s ease' : 'none'; img.style.transform = `translate(${x}px, ${y}px) scale(${s})`; lb.classList.toggle('zoomed', s > 1.01); };
  const clampPan = () => { // keep the photo from sliding off screen
    const w = img.offsetWidth, h = img.offsetHeight; // size before zooming
    const mx = Math.max(0, (w * s - innerWidth) / 2), my = Math.max(0, (h * s - innerHeight) / 2);
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
  };
  const zoomAt = (ns, px, py) => { // zoom to ns keeping the point (px, py) under the finger
    ns = Math.min(5, Math.max(1, ns));
    const cx = innerWidth / 2, cy = innerHeight / 2;
    x = px - cx - (px - cx - x) * (ns / s); y = py - cy - (py - cy - y) * (ns / s); s = ns;
    if (s === 1) { x = 0; y = 0; }
  };
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  lb.addEventListener('touchstart', (e) => {
    const t = e.touches; lastTouch = Date.now();
    if (t.length === 2) g = { pinch: true, d: dist(t), s, m: mid(t), x, y };
    else if (t.length === 1) g = { px: t[0].clientX, py: t[0].clientY, x, y, moved: false };
  }, { passive: true });
  lb.addEventListener('touchmove', (e) => {
    if (!g) return; e.preventDefault();
    const t = e.touches;
    if (g.pinch && t.length === 2) {
      const [mx, my] = mid(t); s = g.s; x = g.x + (mx - g.m[0]); y = g.y + (my - g.m[1]);
      zoomAt(g.s * dist(t) / g.d, mx, my); show(false);
    } else if (!g.pinch && t.length === 1) {
      const dx = t[0].clientX - g.px, dy = t[0].clientY - g.py; if (Math.abs(dx) + Math.abs(dy) > 8) g.moved = true;
      if (s > 1.01) { x = g.x + dx; y = g.y + dy; clampPan(); show(false); }
      else { y = Math.max(0, dy); img.style.transition = 'none'; img.style.transform = `translateY(${y}px)`; lb.style.opacity = String(1 - Math.min(y / 400, 0.6)); }
    }
  }, { passive: false });
  lb.addEventListener('touchend', (e) => {
    if (!g) return;
    if (g.pinch) { if (e.touches.length === 0) { if (s < 1.05) { s = 1; x = 0; y = 0; } clampPan(); show(true); g = null; } return; }
    const t = e.changedTouches[0], wasZoomed = s > 1.01;
    if (!wasZoomed && y > 90) { closePhoto(); return; }
    if (!wasZoomed) { y = 0; lb.style.opacity = ''; show(true); }
    if (!g.moved && e.target === img) { // double-tap: zoom in there, or back out
      const now = Date.now();
      if (now - lastTap < 320) { if (wasZoomed) { s = 1; x = 0; y = 0; } else zoomAt(2.5, t.clientX, t.clientY); clampPan(); show(true); lastTap = 0; }
      else lastTap = now;
    }
    g = null;
  });
  // computer: double-click or scroll to zoom
  img.addEventListener('dblclick', (e) => { if (Date.now() - lastTouch < 1000) return; // phones fire this after a double-tap too
    if (s > 1.01) { s = 1; x = 0; y = 0; } else zoomAt(2.5, e.clientX, e.clientY); clampPan(); show(true); });
  lb.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); clampPan(); show(false); }, { passive: false });
  // close: the ×, or a tap on the dark area around the photo (never a tap on the photo itself)
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.closest('.lbx') || e.target.classList.contains('lbh')) closePhoto(); });
}
function closePhoto() { $('#lightbox')?.remove(); document.documentElement.classList.remove('lbopen'); }
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || !/\/api\/(chatphoto|notephoto|receipt)\//.test(a.getAttribute('href')) && !(a.target === '_blank' && a.querySelector('img'))) return;
  e.preventDefault(); e.stopPropagation();
  viewPhoto(a.href, a.querySelector('img')?.alt);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#lightbox')) closePhoto(); });
window.addEventListener('hashchange', () => { if (S.me && !S.gate) go(location.hash.slice(1)); });

/* ---------- shared bits ---------- */
const hero = (title, lede, right = '', kicker = '') => `<section class="hero"><div class="hero-row"><div>${kicker ? `<p class="kicker">${kicker}</p>` : ''}<h1>${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ''}</div>${right}</div></section>`;
const weekNav = () => `<div class="week"><button data-act="wprev" aria-label="Previous week">${I.left}</button><span class="lbl">${weekLabel(S.week)}</span><button data-act="wnext" aria-label="Next week">${I.right}</button>${S.week !== curWeek() ? '<button class="now" data-act="wnow">This week</button>' : ''}</div>`;
// Eva (helper who doesn't work shifts) only turns in expenses
const expOnly = (u) => u.role === 'helper' && !u.works;
// second line under it: grey until Josh approves, then green with a check
// approved, then paid: grey until done, green with a check after (paid shows for Josh and Casey)
const paidChip = (s, owed) => !(S.me.canPay || S.me.canApprove) ? '' : s.paid_at ? `<span class="chip ok">✓ Paid ${money(s.paid_amount)} · ${esc(short(ymd(new Date(s.paid_at))))}</span>` : owed ? '<span class="chip">Not paid yet</span>' : '';
const okChip = (s, h, kind, owed) => (s.hours_sub || s.hours_ok || h || s.paid_at ? `<div class="chips left okline">${s.hours_ok ? `<span class="chip ok">✓ ${kind} approved</span>` : `<span class="chip">${kind} not approved</span>`}${paidChip(s, owed)}</div>` : '');
const chip = (sub, ok, okText, kind) => ok ? `<span class="chip ok">${okText}</span>` : sub ? `<span class="chip ok">${kind} submitted</span>` : `<span class="chip">${kind} not submitted</span>`;
// Overview hours: submitted green, entered but not submitted yellow, nothing entered red
const hrsChip = (s, h, kind, hideEmpty, by) => s.hours_sub || s.hours_ok ? `<span class="chip ok">${kind} submitted${by ? ' by ' + esc(by) : ''}</span>` : h ? `<span class="chip yel">${kind} not submitted</span>` : hideEmpty ? '' : `<span class="chip miss">No ${kind.toLowerCase()} entered</span>`;
const datebox = (d) => `<div class="datebox"><div class="d">${dayName(d).slice(0, 3)}</div><div class="n">${parse(d).getDate()}</div></div>`;
// schedules sent before Dec 2026 were one long line ("…: Mon 12/1, 9 AM–5 PM; Tue …"): one day per line
const schedLines = (b) => (String(b).includes('\n') ? b : String(b).replace(/: /, ':\n').replace(/; /g, '\n').replace(/^(.*\n)?(\S+ [\d./]+), /gm, '$1$2: '));
// "Your schedule is ready": the week on one line, then one row per day (day on the left, hours on the right)
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function schedHtml(body) {
  const ls = schedLines(body).split('\n').map((x) => x.trim()).filter(Boolean);
  const wk = (ls.shift() || '').replace(/^Your schedule for the week of /, '').replace(/^შენი განრიგი \((.*)\)$/, '$1').replace(/^შენი განრიგი \((.*)\):$/, '$1').replace(/:$/, '');
  const rows = ls.map((l) => { const i = l.indexOf(': '); if (i < 0) return `<div class="sdrow"><span class="sdt">${esc(l)}</span></div>`;
    const day = l.slice(0, i).replace(/^(\S+) (\d+)\/(\d+)$/, (m, d, mo, da) => `${d} ${MON3[+mo - 1] || mo} ${da}`);
    return `<div class="sdrow"><span class="sdd">${esc(day)}</span><span class="sdt">${esc(l.slice(i + 2))}</span></div>`; }).join('');
  return `<div class="swk">${esc(wk)}</div><div class="sdays">${rows}</div>`;
}
const weekDays = (w) => [...Array(7)].map((_, i) => addDays(w, i));
const schedDates = (wk) => [...new Set((wk.shifts || []).map((s) => s.date))].sort();
const todoRow = (t, admin) => {
  const done = !!t.done_at, meta = [t.kind === 'purchase' ? 'To buy' : '', admin ? (t.assigned_name || 'Everyone') : '', t.due ? 'by ' + short(t.due) : '', done ? 'Done' + (t.done_name ? ' by ' + t.done_name.split(' ')[0] : '') : ''].filter(Boolean).join(' · ');
  return `<button class="item todo${done ? ' done' : ''}" data-act="${admin ? 'edittodo' : 'toggletodo'}" data-id="${esc(t.id)}"><span class="tick" aria-hidden="true"></span><div class="main"><div class="t">${ux(t.title)}</div>${meta || t.details ? `<div class="s">${esc(meta)}${t.details ? (meta ? ' · ' : '') + ux(t.details) : ''}</div>` : ''}</div>${admin ? I.chev : ''}</button>`;
};
const visitWhen = (v) => `${v.date === today() ? 'today' : v.date === addDays(today(), 1) ? 'tomorrow' : longDate(v.date)}${v.time ? ' at ' + t12(v.time) : ''}`;
const ts = (t) => t12(t).replace(':00', '');
// a shift that ends the next day: either the end is earlier than the start (8pm–8am) or it was marked (10am–11am next day)
const over = (s) => !!s.next_day || s.t_out <= s.t_in;
const hm = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
// hours dropdown: half-hour steps up to 48 (overnight and double shifts); the scheduled amount is marked
const hrsOpts = (v, planned, top) => { const cur = Number(v) || 0; let o = `<option value=""${cur ? '' : ' selected'}>Enter hours</option>`;
  // 4 hours less to 4 hours more than the scheduled shift
  // a scheduled shift always gets 4 hours below to 4 hours above the scheduled length, in half hours (even past 24 for long shifts)
  const lo = planned ? Math.max(0.5, planned - 4) : 0.5, hi = planned ? Math.min(48, planned + 4) : top || 12;
  for (let h = lo; h <= hi; h += 0.5) o += `<option value="${h}"${h === cur ? ' selected' : ''}>${h} hrs${h === planned ? (curLang() === 'en' ? ' (scheduled)' : ' ✓') : ''}</option>`;
  if (cur && (cur * 2 !== Math.round(cur * 2) || cur < lo || cur > hi)) o += `<option value="${cur}" selected>${cur} hrs</option>`; return o; };
// hours as a start and end time: minutes from midnight of the shift's day (past 1440 = the next day)
const mLbl = (m) => { const d = ((m % 1440) + 1440) % 1440; return t12(pad(Math.floor(d / 60)) + ':' + pad(d % 60)) + (m >= 1440 ? ' next day' : m < 0 ? ' ' + uiTr('(day before)') : ''); };
const schedSpan = (sh) => (sh && sh.length ? [Math.min(...sh.map((x) => hm(x.t_in))), Math.max(...sh.map((x) => hm(x.t_out) + (over(x) ? 1440 : 0)))] : null);
const hOpts = (cur, lo, hi, ph) => { let o = `<option value=""${cur == null ? ' selected' : ''}>${esc(uiTr(ph))}</option>`, seen = false;
  for (let m = lo; m <= hi; m += 30) { if (m === cur) seen = true; o += `<option value="${m}"${m === cur ? ' selected' : ''}>${esc(mLbl(m))}</option>`; }
  if (cur != null && !seen) o += `<option value="${cur}" selected>${esc(mLbl(cur))}</option>`; return o; };
// two pop-downs, start and end (4 hours either side of the scheduled times), with the hours they add up to beside them
const tPair = (day, tm, sh, u = '', old = 0, extra = '') => { const sp = schedSpan(sh), [mi, mo] = tm || [null, null];
  const ins = sp ? [sp[0] - 240, sp[0] + 240] : [0, 1410], outs = sp ? [sp[1] - 240, sp[1] + 240] : [30, 2880], dur = mi != null ? (mo - mi) / 60 : Number(old) || 0;
  return `<div class="tpair${dur ? ' on' : ''}" data-day="${day}"${u ? ` data-u="${esc(u)}"` : ''}${sp ? ` data-s="${sp[0]}" data-e="${sp[1]}"` : ''} data-saved="${dur ? 1 : ''}"${extra}><label class="tsel"><select data-tin aria-label="${esc(uiTr('Start time'))}">${hOpts(mi, ins[0], ins[1], 'Start')}</select></label><span class="tto">${esc(uiTr('to'))}</span><label class="tsel"><select data-tout aria-label="${esc(uiTr('End time'))}">${hOpts(mo, outs[0], outs[1], 'End')}</select></label><span class="tdur">${esc(fmtH(dur))}</span>${u ? '' : `<button type="button" class="hclr" data-act="clrhrs" aria-label="Clear hours" title="Clear">×</button>`}</div>`; };
const tRange = (tm) => (tm ? mLbl(tm[0]) + '–' + mLbl(tm[1]) : '');
// two people's hours covering the same time
const olFirst = (x) => esc(x.name.split(' ')[0]);
const olText = (o) => { const two = o.a.date !== o.b.date, one = (x) => `${olFirst(x)} ${two ? esc(short(x.date)) + ' ' : ''}${esc(tRange([x.m_in, x.m_out]))}`;
  const notes = S.me && S.me.role !== 'aide' ? [o.a, o.b].filter((x) => x.note).map((x) => `<div class="olnote"><b>${olFirst(x)}’s note:</b> ${esc(x.note)}</div>`).join('') : '';
  return `<div class="t">${esc(dayName(o.date))}, ${esc(short(o.date))} · ${o.mins >= 60 ? esc(fmtH(o.mins / 60)) : o.mins + ' min'} ${esc(uiTr('overlap'))}</div><div class="s">${one(o.a)}<br>${one(o.b)}</div>${notes}`; };
const shiftHrs = (s) => (hm(s.t_out) - hm(s.t_in) + (over(s) ? 1440 : 0)) / 60;
const nextTag = (s) => (over(s) && s.t_out >= s.t_in ? ' next day' : '');
/* one look for every update: a sentence, a short line under it, and one thing to tap */
// alerts to acknowledge get a round check button on the right instead of "Got it": tap it to take the alert down
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const uRow = (title, sub, act, attrs, extra = '') => {
  const body = `<div class="main"><div class="t">${title}</div>${sub ? `<div class="s">${sub}</div>` : ''}${extra}</div>`;
  if (act === 'Got it' && attrs) return `<div class="item urow">${body}<button type="button" class="ckbtn"${attrs} aria-label="Got it" title="Got it">${TICK}</button></div>`;
  if (act === 'Seen') return `<div class="item urow">${body}<span class="ckbtn done" aria-label="Seen" title="Seen">${TICK}</span></div>`;
  return `<${attrs ? 'button' : 'div'} class="item urow"${attrs || ''}>${body}${act ? `<span class="link more">${act}</span>` : ''}</${attrs ? 'button' : 'div'}>`;
};
async function visitBanner(todayOnly = false) {
  const [d, wk, ho, ev] = await Promise.all([api('visits?from=' + today()), api('week?week=' + mondayOf(today())), api('handoffs'), api('events?from=' + today() + '&to=' + today())]);
  const who = esc(S.title || 'She');
  const handoffs = ho.handoffs.map((n) => uRow(n.tag === 'Schedule' ? 'Your schedule is ready' : `${esc(n.name.split(' ')[0])} left you a note`, (n.tag === 'Schedule' ? schedHtml(n.body) : `<span class="hb">${ux(n.body)}</span>`), 'Got it', ` data-act="seenhandoff" data-id="${esc(n.id)}"`, notePic(n))).join('');
  const appts = evSeen(ev.events).map((e) => uRow(`${who} has ${ux(e.title)}${e.time ? ' at ' + evSpan(e, ts) : ' today'}`, ux([e.place, e.note].filter(Boolean).join(' · ')), '', ` data-act="editevent" data-id="${esc(e.id)}"`, '').replace(/<\/button>$/, I.chev + '</button>')).join('');
  const dow = new Date().getDay(), payday = dow === 5 || dow === 6 || dow === 0;
  const friday = payday && schedDates(wk).length && !wk.status.hours_sub && S.tab !== 'hours'
    ? uRow(dow === 5 ? 'It’s Friday. Log your hours to get paid' : 'Your hours aren’t in yet', 'Enter this week’s hours, then tap Submit', 'Hours', ' data-go="hours"') : '';
  const soon = d.visits.filter((v) => v.date <= (todayOnly ? today() : addDays(today(), 1)));
  const visits = soon.map((v) => uRow(`${esc(v.name)} is coming ${esc(v.date === today() ? 'today' : v.date === addDays(today(), 1) ? 'tomorrow' : longDate(v.date))}${v.time ? ' at ' + ts(v.time) : ''}`, (v.note ? ux(v.note) : ''), v.seen ? 'Seen' : 'Got it', v.seen ? '' : ` data-act="ackvisit" data-id="${esc(v.id)}"`)).join('');
  return handoffs + appts + friday + visits;
}
async function handoffForm() {
  const n = new Date(), r = await api('nextshift?date=' + today() + '&time=' + pad(n.getHours()) + ':' + pad(n.getMinutes()));
  const nx = r.next;
  if (!nx) return sheet(`<h3>Note for the next person</h3><p class="lede">Nobody else is on the schedule yet.</p>`);
  sheet(`<h3>Note for ${esc(nx.name.split(' ')[0])}</h3><p class="lede">${esc(nx.name.split(' ')[0])} is on next: ${esc(relDay(nx.date) === 'Today' ? 'today' : relDay(nx.date) === 'Tomorrow' ? 'tomorrow' : dayName(nx.date))} at ${ts(nx.t_in)}.</p>
  <form data-form="handoff"><textarea name="body" maxlength="4000" autofocus placeholder="What should ${esc(nx.name.split(' ')[0])} know?" aria-label="Note"></textarea>${photoField()}
  <p class="err" id="err"></p><div class="actions"><button class="btn big wide">Send to ${esc(nx.name.split(' ')[0])}</button></div></form>`);
}
const G = {
  notify: [I.chat, 'Turn on notifications', ''],
  shifts: [I.today, 'Start at Home', 'Your shift, notes left for you and your to-dos are here. Tap Got it on alerts so the family knows you saw them.'],
  hours: [I.clock, 'Enter your hours', 'For each day you worked, pick the time you started and the time you left. The hours add up next to them. Came early or stayed late? Pick the real times. It saves by itself.'],
  receipts: [I.camera, 'Add a receipt', 'Bought something for Lisina? Tap here and take a photo of the receipt. The amount fills in for you.'],
  friday: [I.check, 'Submit on Friday', 'Every Friday, tap Submit my week. Friday’s pay covers your hours up to Friday 12 PM. Anything after that, plus Saturday and Sunday, is paid the next Friday.'],
  handoff: [I.notes, 'Who’s next', 'Your Home page shows who works after you. Before you leave, write them a note here.'],
  mysched: [I.week, 'The schedule', 'Everyone’s shifts by day, week or month. Yours are the bright ones, so you can see who comes after you.'],
  chat: [I.chat, 'Talk to the team', 'Write to everyone here: the aides, Keighly and Josh. Then tap Send.'],
  home: [I.heart, 'Keep it on your home screen', 'On iPhone, tap the Share button, then Add to Home Screen. On Android, tap the ⋮ menu, then Add to Home screen. It will open like an app.'],
  schedule: [I.today, 'The schedule', 'The whole week is here. Pick who’s working each day and their hours.'],
  mine: [I.today, 'Home', 'Your own day is here: your shift, notes, appointments, visits and to-dos.'],
  viewsched: [I.week, 'View schedule', 'See who’s working and Lisina’s appointments by day, week or month. Make schedule is where you change it.'],
  makesched: [I.week, 'Pick who’s working', 'For each day, pick the person and their hours. It saves by itself.'],
  todosA: [I.check, 'Add to-dos', 'Tap Add to-do for a task or something to buy. It shows up on the aides’ Home to tick off.'],
  ken: [I.notes, 'When Ken or Eva is coming', 'Tap here and enter about when they’ll arrive. Whoever is working gets a heads-up.'],
  invite: [I.team, 'Invite someone', 'Tap here. Add their name, mobile, rate and Zelle, then tap Text the link. They sign up from their phone.'],
  review: [I.week, 'Review the week', 'Each worker and what they’re owed this Friday is here. Pay runs from last Friday 12 PM to this Friday 12 PM; later hours roll into next week by themselves. Tap a name to see their days and receipts, then approve.'],
  pay: [I.receipt, 'Pay with Zelle', 'After you approve, tap Pay with Zelle. Send it from your bank’s app, then tap I sent it, mark as paid.'],
  hsched: [I.week, 'The schedule', 'See who’s with Lisina and when. Switch between Day, Week and Month.'],
  hrec: [I.camera, 'Add a receipt', 'Bought something for Lisina? Tap here and take a photo of the receipt. The amount fills in for you.'],
  hsend: [I.check, 'Send them to Josh', 'When you’ve added them, tap Send to Josh. He pays you back.'],
  hchat: [I.chat, 'Talk to the team', 'Write to the family and Keighly here. Then tap Send.'],
  schedsub: [I.check, 'Submit the schedule', 'When the week is set, tap Submit schedule. Everyone on it gets their shifts on their app and by text.'],
  summary: [I.week, 'Your Sunday summary', 'Every Sunday evening you get an email with the week’s totals and each worker’s hours, pay, expenses and whether they’ve been paid.'],
};
const DEMO = {
  hours: () => `<div class="card list"><div class="item"><div class="main"><div class="t">Friday</div><div class="s">Scheduled 9:00 AM–5:00 PM</div></div><input class="tdin" type="text" readonly tabindex="-1"><span class="hint">hrs</span></div></div>`,
  receipts: () => `<button type="button" class="addbig" tabindex="-1">${I.camera}<span><b>Add a receipt</b><small>Snap a photo and the amount fills in</small></span></button>`,
  friday: () => '<button type="button" class="btn big wide" tabindex="-1">Submit my week</button>',
  handoff: () => '<div class="card nextnote"><b>Note for the next person</b><span>It pops up for whoever works next</span><textarea readonly tabindex="-1"></textarea></div>',
  chat: () => `<div class="composer"><div class="crow"><span class="camb">${I.camera}</span><textarea rows="1" readonly tabindex="-1"></textarea><span class="btn">Send</span></div></div>`,
};
const DEMO_H = { hsend: () => '<button type="button" class="btn big wide" tabindex="-1">Send to Josh</button>' };
const DEMO_AT = { hsend: ['#view', 'beforeend'], hours: ['#view .card.list', 'beforebegin'], receipts: ['#view .plede', 'afterend', 0, 1], friday: ['#view', 'beforeend'], handoff: ['#view .nextnote', 'afterend', 1] };
const TOUR_H = { hsched: ['home', '.schedtog'], hrec: ['home', '[data-act=addexp]', '', 1], hsend: ['home', '[data-act=submit][data-k=exp]', '', 1, '.btn'], hchat: ['chat', 'form[data-form=chat] textarea', 'Thank you! I picked up her medicine.', 1, 'textarea'] };
const TOUR = {
  shifts: ['shifts', '#view .card.today,#view .card:not(.pushbar)'], mine: ['shifts', '#view .card.today,#view .card:not(.pushbar)'],
  hours: ['hours', '.tpair select', '', 1, 'select,input'], receipts: ['hours', '[data-act=addexp]', '', 1, '.addbig'], friday: ['hours', '[data-act=submitweek],[data-act=submit]', '', 1, '.btn'],
  mysched: ['schedule', '.grid7'],
  handoff: ['shifts', '.nextnote textarea', 'She ate lunch at 1. Walk at 3.', 1, 'textarea'], chat: ['chat', 'form[data-form=chat] textarea', 'Hi everyone! She’s napping now.', 1, 'textarea'],
  viewsched: ['calendar', '.schedtog'],
  makesched: ['schedule', '.plan select[data-pl]:not([disabled])', '', 1], schedsub: ['schedule', '[data-act=schedsubmit],[data-act=schedreopen]', '', 1], ken: ['schedule', '[data-act=addvisit]', '', 1],
  todosA: ['shifts', '[data-act=addtodo]', '', 1], invite: ['team', '[data-act=invite]', '', 1], review: ['week', '[data-act=review]', '', 1], pay: ['week', '[data-act=review]', '', 1],
  schedule: ['schedule', '.plan select[data-pl]:not([disabled]),#view .card', '', 1], summary: ['week', ''],
};
function guideSteps() {
  if (S.gsteps) return S.gsteps; // fixed for the whole tour, so turning notifications on doesn't shift the steps
  const r = S.me.role, w = ['handoff', 'hours', 'receipts', 'friday'];
  const ask = r !== 'owner' && canPush() && Notification.permission === 'default';
  return (S.gsteps = ['intro', ...(ask ? ['notify'] : []), ...guideSteps0(r, w)]);
}
function guideSteps0(r, w) {
  if (r === 'aide') return ['shifts', ...w, 'mysched', 'chat'];
  if (r === 'helper') return ['hsched', 'hrec', 'hsend', 'hchat'];
  if (r === 'admin') return [...(S.me.works ? ['mine'] : []), 'makesched', 'schedsub', 'ken', 'viewsched', 'todosA', ...(S.me.works ? w : []), 'chat'];
  if (r === 'payer') return ['invite', 'review', 'pay', 'summary', 'ken', 'chat'];
  return ['invite', 'schedule', 'review', 'pay', 'summary'];
}
/* The walkthrough is a live tour: it opens each tab, dims the screen around the button or box
   to use, taps it with an animated finger and types an example, without changing anything. */
const langTog = () => { const o = S.me && OTHER_LANG[S.me.role]; return o ? `<div class="langtog notr" role="group" aria-label="Language"><button type="button" data-act="setlang" data-v="en" aria-pressed="${curLang() === 'en'}">EN</button><button type="button" data-act="setlang" data-v="${o[0]}" aria-pressed="${curLang() === o[0]}">${o[1]}</button></div>` : ''; };
let tourTimer = 0;
function cleanTour() {
  clearInterval(tourTimer);
  document.querySelectorAll('.tdemoin').forEach((e) => e.remove());
  document.querySelectorAll('.tourtgt,.tourhide,.ttabhi').forEach((e) => e.classList.remove('tourtgt', 'tourhide', 'ttabhi'));
}
function endTour() { cleanTour(); S.tourI = null; S.gsteps = null; $('#tour')?.remove(); document.documentElement.classList.remove('touring'); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// smooth, visible scroll so people see where things are on the page
const glide = (y) => new Promise((res) => {
  const y0 = scrollY, d = Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight)) - y0;
  if (Math.abs(d) < 4) return res();
  const t0 = performance.now(), dur = Math.min(1100, 450 + Math.abs(d) * 0.5);
  const f = (t) => { const q = Math.min(1, (t - t0) / dur), e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2; scrollTo(0, y0 + d * e); if (q < 1) requestAnimationFrame(f); else res(); };
  requestAnimationFrame(f);
});
const HAND = '<span class="ring"></span><svg class="hand" viewBox="0 0 40 48"><path d="M15 26V8a3.5 3.5 0 0 1 7 0v13l11 2.6a4 4 0 0 1 3 4.6L34 40a6 6 0 0 1-6 5H19a6 6 0 0 1-4.7-2.3L6.5 33a3.4 3.4 0 0 1 5-4.6z" fill="#fff" stroke="#1d1d1f" stroke-width="2.2" stroke-linejoin="round"/></svg>';
const seen = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
const tabBtn = (tab) => [...document.querySelectorAll(`[data-tab="${tab}"]`)].find(seen);
async function showGuide(i = 0) {
  if (S.gate) return; // the phone install comes first; the walkthrough waits for the home screen app
  const steps = guideSteps();
  if (!S.me.guided) { S.me.guided = true; api('guided', 'POST').catch(() => {}); }
  if (i >= steps.length) { endTour(); go(tabsFor()[0][0]); scrollTo(0, 0); return; }
  closeSheet(); cleanTour(); S.tourI = i;
  const k = steps[i], [tab0, sel, typed, tap, demoSel] = TOUR_H[k] || TOUR[k] || [], last = i === steps.length - 1;
  const tab = tab0;
  if (tab === 'hours') S.hoursMode = 'hours';
  if (tab === 'home') S.schedMode = 'day';
  const [, title, body0] = k === 'intro' ? [0, `Hi ${S.me.name.split(' ')[0]}, welcome to ${S.title || 'Lisina'}’s care app.`, 'Here’s a quick walkthrough.'] : G[k];
  const body = k === 'notify' ? (S.me.role === 'helper' ? 'So your phone buzzes for new messages and schedule changes.' : 'So your phone buzzes for new messages, schedule changes, and a reminder to enter your hours after each shift.') : body0;
  const live = () => S.tourI === i;
  document.documentElement.classList.add('touring');
  $('#tour')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div id="tour"><div class="tblock"></div><div class="thole none"></div>
    <div class="tcard" role="dialog" aria-label="${esc(title)}"><div class="trow">${k === 'intro' ? `<span class="tlogo">${I.heart}</span>` : `<p class="gstep">Step ${i} of ${steps.length - 1}</p>`}${langTog()}</div>
    <h3>${title}</h3><p>${body}</p>
    ${k === 'notify' ? `<div class="actions"><button class="btn wide tnext" data-act="gpush" data-i="${i + 1}">Turn on notifications</button></div><button class="link gskip" data-act="gnext" data-i="${i + 1}">Skip for now</button>`
    : `<div class="actions">${i ? `<button class="btn tback" data-act="gnext" data-i="${i - 1}">Back</button>` : ''}<button class="btn wide tnext" data-act="gnext" data-i="${i + 1}">${last ? 'Get started' : 'Next'}</button></div>`}
    ${last || k === 'notify' ? '' : `<button class="link gskip" data-act="gnext" data-i="${steps.length}">Skip the tour</button>`}</div><div class="ttap" hidden>${HAND}</div><div class="ttype" hidden><span></span><i></i></div></div>`);
  const T = $('#tour'), tc = $('.tcard', T), hole = $('.thole', T), fing = $('.ttap', T);
  // keep the card clear of the tab bar at the bottom and the title bar at the top
  const tb = $('.tabbar'), tbTop = tb && seen(tb) ? tb.getBoundingClientRect().top : innerHeight, hdr = $('header.bar')?.getBoundingClientRect().bottom || 0;
  const place = (atTop) => { tc.classList.toggle('top', atTop); tc.style.top = atTop ? hdr + 10 + 'px' : ''; tc.style.bottom = atTop ? '' : innerHeight - tbTop + 10 + 'px'; };
  place(false);
  const pointAt = (x, y, onNext) => { fing.hidden = false; fing.classList.toggle('onnext', !!onNext); fing.style.left = x + 'px'; fing.style.top = y + 'px'; fing.style.animation = 'none'; void fing.offsetWidth; fing.style.animation = ''; };
  if (tab === 'schedule' && schedModeNow() !== 'week' && editTab()) { S.schedMode = 'week'; if (S.tab === 'schedule') await go('schedule'); }
  const tabEl = tab && tabsFor().some((t) => t[0] === tab) ? tabBtn(tab) : null;
  tabEl?.classList.add('ttabhi');
  // 1. a different tab: tap it in the tab bar first, so they learn where it is
  if (tab && S.tab !== tab && tabEl) {
    const b = tabEl.getBoundingClientRect(); pointAt(b.left + b.width / 2, b.top + b.height / 2);
    await wait(1300); if (!live()) return;
    fing.hidden = true; await go(tab); if (!live()) return;
    tabBtn(tab)?.classList.add('ttabhi');
  }
  // 2. find the thing, or put an example of it where it would be on the page
  let el = sel ? [...document.querySelectorAll(sel)].find(seen) : null;
  const demo = DEMO_H[k] || DEMO[k];
  if (!el && demo) {
    const [at, pos, hide, nth] = DEMO_AT[k] || ['#view', 'afterbegin'];
    const a = document.querySelectorAll(at)[nth || 0] || $('#view');
    if (hide) a.classList.add('tourhide');
    a.insertAdjacentHTML(pos, `<div class="tdemoin"><span class="tex">Example</span>${demo()}</div>`);
    el = $('.tdemoin ' + demoSel);
  }
  // 3. scroll there smoothly, keeping it in the open space above the card
  const first = /^(intro|shifts|mine)$/.test(k);
  if (first) await glide(0);
  else if (el) {
    const r0 = el.getBoundingClientRect(), room = tc.getBoundingClientRect().top - hdr;
    const want = r0.height > room - 30 ? hdr + 14 : hdr + Math.max(14, (room - r0.height) / 2);
    await glide(scrollY + r0.top - want);
  }
  if (!live()) return;
  await wait(120);
  const r = el ? el.getBoundingClientRect() : null, pad = 7;
  let hh = r ? Math.min(r.height, innerHeight * 0.42) : 0;
  if (r && r.top + hh > tc.getBoundingClientRect().top - 8) {
    // move the card up only if there's room above the thing; otherwise show just its top part
    if (r.top - hdr > tc.offsetHeight + 24) place(true); else hh = Math.max(44, tc.getBoundingClientRect().top - 2 * pad - 8 - r.top);
  }
  if (r) { hole.classList.remove('none'); Object.assign(hole.style, { top: r.top - pad + 'px', left: r.left - pad + 'px', width: r.width + pad * 2 + 'px', height: hh + pad * 2 + 'px' }); }
  // 4. tap it (or Next when there's nothing to tap), then type an example
  const nb = $('.tnext', tc).getBoundingClientRect(), onNext = !r || !tap;
  pointAt(onNext ? nb.left + nb.width / 2 : r.left + Math.min(r.width / 2, typed ? 40 : r.width / 2), onNext ? nb.top + nb.height / 2 : r.top + Math.min(r.height / 2, 30), onNext);
  if (r && typed) {
    el.classList.add('tourtgt');
    const ty = $('.ttype', T); ty.hidden = false;
    Object.assign(ty.style, { left: r.left + 12 + 'px', top: r.top + (el.tagName === 'TEXTAREA' ? 11 : r.height / 2 - 11) + 'px', maxWidth: r.width - 24 + 'px' });
    const sp = $('span', ty); let n = -8; // pause while the finger taps, then type, hold, repeat
    tourTimer = setInterval(() => { n = n > typed.length + 14 ? -8 : n + 1; sp.textContent = typed.slice(0, Math.max(0, n)); }, 100);
  }
}
// Days spelled out ("Wed, Dec 2") so it's hard to pick the wrong one by accident
function dayOptions(sel) {
  const t = today(), out = [], last = addDays(t, 120);
  const label = (d) => (d === t ? 'Today · ' : d === addDays(t, 1) ? 'Tomorrow · ' : '') + dayName(d).slice(0, 3) + ', ' + MON[parse(d).getMonth()].slice(0, 3) + ' ' + parse(d).getDate();
  if (sel && sel < t) out.push(sel);
  for (let d = t; d <= last; d = addDays(d, 1)) out.push(d);
  if (sel && sel > last) out.push(sel);
  return out.map((d) => `<option value="${d}"${d === sel ? ' selected' : ''}>${esc(label(d))}</option>`).join('');
}
const dayLabel = (d) => (d === today() ? 'today' : d === addDays(today(), 1) ? 'tomorrow' : dayName(d) + ', ' + MON[parse(d).getMonth()].slice(0, 3) + ' ' + parse(d).getDate());
function eventForm(e, day) {
  sheet(`<h3>${e ? 'Edit appointment' : 'Add appointment'}</h3><form data-form="event"${e ? ` data-id="${esc(e.id)}"` : ''}>
  <label class="field"><span>What</span><input name="title" maxlength="120" required placeholder="Dr. Patel" value="${e ? esc(e.title) : ''}"></label>
  <label class="field"><span>Day</span><select name="date" required>${dayOptions(e ? e.date : day || today())}</select></label>
  <div class="two"><label class="field"><span>Starts</span><input type="time" name="time" value="${e ? esc(e.time || '') : ''}"></label><label class="field"><span>Ends</span><input type="time" name="end_time" value="${e ? esc(e.end_time || '') : ''}"${e && e.end_time ? ' data-mine="1"' : ''}></label></div>
  <label class="field"><span>Where</span><input name="place" maxlength="200" placeholder="12 Main St, Kingston" value="${e ? esc(e.place || '') : ''}"></label>
  <label class="field"><span>Note</span><input name="note" maxlength="500" placeholder="Bring her insurance card" value="${e ? esc(e.note || '') : ''}"></label>
  <p class="err" id="err"></p><div class="actions"><button class="btn big wide">${e ? 'Save' : 'Add appointment'}</button>${e ? `<button type="button" class="btn danger" data-act="delevent" data-id="${esc(e.id)}">Delete</button>` : ''}</div></form>`);
}
function visitForm(who = 'Ken') {
  const n = new Date(); n.setMinutes(Math.ceil(n.getMinutes() / 15) * 15 + 60, 0, 0);
  sheet(`<h3>${esc(who)}’s coming</h3><p class="lede">Whoever’s working sees it on their app and taps Got it, so you know they saw it.</p><form data-form="visit">
  <input type="hidden" name="name" value="${esc(who)}">
  <div class="two"><label class="field"><span>Day</span><input type="date" name="date" value="${today()}" required></label><label class="field"><span>Arriving around</span><input type="time" name="time" value="${pad(n.getHours())}:${pad(n.getMinutes())}"></label></div>
  <label class="field"><span>Note (optional)</span><input name="note" maxlength="300" placeholder="Staying for dinner"></label>
  <p class="err" id="err"></p><div class="actions"><button class="btn big wide">Let the aides know</button></div></form>`);
}
const ROLE_LABEL = { owner: 'Owner', admin: 'Makes the schedule', payer: 'Approvals and payments', aide: 'Aide', helper: 'Family helper: schedule, receipts, chat' };
const smsHref = (phone, body) => 'sms:' + String(phone || '').replace(/[^\d+]/g, '') + '?&body=' + encodeURIComponent(body);
const noteImg = (id) => (window.__noteImg ? window.__noteImg(id) : '/api/notephoto/' + encodeURIComponent(id));
const notePic = (n) => n.photo ? `<a class="pic" href="${esc(noteImg(n.id))}" target="_blank" rel="noopener"><img src="${esc(noteImg(n.id))}" alt="Photo with the note" loading="lazy"></a>` : '';
const photoField = () => `<div class="crow nphoto"><button type="button" class="camb" data-act="notepic" aria-label="Add a photo">${I.camera}</button><span class="hint" id="nprevtxt">Add a photo (optional)</span></div><div id="nprev"></div>`;
const evSpan = (e, f = t12) => (e.time ? f(e.time) + (e.end_time ? ' – ' + f(e.end_time) : '') : ''); // 2:00 PM – 3:30 PM, or just the start
const evWhen = (e) => `${relDay(e.date)}${e.time ? ' at ' + evSpan(e) : ''}`;
// tapping an appointment anywhere opens its details; Edit is inside for whoever can change it
const evSeen = (list) => { (S.evCache || (S.evCache = {})); for (const e of list || []) S.evCache[e.id] = e; return list; }; // Home's rows open the same pop-up
const findEv = (id) => findIn(S.data.events, id) || findIn(S.data.month?.events || [], id) || (S.evCache || {})[id];
const canEditEv = (e) => !(viewOnly() && e.created_by !== S.me.id);
function eventView(e) {
  const rd = relDay(e.date), day = (['Today', 'Tomorrow', 'Yesterday'].includes(rd) ? rd + ' · ' : '') + dayName(e.date) + ', ' + MON[parse(e.date).getMonth()] + ' ' + parse(e.date).getDate();
  const by = e.created_by && e.created_by !== S.me.id ? nameOf(e.created_by) : '';
  const row = (k, v) => (v ? `<div class="evrow"><span class="evk">${k}</span><div class="evv">${v}</div></div>` : '');
  const map = e.place ? `<a class="evmap" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place)}" target="_blank" rel="noopener">Open in Maps</a>` : '';
  sheet(`<div class="evhead"><span class="evkind">${esc(e.kind && e.kind !== 'Appointment' ? e.kind : 'Appointment')}</span><h3>${ux(e.title)}</h3></div>
  <div class="evdet">${row('When', esc(day))}${row('Time', e.time ? `<b class="evtime">${esc(evSpan(e))}</b>` : esc('All day'))}${row('Where', e.place ? ux(e.place) + map : '')}${row('Note', e.note ? ux(e.note) : '')}${row('Added by', by ? esc(by) : '')}</div>
  ${canEditEv(e) ? `<div class="actions"><button class="btn gray big wide" data-act="eventedit" data-id="${esc(e.id)}">Edit</button></div>` : ''}`);
}
const evRow = (e, act) => `<${act ? 'button' : 'div'} class="item"${act ? ` data-act="editevent" data-id="${esc(e.id)}"` : ''}>${datebox(e.date)}<div class="main"><div class="t">${ux(e.title)}</div><div class="s">${esc(evWhen(e))}${e.place ? ' · ' + ux(e.place) : ''}${e.note ? ' · ' + ux(e.note) : ''}</div></div>${act ? I.chev : ''}</${act ? 'button' : 'div'}>`;
function comingUp(events, visits) {
  const items = evSeen(events).map((e) => ({ d: e.date, t: e.time || '99', html: `<button type="button" class="item" data-act="editevent" data-id="${esc(e.id)}">${datebox(e.date)}<div class="main"><div class="t">${esc(S.title || 'She')} has ${ux(e.title)}</div><div class="s">${esc(evWhen(e))}${e.place ? ' · ' + ux(e.place) : ''}${e.note ? ' · ' + ux(e.note) : ''}</div></div>${I.chev}</button>` }))
    .concat(visits.map((v) => ({ d: v.date, t: v.time || '99', html: `<div class="item">${datebox(v.date)}<div class="main"><div class="t">${esc(v.name)} is coming ${esc(relDay(v.date) === 'Tomorrow' ? 'tomorrow' : 'on ' + dayName(v.date))}${v.time ? ' at ' + ts(v.time) : ''}</div>${v.note ? `<div class="s">${ux(v.note)}</div>` : ''}</div></div>` })))
    .sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
  return items.length ? `<h2 class="sec">Coming up</h2><div class="card list">${items.map((x) => x.html).join('')}</div>` : '';
}
const emptyCard = (title, msg) => `<div class="card empty"><b>${title}</b>${msg}</div>`;

/* ---------- aide views ---------- */
async function vShifts() {
  const t = today(), tm = addDays(t, 1);
  const aide = S.me.role === 'aide', n0 = new Date();
  const [sh, wk, td, ev, vi, nx, alerts, chatA, gf] = await Promise.all([api('shifts?from=' + addDays(t, -1) + '&to=' + addDays(t, 30) + '&user=' + encodeURIComponent(S.me.id)), api('week?week=' + mondayOf(t)), api('todos'), api('events?from=' + tm + '&to=' + addDays(t, 14)), api('visits?from=' + tm), api('nextshift?date=' + t + '&time=' + pad(n0.getHours()) + ':' + pad(n0.getMinutes())).catch(() => ({})), visitBanner(true).catch(() => ''), chatBanner().catch(() => ''), giftsNow()]);
  S.data.todos = td.todos;
  const h = new Date().getHours(), greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const logged = wkHrs(wk), todays = wk.days[t];
  const mine = sh.shifts.filter((s) => s.date === t);
  sh.shifts.sort((a, b) => (a.date + a.t_in).localeCompare(b.date + b.t_in));
  const shiftToday = mine.length
    ? uRow(`You’re working ${mine.map((s) => ts(s.t_in) + '–' + ts(s.t_out) + nextTag(s)).join(', ')}`, (wk.status.hours_sub ? 'Hours submitted for this week' : todays ? 'Logged ' + fmtH(todays) + ' today' : 'Log today’s hours when you’re done') + (mine.find((s) => s.note) ? ' · ' + ux(mine.find((s) => s.note).note) : ''), 'Hours', ' data-go="hours"')
    : uRow('You’re not working today', fmtH(logged) + ' logged so far this week', 'Hours', ' data-go="hours"');
  const wk1 = isWorker(S.me), todayIn = (wk1 ? shiftToday : '') + alerts + chatA; // Keighly on a day she isn't working: no shift line, just what's new
  const todayHtml = (todayIn ? `<h2 class="sec first">Today</h2><div class="card list today">${todayIn}</div>` : '') + `${isWorker(S.me) ? homeNext(nx.next) : ''}`;
  const open = td.todos.filter((x) => !x.done_at), done = td.todos.filter((x) => x.done_at);
  const ad = S.me.canSchedule;
  const todos = ad ? `<h2 class="sec">To-do</h2><button class="btn gray addtd" data-act="addtodo">Add to-do</button>` + (td.todos.length ? `<div class="card list">${open.map((x) => todoRow(x, true)).join('')}${done.map((x) => todoRow(x, true)).join('')}</div>` : '')
    : td.todos.length ? `<h2 class="sec">To-do</h2><div class="card list">${open.map((x) => todoRow(x, false)).join('')}${done.map((x) => todoRow(x, false)).join('')}</div>` : '';
  S.data.events = ev.events;
  const evs = aide ? ev.events.filter((e) => e.created_by === S.me.id || duringMine(sh.shifts, e.date, e.time) || (e.end_time && duringMine(sh.shifts, e.date, e.end_time))) : ev.events, vis = vi.visits.filter((v) => v.date <= addDays(t, 14) && (!aide || duringMine(sh.shifts, v.date, v.time)));
  const coming = comingUp(evs, vis);
  const addAppt = isWorker(S.me) ? `<button class="btn gray addtd" data-act="addevent">Add appointment</button>` : '';
  const list = sh.shifts.filter((s) => s.date > t), days = [...new Set(list.map((s) => s.date))];
  const shifts = list.length ? `<div class="card list">${days.map((d, i) => list.filter((s) => s.date === d).map((s) => `<div class="item${i === 0 ? ' first' : ''}">${datebox(d)}<div class="main"><div class="t">${esc(relDay(d) === 'Tomorrow' ? 'Tomorrow' : dayName(d))}, ${ts(s.t_in)}–${ts(s.t_out) + nextTag(s)}</div>${s.note ? `<div class="s">${ux(s.note)}</div>` : ''}</div></div>`).join('')).join('')}</div>`
    : emptyCard('No more shifts scheduled.', S.me.canSchedule ? 'Add yourself on Make schedule and your shifts show up here.' : 'When Keighly adds your shifts, they’ll show up here.');
  return hero(`${greet}, ${esc(S.me.name.split(' ')[0])}.`, '', '', esc(longDate(t))) + giftMine(gf) + todayHtml + todos + (coming || (addAppt ? '<h2 class="sec">Coming up</h2>' : '')) + addAppt +
    (wk1 ? `<h2 class="sec">Your upcoming shifts</h2>${shifts}` : '');
}

async function vHours(part) {
  const d = await api('week?week=' + S.week);
  S.data.wk = d;
  const sk = d.user.payVia === 'sidekick';
  const st = d.status, locked = !!st.hours_sub, total = perHrs(d), open = !!d.open, sd = open ? weekDays(S.week) : schedDates(d), mg = !!d.user.mgmt;
  const sched = {}; d.shifts.forEach((s) => (sched[s.date] = sched[s.date] || []).push(s)); (d.pshifts || []).filter((s) => s.date < S.week).forEach((s) => (sched[s.date] = sched[s.date] || []).push(s));
  // the pay period, in order: last Friday (after 12 PM), Saturday, Sunday, Monday to Thursday, this Friday (until 12 PM)
  const pf = addDays(S.week, -3), tf = addDays(S.week, 4), prevPm = d.bill && d.bill.period ? d.bill.period[0].hrs : 0;
  const rows = (sk ? Array.from({ length: 7 }, (_, i) => addDays(S.week, i)) : Array.from({ length: 8 }, (_, i) => addDays(pf, i))).map((day) => {
    const prev = day < S.week, v = (prev ? (d.pdays || {})[day] : d.days[day]) || '', on = !!sched[day], locked = st.hours_sub && day !== tf; // this Friday stays open: after 12 PM is next week's
    const sh0 = sched[day] || [], planned = round2(sh0.reduce((a, s) => a + shiftHrs(s), 0)), night = sh0.some(over);
    const sc = on ? 'Scheduled ' + sh0.map((s) => ts(s.t_in) + '–' + ts(s.t_out)).join(', ') + ' · ' + planned + ' hrs' : 'Not scheduled';
    const np = sk ? '' : day === tf ? `<div class="nextpay"><span>After 12 PM → next week’s pay</span><span id="np-${day}">${npCount(friPm(v, sh0))}</span></div>` : day === pf ? `<div class="nextpay thispay"><span>Only after 12 PM counts here</span><span id="np-${day}">${npCount(prevPm)}</span></div>` : '';
    // one tap fills in the scheduled hours; they can still type more or less if they stayed longer or left early
    const tm = (d.tm || {})[day];
    const nightTip = on && night && !locked ? `<div class="s ntip fit1"><b>Overnight:</b> <span>put all hours here on the day it started.</span></div>` : '';
    let field;
    if (sk) return `<div class="item dimrow${on ? '' : ' off'}"><div class="main"><div class="t">${dayName(day)}</div><div class="s fit1">${short(day)} · ${on ? 'Scheduled ' + sh0.map((s) => ts(s.t_in) + '–' + ts(s.t_out)).join(', ') : 'Not scheduled'}</div></div><div class="r s">${on ? fmtH(planned) : '—'}</div></div>`; // Keighly: shifts go through Sidekick, nothing to enter here
    let pair = '';
    if (locked || (!on && !open && !v)) field = `<div class="r${v ? '' : ' s'}">${v ? fmtH(v) : '—'}</div>`;
    else { field = ''; pair = tPair(day, tm, sh0, '', v); }
    const worked = tm && !pair ? `<div class="s fit1">${esc(uiTr('Worked'))} ${esc(tRange(tm))}</div>` : '';
    return `<div class="item${day === today() ? ' is-today' : ''}${on || open ? '' : ' off'}${locked ? ' dimrow' : ''}${pair ? ' trow' : ''}"><div class="main"><div class="t">${day === today() ? `<span class="todaypill" title="Today">${dayName(day)}</span>` : dayName(day)}</div><div class="s fit1">${short(day)} · ${sc}</div>${worked}${pair}<div class="olwarn" hidden></div>${np}${nightTip}</div>${field}</div>`;
  }).join('');
  const rate = d.user.rate;
  let action;
  if (st.paid_at) action = `<span class="chip ok">Paid ${money(st.paid_amount)}</span><span class="hint">Sent with Zelle ${esc(when(st.paid_at))}.</span>`;
  else if (st.hours_ok) action = `<span class="chip ok">Approved</span><span class="hint">The family approved this week.</span>`;
  else if (locked) action = `<span class="chip wait">Submitted</span><span class="hint">Sent ${esc(when(st.hours_sub))}.</span><button class="btn gray" data-act="editweek">Edit</button>`;
  else if (sd.length || mg) action = part ? '' : `<button class="btn big" data-act="submit" data-k="hours" id="subhrs" ${total ? '' : 'disabled'}>Submit hours</button><span class="hint">Your hours save as you type. Submit once at the end of the week.</span>`;
  else action = '';
  const lede = locked ? 'Your hours for the week.' : open ? 'This week is open for you: pick the time you started and the time you left each day.' : sd.length ? 'Pick the time you started and the time you left. Earlier or later than scheduled is fine.' : mg ? 'You’re not on the shift schedule this week. Add your admin hours below.' : 'You’re not on the schedule this week, so there’s nothing to log.';
  // Keighly: admin and coordination hours for the whole week, any day, up to 14
  const mv = Number(d.mgmt) || 0;
  const mgCard = !mg ? '' : `<div class="card list${locked ? ' wk-locked' : ''}"><div class="item"><div class="main"><div class="t">Admin hours</div><div class="s">Managing and coordinating this week, any day</div></div>${locked ? `<div class="r${mv ? '' : ' s'}">${mv ? fmtH(mv) : '—'}</div>` : `<label class="hrs hsel"><select data-hrs="mgmt" aria-label="Admin hours this week"><option value="0"${mv ? '' : ' selected'}>0 hrs</option>${Array.from({ length: 28 }, (_, i) => (i + 1) / 2).map((h) => `<option value="${h}"${h === mv ? ' selected' : ''}>${h} hrs</option>`).join('')}</select></label>`}</div></div>`;
  return (part ? `<h2 class="sec first hsec">Hours</h2><p class="hint plede">${lede}</p>` : hero((S.me.role !== 'aide' ? 'My hours.' : 'Hours.'), lede) + weekNav()) +
    `<div class="stats hstats"><div class="card stat"><div class="l">Total this pay period</div><div class="n"><span id="htot">${round2(total)}</span> <small>hrs</small></div></div>${rate ? `<div class="card stat"><div class="l">Your rate</div><div class="n">${money(rate)}</div><div class="hint">per hour</div></div>` : ''}</div>${billCard(d)}
    <div class="card list">${rows}</div>${mgCard}${action ? `<div class="actions">${action}</div>` : ''}`;
}

const viewOnly = () => S.me.role === 'aide' || S.me.role === 'helper';
async function vPay() {
  if (S.me.role === 'helper') return vReceipts();
  return vPay0();
}
async function vPay0() {
  const h = await vHours(true), e = await vExpenses(true), d = S.data.wk, st = d.status;
  const needH = !st.hours_sub && perHrs(d) > 0, needE = !st.exp_sub && d.expenses.length > 0;
  const done = !!(st.hours_sub || st.exp_sub) && (st.hours_sub || !perHrs(d)) && (st.exp_sub || !d.expenses.length);
  const signed = st.hours_ok || st.exp_ok || st.paid_at;
  const lockBar = done && !signed ? `<div class="card wk-sent"><div><span class="chip wait">Submitted</span><div class="t">Your week is submitted.</div><div class="hint">You can still add hours for Friday after 12 PM. They’re paid next Friday. To change anything else, tap Edit.</div></div><button class="btn big" data-act="editweek">Edit</button></div>` : '';
  const tot = perHrs(d), rate = d.user.rate;
  const totals = `<div class="card wk-total"><div><div class="l">Total this pay period</div><div class="n"><span id="btot">${round2(tot)}</span> <small>hrs</small></div></div>${rate && d.bill ? `<div class="r"><div class="l">Paid this Friday</div><div class="n"><span id="bpay">${money(d.bill.owed)}</span></div></div>` : ''}</div>`;
  const sub = done ? '' : !st.hours_sub || needE ? `<div class="actions psub"${needH || needE ? '' : ' hidden'}>${totals}<button class="btn big wide" data-act="submitweek">Submit my week</button><span class="hint">Everything saves as you go. Submit once at the end of the week so you get paid.</span></div>` : '';
  return hero(S.me.role !== 'aide' ? 'My Hours & Expenses.' : 'Hours & Expenses.', '') + weekNav() + lockBar + `<div class="${done ? 'wk-sentwrap' : ''}">` + h + e + '</div>' + sub;
}
// Eva: receipts for things she bought for Lisina; Josh pays her back
async function vHelperHome() { // Eva: receipts up top (short), then the schedule
  const r = await vReceipts(true), sc = await schedView();
  return r + `<h2 class="sec">Schedule</h2>` + sc;
}
async function vReceipts(part) {
  const d = await api('week?week=' + S.week); S.data.wk = d;
  const st = d.status, locked = !!st.exp_sub, total = d.expenses.reduce((a, e) => a + e.amount, 0);
  const rows = d.expenses.map((e) => `<button class="item" data-act="viewexp" data-id="${esc(e.id)}">${e.receipt ? `<img class="thumb" src="/api/receipt/${encodeURIComponent(e.id)}" alt="" loading="lazy">` : `<span class="thumb none">${I.receipt}</span>`}<div class="main"><div class="t">${ux(e.description || e.category || 'Receipt')}</div><div class="s">${esc(relDay(e.date))}</div></div><div class="amt">${money(e.amount)}</div></button>`).join('');
  const action = st.exp_ok ? `<span class="chip ok">Paid back</span><span class="hint">Josh paid you back for this week.</span>`
    : locked ? `<span class="chip wait">Sent to Josh</span><button class="link" data-act="unsubmit" data-k="exp">Make changes</button>`
    : d.expenses.length ? `<button class="btn big wide" data-act="submit" data-k="exp">Send to Josh</button><span class="hint">Send once you’ve added everything for the week.</span>` : '';
  const add = locked ? '' : `<button class="addbig" data-act="addexp">${I.camera}<span><b>Add a receipt</b><small>Snap a photo and the amount fills in</small></span></button><button class="addbig manual" data-act="addexpmanual">${I.receipt}<span><b>No receipt?</b><small>Type in what you paid</small></span></button>`;
  return (part ? hero(`Hi ${esc(S.me.name.split(' ')[0])}.`, '') + `<h2 class="sec first">Receipts</h2><p class="hint plede">Bought something for Lisina? Add the receipt here and Josh pays you back.</p>` : hero('Receipts.', 'Bought something for Lisina? Add the receipt here and Josh pays you back.') + weekNav()) + add +
    (part && !rows ? '' : `<div class="stats"><div class="card stat"><div class="l">To be paid back</div><div class="n">${money(total)}</div></div></div>` +
    (rows ? `<div class="card list">${rows}</div>` : emptyCard('Nothing added this week.', ''))) + (action ? `<div class="actions">${action}</div>` : '');
}
async function vExpenses(part) {
  const d = await api('week?week=' + S.week);
  S.data.wk = d;
  const st = d.status, locked = !!st.exp_sub, total = d.expenses.reduce((a, e) => a + e.amount, 0), sd = d.open ? weekDays(S.week) : schedDates(d);
  const rows = d.expenses.map((e) => `<button class="item" data-act="viewexp" data-id="${esc(e.id)}">${e.receipt ? `<img class="thumb" src="/api/receipt/${encodeURIComponent(e.id)}" alt="" loading="lazy">` : `<span class="thumb none">${I.receipt}</span>`}<div class="main"><div class="t">${ux(e.description)}</div><div class="s">${esc(e.category)} · ${dayName(e.date).slice(0, 3)}, ${short(e.date)}${e.receipt ? '' : ' · <span class="warn">No receipt</span>'}</div></div><div class="r">${money(e.amount)}</div>${I.chev}</button>`).join('');
  let action;
  if (st.exp_ok) action = `<span class="chip ok">Reimbursed</span><span class="hint">The family paid you back for this week.</span>`;
  else if (locked) action = `<span class="chip wait">Submitted</span><span class="hint">Sent ${esc(when(st.exp_sub))}.</span><button class="btn gray" data-act="editweek">Edit</button>`;
  else action = d.expenses.length && !part ? `<button class="btn big" data-act="submit" data-k="exp">Submit expenses</button><span class="hint">Submit once at the end of the week.</span>` : '';
  const wkEnd = sd.filter((x) => x >= addDays(S.week, 5));
  const add = locked ? (wkEnd.length ? `<button class="addbig" data-act="addexp">${I.camera}<span><b>Add a weekend receipt</b><small>Saturday and Sunday receipts are paid back next Friday</small></span></button>` : '') : sd.length ? `<button class="addbig" data-act="addexp">${I.camera}<span><b>Add a receipt</b><small>Snap a photo and the amount fills in</small></span></button><button class="addbig manual" data-act="addexpmanual">${I.receipt}<span><b>No receipt? Log it by hand</b><small>Type in what you paid and what it was for</small></span></button>`
    : `<div class="card empty"><b>You’re not scheduled this week.</b>You can add expenses for days you’re on the schedule.</div>`;
  return (part ? `<h2 class="sec">Expenses</h2><p class="hint plede">Anything you paid for out of pocket.</p>` : hero((S.me.role !== 'aide' ? 'My expenses.' : 'Expenses.'), 'Anything you paid for out of pocket on your scheduled days.') + weekNav()) + add +
    `<div class="stats"><div class="card stat"><div class="l">To be paid back</div><div class="n">${money(total)}</div></div></div>` +
    (rows ? `<div class="card list${locked ? ' wk-locked' : ''}">${rows}</div>` : (sd.length ? emptyCard('Nothing logged this week.', locked ? '' : 'Tap Add a receipt when you buy something for her.') : '')) +
    (action ? `<div class="actions">${action}</div>` : '');
}

/* ---------- to-dos (family) ---------- */
async function vTodos() {
  const [td, us] = await Promise.all([api('todos'), api('users')]);
  S.data.todos = td.todos; S.data.users = us.users;
  const open = td.todos.filter((x) => !x.done_at), done = td.todos.filter((x) => x.done_at);
  return hero('To-dos.', 'Tasks and purchases for the aides. They see these when they open the app and tick them off when done.', '<button class="btn" data-act="addtodo">Add to-do</button>') +
    (open.length ? `<div class="card list">${open.map((x) => todoRow(x, true)).join('')}</div>` : emptyCard('Nothing to do.', 'Add a task or something to buy, and pick which aide it’s for.')) +
    (done.length ? `<h2 class="sec">Done in the last two weeks</h2><div class="card list">${done.map((x) => todoRow(x, true)).join('')}</div>` : '');
}
function todoForm() {
  const aides = (S.data.users || []).filter((u) => u.active && isWorker(u));
  sheet(`<h3>Add to-do</h3><p class="lede">The aide sees it at the top of their app.</p><form data-form="todo">
  <div class="pills" role="radiogroup" aria-label="Type"><label><input type="radio" name="kind" value="task" checked><span>Task</span></label><label><input type="radio" name="kind" value="purchase"><span>Something to buy</span></label></div>
  <label class="field"><span>What needs doing?</span><input name="title" maxlength="200" required placeholder="Pick up her prescription"></label>
  <div class="two"><label class="field"><span>For</span><select name="assigned"><option value="">Any aide</option>${aides.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label><label class="field"><span>By (optional)</span><input type="date" name="due"></label></div>
  <label class="field"><span>Details (optional)</span><input name="details" maxlength="1000" placeholder="CVS on Main St, it’s already paid for"></label>
  <p class="err" id="err"></p><div class="actions"><button class="btn big wide">Add to-do</button></div></form>`);
}

/* ---------- make schedule: one simple week ---------- */
const TIMES = (() => { const a = []; for (let m = 0; m < 24 * 60; m += 30) a.push(pad(Math.floor(m / 60)) + ':' + pad(m % 60)); return a; })(); // all 24 hours; an end before the start means overnight
const tLabel = (t) => (t === '00:00' ? 'Midnight' : t === '12:00' ? 'Noon' : t12(t).replace(':00', ''));
const toOpts = (from, v) => TIMES.filter((t) => t > from).map((t) => `<option value="${t}"${t === v ? ' selected' : ''}>${tLabel(t)}</option>`).join('') +
  `<optgroup label="Next day">` + TIMES.map((t) => `<option value="${t}+"${t + '+' === v ? ' selected' : ''}>${tLabel(t)} next day</option>`).join('') + '</optgroup>';
const tOpts = (v) => TIMES.map((t) => `<option value="${t}"${t === v ? ' selected' : ''}>${t === '00:00' ? 'Midnight' : t === '12:00' ? 'Noon' : t12(t).replace(':00', '')}</option>`).join('');
async function vPlan() {
  const w = S.planW || (S.planW = fridayOf(today())), end = addDays(w, 6);
  const [sh, us, vs, evs, ss] = await Promise.all([api('shifts?from=' + addDays(w, -1) + '&to=' + end), api('users'), api('visits?from=' + w), api('events?from=' + w + '&to=' + end), api('schedstatus?week=' + w)]);
  S.data.users = us.users; S.data.events = evs.events; S.data.visits = vs.visits; S.data.shifts = sh.shifts;
  const lock = !!ss.submitted, dis = lock ? ' disabled' : '';
  const people = us.users.filter((u) => u.active && isWorker(u));
  const pOpts = (id) => `<option value="">Nobody</option>` + people.map((u) => `<option value="${esc(u.id)}"${u.id === id ? ' selected' : ''}>${esc(u.id === S.me.id ? 'Me' : u.name.split(' ')[0])}</option>`).join('');
  let def = { a: '09:00', b: '17:00' };
  // a new row picks up where the day's last shift ends, and covers the rest of the 24 hours
  const defFor = (list) => { const l = list[list.length - 1]; if (!l || over(l)) return { a: '09:00', b: '17:00' }; return { a: l.t_out, b: l.t_in + '+' }; };
  const row = (d, s) => `<div class="prow${s ? ' has' : ''}" style="--pc:${s ? colorOf(s.user_id) : 'transparent'}" data-date="${d}" data-sid="${s ? esc(s.id) : ''}" data-note="${s ? esc(s.note || '') : ''}" data-series="${s ? esc(s.series || '') : ''}">
    <select data-pl aria-label="Who"${dis}>${pOpts(s ? s.user_id : '')}</select>
    <select data-pl aria-label="From"${s && !lock ? '' : ' disabled'}>${tOpts(s ? s.t_in : def.a)}</select>
    <select data-pl aria-label="To"${s && !lock ? '' : ' disabled'}>${toOpts(s ? s.t_in : def.a, s ? s.t_out + (over(s) ? '+' : '') : def.b)}</select>${s && !lock ? `<button type="button" class="prep" data-act="planrepeat" data-id="${esc(s.id)}">${s.series ? '↻ Repeating' : '↻ Repeat'}</button>` : ''}</div>`;
  S.planExtra = S.planExtra || {};
  const days = Array.from({ length: 7 }, (_, i) => addDays(w, i)).map((d) => {
    // rows stay where they were added while Keighly edits (no jumping around after each save)
    const ord = S.planOrder || (S.planOrder = []), list = sh.shifts.filter((s) => s.date === d);
    // someone still there from the night before (e.g. Sunday night into next Monday) shows at the top of the day
    const carry = sh.shifts.filter((s) => s.date === addDays(d, -1) && over(s)).map((s) => `<div class="pcarry" style="--pc:${colorOf(s.user_id)}">↳ ${esc(s.user_id === S.me.id ? 'Me' : (s.name || nameOf(s.user_id)).split(' ')[0])} until ${esc(ts(s.t_out))}, from ${esc(dayName(s.date))}</div>`).join('');
    list.forEach((s) => { if (!ord.includes(s.id)) ord.push(s.id); }); list.sort((x, y) => ord.indexOf(x.id) - ord.indexOf(y.id));
    const extras = [...evs.events.filter((e) => e.date === d).map((e) => `<button type="button" class="evlink" data-act="editevent" data-id="${esc(e.id)}">${ux(e.title)}${e.time ? ', ' + evSpan(e) : ''} ›</button>`), ...vs.visits.filter((v) => v.date === d).map((v) => esc(v.name) + ' visiting' + (v.time ? ', ' + t12(v.time) : ''))];
    return `<div class="pday${d === today() ? ' now' : ''}${d < today() ? ' past' : ''}"><div class="phead"><b>${esc(dayName(d))}</b> <span>${esc(MON[parse(d).getMonth()].slice(0, 3))} ${d === today() ? `<i class="pcirc" aria-label="Today">${parse(d).getDate()}</i>` : parse(d).getDate()}</span></div>
      ${extras.length ? `<div class="pextra">${extras.join(' · ')}</div>` : ''}${carry}
      ${list.map((s) => row(d, s)).join('')}${(def = defFor(list), '')}${lock ? (list.length ? '' : '<div class="pnone">Nobody</div>') : !list.length || S.planExtra[d] ? row(d, null) : `<button class="padd" data-act="planadd" data-date="${d}">+ Add someone</button>`}</div>`;
  }).join('');
  const thisW = fridayOf(today()), label = w === thisW ? 'This week' : w === addDays(thisW, 7) ? 'Next week' : MON[parse(w).getMonth()].slice(0, 3) + ' ' + parse(w).getDate() + ' – ' + MON[parse(end).getMonth()].slice(0, 3) + ' ' + parse(end).getDate();
  const sub = lock ? `<div class="psub2"><p class="hint">Submitted ${esc(when(ss.submitted))}. Everyone on it got their shifts.</p><button class="btn gray big wide" data-act="schedreopen">Change schedule</button></div>`
    : `<div class="psub2"><button class="btn big wide" data-act="schedsubmit">Submit schedule</button><p class="hint">Everyone on this week gets their shifts on their app and by text.</p></div>`;
  return legend(people) + `<div class="plan"><div class="pmore ptop"><button class="btn" data-act="addvisit" data-name="Ken">Ken’s coming</button><button class="btn" data-act="addvisit" data-name="Eva">Eva’s coming</button><button class="btn gray pwide" data-act="addevent">Add appointment</button></div><div class="pnav"><button class="pbtn" data-act="planw" data-n="-7" aria-label="Previous week">‹</button><h1>${esc(label)}</h1><button class="pbtn" data-act="planw" data-n="7" aria-label="Next week">›</button></div>
    ${days}${sub}</div>`;
}
// Schedule and View schedule open on the week; Eva's Home shows the day
const schedModeNow = () => { const m = S.schedMode || (S.tab === 'home' ? 'day' : 'grid'); return m === 'week' && !editTab() ? 'day' : m; };
const editTab = () => S.me.canSchedule && S.me.role !== 'admin';
const schedTog = () => { const m = schedModeNow(), b = (v, l) => `<button type="button" role="tab" data-act="schedmode" data-v="${v}" aria-selected="${m === v}">${l}</button>`;
  return `<div class="seg2 schedtog${editTab() ? ' four' : ' three'}" role="tablist" aria-label="Calendar view">${editTab() ? b('week', 'Edit') : ''}${b('day', 'Day')}${b('grid', 'Week')}${b('month', 'Month')}</div>`; };
async function vCalendar() { return schedView(); }
async function schedView() {
  if (S.me.role === 'admin' && S.tab === 'schedule') return vPlan(); const m = schedModeNow(); return schedTog() + (m === 'month' ? await vMonth() : m === 'grid' || m === 'day' ? await vGrid(m === 'day') : await vPlan()); }
/* Week as a calendar grid, like Google Calendar: days across, hours down, a block per shift in that person's color */
async function vGrid(one) {
  const w = one ? (S.gridD || (S.gridD = today())) : S.gridW || (S.gridW = weekStart()), end = one ? w : addDays(w, 6);
  const [sh, vs, evs] = await Promise.all([api('shifts?team=1&from=' + addDays(w, -1) + '&to=' + end).then(mineOnly), api('visits?from=' + w), api('events?from=' + w + '&to=' + end)]);
  const visits = vs.visits.filter((v) => v.date <= end);
  S.data.events = evs.events; S.data.visits = visits; S.data.gridShifts = sh.shifts;
  const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  const items = [];
  for (const x of sh.shifts) {
    const a = mins(x.t_in), b = mins(x.t_out), base = { k: 'shift', id: x.id, uid: x.user_id, flag: x.flag, color: colorOf(x.user_id), name: x.name || nameOf(x.user_id), label: (x.name || nameOf(x.user_id)).split(' ')[0], sub: shortT(x.t_in) + '–' + shortT(x.t_out) + (nextTag(x) ? ' +1' : '') };
    if (!over(x)) items.push({ ...base, date: x.date, a, b });
    else { items.push({ ...base, date: x.date, a, b: 24 * 60 }); if (b > 0) items.push({ ...base, date: addDays(x.date, 1), a: 0, b, cont: 1 }); } // overnight
  }
  const ap = (t) => shortT(t) + (mins(t) < 720 ? 'a' : 'p');
  for (const e of evs.events) if (e.time) { const a = mins(e.time), z = e.end_time > e.time ? mins(e.end_time) : a + 60; items.push({ k: 'event', id: e.id, date: e.date, a, b: z, color: '#3a3a3c', label: e.title, sub: ap(e.time) + (e.end_time ? '–' + ap(e.end_time) : '') }); }
  for (const v of visits) if (v.time) { const a = mins(v.time); items.push({ k: 'visit', id: v.id, date: v.date, a, b: a + 60, color: 'var(--orange)', label: v.name, sub: ap(v.time) }); }
  const allDay = [...evs.events.filter((e) => !e.time).map((e) => ({ k: 'event', id: e.id, date: e.date, label: e.title })), ...visits.filter((v) => !v.time).map((v) => ({ k: 'visit', id: v.id, date: v.date, label: v.name + ' visiting' }))];
  const h0 = 0, h1 = 24, H = one ? 40 : 30; // round-the-clock care: the whole day, scrolling with the page (no box inside a box)
  const days = one ? [w] : [...Array(7)].map((_, i) => addDays(w, i));
  const col = (d) => {
    // shifts share the column side by side only where they overlap; appointments and visits sit on top, on the right
    const its = items.filter((x) => x.date === d).sort((p, q) => p.a - q.a || q.b - p.b), shifts = its.filter((x) => x.k === 'shift'), lanes = [];
    for (const x of shifts) { let l = lanes.findIndex((e) => e <= x.a); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = x.b; x.lane = l; }
    const n = Math.max(1, lanes.length);
    const pos = (x) => (x.k === 'shift' ? `left:calc(${x.lane / n * 100}% + 1px);width:calc(${100 / n}% - 2px)` : x.k === 'event' && !one ? 'left:1px;width:calc(100% - 2px);z-index:1' : 'left:30%;width:calc(70% - 1px);z-index:1');
    return [...shifts, ...its.filter((x) => x.k !== 'shift')].map((x) => `<button type="button" class="gblk ${x.k}${x.k === 'shift' && S.me.role === 'aide' && x.uid !== S.me.id ? ' other' : ''}${x.flag ? ' flag' : ''}" data-act="gopen" data-k="${x.k}" data-id="${esc(x.id)}" style="top:${(x.a - h0 * 60) / 60 * H}px;height:${Math.max(x.k === 'event' ? 30 : 22, (x.b - x.a) / 60 * H - 2)}px;${pos(x)}${x.k === 'event' ? '' : ';background:' + x.color}"><b>${x.flag ? '⚠ ' : ''}${x.k === 'event' ? ux(x.label) : esc(one && x.k === 'shift' ? x.name || nameOf(x.uid) || x.label : x.label)}</b><span>${esc(x.sub)}${x.cont ? ' ↑' : ''}</span></button>`).join('');
  };
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes(), td = today();
  const fw = fridayOf(td), aw = !one && aideWeek() && [fw, addDays(fw, 7), addDays(fw, -7)].includes(w) ? (w === fw ? 'This week' : w > fw ? 'Next week' : 'Last week') + ' · ' + MON[parse(w).getMonth()].slice(0, 3) + ' ' + parse(w).getDate() + ' – ' + MON[parse(end).getMonth()].slice(0, 3) + ' ' + parse(end).getDate() : '';
  const title = aw || (one ? (w === td ? 'Today' : w === addDays(td, 1) ? 'Tomorrow' : w === addDays(td, -1) ? 'Yesterday' : dayName(w)) + ' · ' + MON[parse(w).getMonth()].slice(0, 3) + ' ' + parse(w).getDate() : w === td ? 'Next 7 days' : w === addDays(td, 7) ? 'The 7 days after' : w === addDays(td, -7) ? 'Last 7 days' : MON[parse(w).getMonth()].slice(0, 3) + ' ' + parse(w).getDate() + ' – ' + MON[parse(end).getMonth()].slice(0, 3) + ' ' + parse(end).getDate());
  const ids = [...new Set(sh.shifts.map((x) => x.user_id))], people = (S.people || []).filter((u) => ids.includes(u.id));
  const step = one ? 1 : 7;
  return visitBtns() + `<div class="mnav"><button class="btn gray" data-act="ggo" data-n="-${step}" aria-label="Back">‹</button><b>${esc(title)}</b><button class="btn gray" data-act="ggo" data-n="${step}" aria-label="Forward">›</button></div>
    <div class="grid7${one ? ' one' : ''}"><div class="ghead"><span></span>${days.map((d) => `<span class="${d === td ? 'now' : ''}">${esc(dayName(d).slice(0, 3))}<i>${parse(d).getDate()}</i></span>`).join('')}</div>
    ${allDay.length ? `<div class="gall"><span></span>${days.map((d) => `<span>${allDay.filter((x) => x.date === d).map((x) => `<button type="button" class="gpill ${x.k}" data-act="gopen" data-k="${x.k}" data-id="${esc(x.id)}">${x.k === 'event' ? ux(x.label) : esc(x.label)}</button>`).join('')}</span>`).join('')}</div>` : ''}
    <div class="gscroll"><div class="gbody" style="height:${(h1 - h0) * H}px"><div class="gtimes">${[...Array(h1 - h0)].map((_, i) => `<span style="top:${i * H}px">${i ? shortT(pad(h0 + i) + ':00') + ((h0 + i) < 12 ? 'a' : 'p') : ''}</span>`).join('')}</div>
    ${days.map((d) => `<div class="gcol${d === td ? ' today' : ''}">${d === td && nowMin >= h0 * 60 && nowMin <= h1 * 60 ? `<div class="gnow" style="top:${(nowMin - h0 * 60) / 60 * H}px"></div>` : ''}${col(d)}</div>`).join('')}</div></div></div>
    ${legend(people)}<p class="hint mhint">Tap a block to see it.</p>`;
}

// aides only see their own shifts ("My schedule"); everyone else sees the whole team
const mineOnly = (r) => r; // everyone sees the whole team (an aide's own shifts stand out, the rest are lighter)
const legend = (people) => people.length ? `<div class="legend">${people.map((u) => `<span><i style="background:${colorOf(u.id)}"></i>${esc(u.id === S.me.id ? 'Me' : u.name.split(' ')[0])}</span>`).join('')}</div>` : '';
const shortT = (t) => { const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + pad(m) : ''); };
async function vMonth() {
  const m0 = S.monthOf || (S.monthOf = today().slice(0, 7) + '-01'), d0 = parse(m0);
  const wk0 = aideWeek() ? fridayOf : mondayOf; // aides' weeks run Friday to Thursday, like the pay period
  const first = wk0(m0), lastDay = new Date(d0.getFullYear(), d0.getMonth() + 1, 0), last = addDays(wk0(ymd(lastDay)), 6);
  const [sh, vs, evs] = await Promise.all([api('shifts?team=1&from=' + first + '&to=' + last).then(mineOnly), api('visits?from=' + first), api('events?from=' + first + '&to=' + last)]);
  const visits = vs.visits.filter((v) => v.date <= last);
  S.data.month = { shifts: sh.shifts, visits, events: evs.events };
  const ids = [...new Set(sh.shifts.map((s) => s.user_id))], people = (S.people || []).filter((u) => ids.includes(u.id));
  const cells = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const out = d.slice(0, 7) !== m0.slice(0, 7), list = sh.shifts.filter((s) => s.date === d);
    const extra = evs.events.filter((e) => e.date === d).length + visits.filter((v) => v.date === d).length;
    cells.push(`<button type="button" class="mcell${out ? ' out' : ''}${d === today() ? ' now' : ''}" data-act="mday" data-date="${d}" aria-label="${esc(dayName(d) + ' ' + MON[parse(d).getMonth()] + ' ' + parse(d).getDate())}">
      <span class="mnum">${parse(d).getDate()}</span>${list.slice(0, 3).map((s) => `<span class="mpill${s.flag ? ' flag' : ''}" style="background:${colorOf(s.user_id)}">${s.flag ? '⚠ ' : ''}${esc((s.name || nameOf(s.user_id)).split(' ')[0])}</span>`).join('')}${list.length > 3 ? `<span class="mmore">+${list.length - 3}</span>` : ''}${extra ? `<span class="mev">${extra > 1 ? extra + ' ' : ''}●</span>` : ''}</button>`);
  }
  const prev = ymd(new Date(d0.getFullYear(), d0.getMonth() - 1, 1)), next = ymd(new Date(d0.getFullYear(), d0.getMonth() + 1, 1));
  return `<div class="mnav"><button class="btn gray" data-act="mgo" data-m="${prev}" aria-label="Previous month">‹</button><b>${MON[d0.getMonth()]} ${d0.getFullYear()}</b><button class="btn gray" data-act="mgo" data-m="${next}" aria-label="Next month">›</button></div>
    <div class="mgrid">${(aideWeek() ? ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']).map((x) => `<span class="mdow">${x}</span>`).join('')}${cells.join('')}</div>
    ${legend(people)}<p class="hint mhint">● appointment or visitor. Tap a day to see it.</p>`;
}
// everyone's schedule week runs Friday to Thursday, like the pay period
const fridayOf = (s) => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 2) % 7)); return ymd(d); };
const aideWeek = () => !!S.me;
const weekStart = () => (aideWeek() ? fridayOf(today()) : today());
const nameOf = (id) => (S.people || []).find((u) => u.id === id)?.name || '';
function monthDay(d) {
  const M = S.data.month, list = M.shifts.filter((s) => s.date === d), evs = M.events.filter((e) => e.date === d), vis = M.visits.filter((v) => v.date === d);
  const rows = [...list.map((s) => `<div class="item"><span class="dot" style="background:${colorOf(s.user_id)}"></span><div class="main"><div class="t">${esc(s.name || nameOf(s.user_id))}</div><div class="s">${esc(t12(s.t_in))}–${esc(t12(s.t_out) + nextTag(s))}</div>${s.flag ? `<div class="chips left"><span class="chip miss">⚠ ${MISS_TXT[s.flag]}</span></div>` : ''}</div></div>`),
    ...evs.map((e) => `<${S.me.canSchedule || S.me.isOwner || S.me.role === 'payer' ? `button type="button" data-act="editevent" data-id="${esc(e.id)}"` : 'div'} class="item"><span class="dot" style="background:var(--ink3)"></span><div class="main"><div class="t">${ux(e.title)}</div><div class="s">${e.time ? esc(evSpan(e)) : 'Any time'}${e.place ? ' · ' + ux(e.place) : ''}</div></div></${S.me.canSchedule || S.me.isOwner || S.me.role === 'payer' ? 'button' : 'div'}>`),
    ...vis.map((v) => `<div class="item"><span class="dot" style="background:var(--orange)"></span><div class="main"><div class="t">${esc(v.name)} visiting</div><div class="s">${v.time ? esc(t12(v.time)) : 'Time not set'}</div></div></div>`)];
  sheet(`<h3>${esc(dayName(d))}, ${esc(MON[parse(d).getMonth()])} ${parse(d).getDate()}</h3>${rows.length ? `<div class="card list">${rows.join('')}</div>` : '<p class="lede">Nobody scheduled and nothing on the calendar.</p>'}
    ${S.me.canSchedule ? `<div class="actions"><button class="btn big wide" data-act="mweek" data-date="${d}">Edit this week</button></div>` : ''}`);
}
let planSaving = Promise.resolve();
document.addEventListener('click', (e) => {
  const x = e.target.closest && e.target.closest('.msg .txd, .note .txd'); if (!x) return;
  const cur = x.textContent; x.textContent = x.dataset.orig; x.dataset.orig = cur; x.classList.toggle('orig');
});
document.addEventListener('change', async (e) => {
  const px = e.target.dataset?.pxhrs; if (!px) return;
  const u = e.target.dataset.u, v = e.target.value;
  const p = (async () => {
    try {
      if (px === 'mgmt') await api('mgmt', 'PUT', { user_id: u, week: S.week, hrs: Number(v) || 0 });
      else await api('hours', 'PUT', { user_id: u, date: px, hrs: v });
      toast('Saved');
    } catch (err) { toast(err.message); }
  })();
  (S.pxSaves = S.pxSaves || new Set()).add(p); await p; S.pxSaves.delete(p);
});
document.addEventListener('change', (e) => {
  if (e.target.dataset?.pl === undefined) return;
  const r = e.target.closest('.prow'), [who, from, to] = r.querySelectorAll('select'), sid = r.dataset.sid, date = r.dataset.date;
  if (who.value) { from.disabled = to.disabled = false; }
  const nd = to.value.endsWith('+'), tout = to.value.replace('+', '');
  planSaving = planSaving.then(async () => {
    try {
      if (sid) await api('shifts/' + encodeURIComponent(sid), 'DELETE');
      const ord = S.planOrder || (S.planOrder = []), at = sid ? ord.indexOf(sid) : -1;
      if (who.value) { const res = await api('shifts', 'POST', { user_id: who.value, date, t_in: from.value, t_out: tout, next_day: nd || tout <= from.value ? 1 : 0, note: r.dataset.note || '', series: r.dataset.series || '' }); if (res.id) { if (at >= 0) ord[at] = res.id; else ord.push(res.id); } }
      delete S.planExtra[date]; toast(who.value ? 'Saved' : 'Removed'); refresh();
    } catch (err) { toast(err.message); refresh(); }
  });
});

/* ---------- notes (everyone) ---------- */

/* ---------- family views ---------- */
// Christmas gifts: only there the week of Christmas (the server decides, and closes it afterwards)
const giftsNow = () => (/-12-(1[89]|2\d|3[01])$/.test(today()) ? api('gifts').catch(() => ({})) : Promise.resolve({}));
const giftCard = (g) => { S.data.gifts = g.people || []; if (!g.open || S.week !== addDays(g.to, -6) || !S.data.gifts.length) return ''; // only under Christmas week itself, not the weeks scrolled to
  return `<h2 class="sec">Holiday gifts 🎁</h2><p class="hint plede">Separate from this week’s pay. Each person sees only their own gift, after you mark it sent. Open through ${esc(longDate(g.to))}.</p><div class="card list">${S.data.gifts.map((p) => `<button class="item" data-act="gift" data-id="${esc(p.id)}"><span class="avatar" style="background:${colorOf(p.id)}">${esc(initials(p.name))}</span><div class="main"><div class="t">${esc(p.name)}</div><div class="chips left">${p.sent_at ? `<span class="chip ok">✓ Sent ${money(p.amount)}</span>` : p.amount ? `<span class="chip yel">${money(p.amount)} not sent yet</span>` : '<span class="chip">Add a gift</span>'}</div></div>${I.chev}</button>`).join('')}</div>`; };
const giftMine = (g) => (g.mine ? `<div class="card giftmine"><b>Happy Holidays! 🎁</b><p>A ${money(g.mine.amount)} gift was sent to you with Zelle.</p>${g.mine.note ? `<p>${ux(g.mine.note)}</p>` : ''}</div>` : '');
function giftSheet(id, edit) {
  const p = findIn(S.data.gifts, id); if (!p) return; const first = esc(p.name.split(' ')[0]);
  if (p.sent_at) return sheet(`<h3>${first}’s gift</h3><div class="paybox paid"><div><div class="l">Sent with Zelle</div><div class="n">${money(p.amount)}</div><div class="hint">${esc(when(p.sent_at))}</div></div></div>${p.note ? `<p class="lede">${esc(p.note)}</p>` : ''}<div class="actions"><button class="btn gray" data-act="giftundo" data-id="${esc(id)}">Undo, it wasn’t sent</button></div>`, { onClose: refresh });
  if (!p.amount || edit) return sheet(`<h3>Gift for ${first}</h3><form data-form="gift" data-id="${esc(id)}"><label class="field"><span>Amount</span><input name="amount" type="number" min="0.01" max="10000" step="0.01" inputmode="decimal" placeholder="$0.00" value="${p.amount || ''}" required></label><label class="field"><span>Note to ${first} (optional)</span><textarea name="note" rows="3" maxlength="300">${esc(p.note)}</textarea></label><p class="err" id="err"></p><div class="actions"><button class="btn big wide">Save</button>${p.amount ? `<button type="button" class="btn danger" data-act="giftdel" data-id="${esc(id)}">Remove gift</button>` : ''}</div></form>`, { onClose: refresh });
  const row = (label, value, copy) => `<div class="item"><div class="main"><div class="s">${label}</div><div class="t">${esc(value)}</div></div><button class="btn gray" data-act="copy" data-text="${esc(copy)}">Copy</button></div>`;
  sheet(`<h3>Send ${first}’s gift</h3><p class="lede">Send ${money(p.amount)} with Zelle, then come back and tap I sent it. ${first} is told once you do.</p>${chaseBtn(p.amount)}
  <div class="card list">${p.zelle ? row('Send to', p.zelle, p.zelle) : `<div class="item"><div class="main"><div class="s">Send to</div><div class="t warn">No Zelle info yet</div><div class="s">Add ${first}’s Zelle phone or email on the Team tab.</div></div></div>`}${row('Amount', money(p.amount), p.amount.toFixed(2))}</div>${p.note ? `<p class="hint">Note: ${esc(p.note)}</p>` : ''}
  <div class="actions"><button class="btn big wide" data-act="giftsent" data-id="${esc(id)}">I sent it</button><button class="btn gray" data-act="giftedit" data-id="${esc(id)}">Change gift</button></div>`, { onClose: refresh });
}
const giftReload = async (id) => { S.data.gifts = (await api('gifts')).people || []; giftSheet(id); };
async function vWeek() {
  const giftsP = S.me.canPay ? giftsNow() : Promise.resolve({});
  let d = await api('overview?week=' + S.week);
  // Friday 12 PM to Sunday: once every hour of the week being paid is entered and submitted, move on to the current week
  const m = mondayOf(today());
  if (payLate() && S.week === m && S.prevChk !== m) {
    S.prevChk = m; S.prevDone = (d.missing || []).length ? '' : m;
    if (S.prevDone) { S.week = addDays(m, 7); d = await api('overview?week=' + S.week); }
  }
  S.data.ov = d;
  if (!d.aides.length) return hero('This week.', '') + emptyCard('No aides yet.', 'Add your aides on the Team tab. They’ll each get their own username and password.') + `<div class="actions"><button class="btn" data-go="team">Go to Team</button></div>`;
  let th = 0, tp = 0, te = 0;
  const miss = d.missing || [], wEnd = addDays(S.week, 6), missWk = (id) => miss.filter((m) => m.user_id === id);
  const missChip = (id) => { const l = missWk(id).filter((m) => !m.admin), none = l.filter((m) => m.flag === 'none').length, uns = l.length - none, s = (n) => `${n} shift${n > 1 ? 's' : ''}`;
    return none ? `<span class="chip miss">⚠ ${s(none)} with no hours</span>` : ''; }; // not submitted shows inside their week instead
  const rows = d.aides.map((a) => {
    const h = a.hours, bl = a.bill || { owed: h * a.rate + a.expenses, wages: h * a.rate, expenses: a.expenses, hours: h }; th += bl.hours != null ? bl.hours : h; // hours paid this Friday (the pay period), not Monday to Sunday tp += bl.wages; te += bl.expenses;
    const s = a.status, xo = expOnly(a); // Eva: expenses only, no hours
    if (xo) return `<button class="item" data-act="review" data-id="${esc(a.id)}"><span class="avatar" style="background:${colorOf(a.id)}">${esc(initials(a.name))}</span>
      <div class="main"><div class="t">${esc(a.name)}</div><div class="s">${a.expenses ? money(a.expenses) + ' expenses' : 'No expenses this week'}</div>
      <div class="chips left">${S.me.canPay ? (s.paid_at ? `<span class="chip ok">Paid ${money(s.paid_amount)}</span>` : (a.expenses ? `<span class="chip owe">Owed ${money(a.expenses)}</span>` : '')) : ''}${a.expenseCount || s.exp_sub ? chip(s.exp_sub, s.exp_ok, 'Reimbursed', 'Expenses') : ''}</div></div>${I.chev}</button>`;
    return `<button class="item" data-act="review" data-id="${esc(a.id)}"><span class="avatar" style="background:${colorOf(a.id)}">${esc(initials(a.name))}</span>
      <div class="main"><div class="t">${esc(a.name)}</div><div class="s">${fmtH(bl.hours != null ? bl.hours : h)}${a.mgmtHrs ? ' (' + fmtH(a.mgmtHrs) + ' admin)' : ''}${a.payVia === 'sidekick' ? ' · admin hours via Zelle' : ''}</div>
      <div class="chips left">${S.me.canPay ? (s.paid_at ? '' : (bl.owed ? `<span class="chip owe">Owed ${money(bl.owed)} Friday</span>` : '')) : ''}${a.role === 'admin' ? hrsChip(s, a.mgmtHrs, 'Admin hours', false, a.subBy) : hrsChip(s, h, 'Hours', !!missChip(a.id), a.subBy)}${missChip(a.id)}${(d.overlaps || []).some((o) => o.a.id === a.id || o.b.id === a.id) ? '<span class="chip miss">⚠ Hours overlap</span>' : ''}${a.expenseCount || s.exp_sub ? chip(s.exp_sub, s.exp_ok, 'Reimbursed', 'Expenses') : ''}</div>${a.role === 'admin' ? okChip(s, a.mgmtHrs, 'Admin hours', bl.owed) : okChip(s, h, 'Hours', bl.owed)}${(a.enteredBy || []).length ? `<div class="chips left okline"><span class="chip by">✎ Some hours entered by ${esc(a.enteredBy.join(' and '))}</span></div>` : ''}</div>${I.chev}</button>`;
  }).join('');
  return hero(S.me.role === 'payer' ? 'Overview.' : 'This week.', S.me.role === 'payer' ? 'What each worker is owed this week. Tap a name to approve and pay.' : 'Hours, wages and expenses for each worker. Tap a name to review and approve.', `<div class="row-btns"><button class="btn gray" data-act="summary">Email this week</button><button class="btn gray" data-act="yearly">Year-end summary</button></div>`) + weekNav() +
    overlapCardSync(d.overlaps || []) + missCard(miss) +
    `<p class="hint sendnote">A summary of each week goes to ${esc(S.settings.summaryEmail || 'joshsimonsays5@gmail.com')} automatically on Sunday evening.</p>` +
    `<div class="stats"><div class="card stat"><div class="l">Hours worked</div><div class="n">${Math.round(th * 100) / 100} <small>hrs</small></div></div><div class="card stat"><div class="l">Wages owed Friday</div><div class="n">${money(tp)}</div></div><div class="card stat"><div class="l">Expenses to pay back</div><div class="n">${money(te)}</div></div></div>
    <div class="card list">${rows}</div>` + giftCard(await giftsP);
}

// Josh and Casey: scheduled shifts with no hours entered, or hours never submitted, from the last few weeks
const MISS_TXT = { none: 'No hours entered', unsent: 'Hours entered, not submitted', admin_none: 'Admin hours not entered', admin_unsent: 'Admin hours entered, not submitted' };
const missCard = (miss) => { // one line per person
  const by = []; for (const m of miss) { let g = by.find((x) => x.id === m.user_id); if (!g) by.push(g = { id: m.user_id, name: m.name, list: [] }); g.list.push(m); }
  if (!by.length) return '';
  return `<h2 class="sec">Hours to chase</h2><p class="hint plede">Monday to Friday 12 PM shifts whose hours weren’t entered or submitted by the Friday 12 PM pay deadline. Tap a name to fill them in and submit.</p><div class="card list misscard">${by.map((g) => { const none = g.list.filter((m) => m.flag === 'none').length, uns = g.list.length > none; // same tags and colors as the rows below
    return `<button class="item" data-act="chase" data-id="${esc(g.id)}" data-date="${g.list[0].date}"><span class="avatar" style="background:${colorOf(g.id)}">${esc(initials(g.name))}</span><div class="main"><div class="t">${esc(g.name)}</div><div class="s">${g.list.map((m) => esc(dayName(m.date).slice(0, 3) + ' ' + short(m.date))).join(', ')}</div><div class="chips left">${uns ? '<span class="chip yel">Hours not submitted</span>' : ''}${none ? `<span class="chip miss">⚠ ${none} shift${none > 1 ? 's' : ''} with no hours</span>` : ''}</div></div>${I.chev}</button>`; }).join('')}</div>`;
};
const missLine = (x) => x.flag ? `<p class="missline">⚠ ${MISS_TXT[x.flag]} for this shift.</p>` : '';

const visitBtns = () => (viewOnly() ? '' : `<div class="row-btns gbtns"><button class="btn" data-act="addvisit" data-name="Ken">Ken’s coming</button><button class="btn" data-act="addvisit" data-name="Eva">Eva’s coming</button><button class="btn gray" data-act="addevent">Add appointment</button></div>`);
async function vSchedule() {
  const t = today();
  const [sh, vs, evs] = await Promise.all([api('shifts?from=' + t + '&to=' + addDays(t, 30)), api('visits?from=' + t), api('events?from=' + t + '&to=' + addDays(t, 90))]);
  S.data.events = evs.events; S.data.visits = vs.visits;
  const list = sh.shifts, days = [...new Set(list.map((s) => s.date))];
  return hero('Schedule.', '', `<div class="row-btns"><button class="btn" data-act="addvisit" data-name="Ken">Ken’s coming</button><button class="btn" data-act="addvisit" data-name="Eva">Eva’s coming</button><button class="btn gray" data-act="addevent">Add appointment</button></div>`) +
    `<h2 class="sec">Shifts</h2>` + (days.length ? `<div class="card list">${days.map((d) => `<div class="daygroup">${esc(relDay(d))}</div>` + list.filter((s) => s.date === d).map((s) => `<div class="item"><span class="dot" style="background:${colorOf(s.user_id)}"></span><div class="main"><div class="t">${esc(s.name)}</div>${s.note ? `<div class="s">${ux(s.note)}</div>` : ''}</div><div class="r">${ts(s.t_in)}–${ts(s.t_out) + nextTag(s)}</div></div>`).join('')).join('')}</div>` : emptyCard('Nothing scheduled yet.', 'Keighly makes the schedule.')) +
    `<h2 class="sec">${esc(S.title || 'Her')}’s appointments</h2>` + (evs.events.length ? `<div class="card list">${evs.events.map((e) => evRow(e, true)).join('')}</div>` : emptyCard('Nothing on her calendar.', '')) +
    (vs.visits.length ? `<h2 class="sec">Visitors</h2><div class="card list">${vs.visits.map((v) => `<button class="item" data-act="editvisit" data-id="${esc(v.id)}"><span class="dot" style="background:var(--orange)"></span><div class="main"><div class="t">${esc(v.name)}, ${esc(visitWhen(v))}</div><div class="s">${v.seenBy && v.seenBy.length ? 'Seen by ' + esc(v.seenBy.join(', ')) : 'Not seen yet'}${v.note ? ' · ' + ux(v.note) : ''}</div></div>${I.chev}</button>`).join('')}</div>` : '');
}

async function vTeam() {
  const [us, inv] = await Promise.all([api('users'), api('invites')]);
  S.data.users = us.users; S.data.invites = inv.invites;
  const own = S.me.isOwner;
  const row = (u) => `<button class="item" data-act="edituser" data-id="${esc(u.id)}"><span class="avatar" style="background:${u.active ? colorOf(u.id) : 'var(--ink3)'}">${esc(initials(u.name))}</span><div class="main"><div class="t">${esc(u.name)}${u.id === S.me.id ? ' (you)' : ''}</div><div class="s">${u.role === 'aide' ? '' : esc(ROLE_LABEL[u.role] || '') + (u.works ? ' · works shifts' : '') + ' · '}${esc(u.username)}${u.phone ? ' · ' + esc(u.phone) : ''}</div>${(own || S.me.role === 'payer') && u.id !== S.me.id && u.active ? `<div class="s live${u.app ? ' on' : ''}">${u.app ? '● Has the app' + (u.seen_at ? ' · last used ' + esc(when(u.seen_at)) : '') : '○ Hasn’t added the app yet'}</div>${u.notif ? `<div class="s notif ${u.notif}">${u.notif === 'on' ? '🔔 Notifications on' : '🔕 Notifications off'}</div>` : ''}` : ''}</div>${isWorker(u) ? `<div class="r">${u.rate ? money(u.rate) + '/hr' : '<span class="s">No rate set</span>'}</div>` : ''}${I.chev}</button>`;
  const aides = us.users.filter((u) => u.active && (u.role === 'aide' || (!own && u.role === 'admin' && u.works))), fam = us.users.filter((u) => u.active && u.role !== 'aide'), off = us.users.filter((u) => !u.active && (own || u.role === 'aide'));
  const invites = inv.invites.map((x) => `<div class="item"><span class="avatar" style="background:var(--ink3)">${esc(initials(x.name))}</span><div class="main"><div class="t">${esc(x.name)}</div><div class="s">Invited ${esc(when(x.created))}${x.email ? ' · ' + esc(x.email) : ''}${x.phone ? ' · ' + esc(x.phone) : ''}</div></div><button class="link" data-act="delinvite" data-id="${esc(x.id)}">Cancel</button></div>`).join('');
  const btns = `<div class="row-btns">${own ? '<button class="btn gray" data-act="adduser">Add family</button>' : ''}<button class="btn" data-act="invite">Invite someone</button></div>`;
  return hero('Team.', own ? 'Everyone with a sign-in to this site.' : 'Invite aides and set their pay. They sign up from the link you send.', btns) +
    `<h2 class="sec">Aides</h2>` + (aides.length ? `<div class="card list">${aides.map(row).join('')}</div>` : emptyCard('No aides yet.', 'Tap Invite someone. They get a link to sign up on their phone.')) +
    (invites ? `<h2 class="sec">Invited, not signed up yet</h2><div class="card list">${invites}</div>` : '') +
    (own ? `<h2 class="sec">Family</h2><div class="card list">${fam.map(row).join('')}</div>` : '') +
    (own ? `<h2 class="sec">Email alerts</h2><form class="card" data-form="alerts"><label class="field"><span>Hours and expense submissions go to</span><input name="alert_email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${esc(S.settings.alertEmail || '')}"></label><label class="field"><span>Weekly summaries (Sunday evening) go to</span><input name="summary_email" inputmode="email" placeholder="name@example.com" value="${esc(S.settings.summaryEmail || '')}"></label><label class="field"><span>Copy (CC) on these emails</span><input name="email_cc" inputmode="email" placeholder="name@example.com" value="${esc(S.settings.emailCc || '')}"></label><p class="hint">Separate several addresses with commas.</p>${S.settings.emailReady ? '<p class="hint">Email sending is connected.</p>' : '<p class="hint warn">Email sending isn’t connected yet.</p>'}<p class="err"></p><div class="actions"><button class="btn gray">Save</button><button type="button" class="link" data-act="testemail">Send a test email</button></div></form>` +
    `<h2 class="sec">Site name</h2><form class="card" data-form="title"><label class="field"><span>Who is this care log for?</span><input name="title" maxlength="60" placeholder="Lisina" value="${esc(S.title)}"></label><div class="actions"><button class="btn gray">Save</button></div></form>` : '');
}
const canPickContact = () => 'contacts' in navigator && 'ContactsManager' in window;
async function pickContact() {
  try {
    const [c] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
    if (!c) return;
    const f = $('.sheet form[data-form=invite]');
    if (c.name?.[0]) f.elements.name.value = c.name[0];
    if (c.tel?.[0]) f.elements.phone.value = c.tel[0];
  } catch (e) { toast('Couldn’t open your contacts.'); }
}
function inviteForm() {
  sheet(`<h3>Invite someone</h3><p class="lede">They get a text with a link. Their name is filled in for them, so they just pick a password.</p><form data-form="invite">
  <div class="pills" role="radiogroup" aria-label="Role"><label><input type="radio" name="role" value="aide" checked><span>Aide</span></label><label><input type="radio" name="role" value="admin"><span>Makes the schedule (like Keighly)</span></label><label><input type="radio" name="role" value="helper"><span>Family helper (like Eva): sees the schedule, sends receipts, chats</span></label></div>
  ${canPickContact() ? '<button type="button" class="btn gray wide pickc" data-act="pickcontact">Choose from my contacts</button>' : isIOS() ? '<p class="hint ctip">Tip: tap Name, then <b>AutoFill Contact</b> above the keyboard to pick someone from your contacts.</p>' : ''}
  <label class="field"><span>Name</span><input name="name" maxlength="60" required autocomplete="name"></label>
  <div class="two"><label class="field"><span>Mobile number</span><input name="phone" type="tel" maxlength="30" placeholder="(845) 555-0142" required autocomplete="tel"></label><label class="field"><span>Email (optional)</span><input name="email" type="email" inputmode="email" maxlength="200" autocomplete="off"></label></div>
  <div class="two"><label class="field ratefield"><span>Hourly rate</span><input name="rate" type="number" min="0" step="0.25" inputmode="decimal" placeholder="$0.00"></label><label class="field"><span>Zelle phone or email</span><input name="zelle" maxlength="100" placeholder="Same as mobile?"></label></div>
  <label class="field"><span>Language</span><select name="lang"><option value="en">English</option><option value="ka">Georgian (ქართული)</option><option value="he">Hebrew (עברית)</option></select></label>
  <p class="err" id="err"></p><div class="actions"><button class="btn big wide">Send invite</button></div></form>`);
}
function inviteSent(v, r) {
  const first = v.name.split(' ')[0], href = smsHref(v.phone, r.message || '');
  if (r.texted) { closeSheet(); toast(`Invite texted to ${first}`); refresh(); return; }
  // no texting service: open Messages with the number and invite filled in, one tap to send
  sheet(`<h3>Now tap Send.</h3><p class="lede">Messages opened with ${esc(first)}’s invite ready to go. If it didn’t open, tap below.</p>
  <div class="actions"><a class="btn big wide" href="${esc(href)}">Text ${esc(first)} the invite</a><button class="btn gray" data-act="copy" data-text="${esc(r.link)}">Copy link</button></div>
  <p class="hint">The link works for 14 days.</p>`, { onClose: refresh });
  location.href = href;
}


/* ---------- team chat ---------- */
let chatLast = '';
S.chatTo = []; S.chatPhoto = ''; S.chatMsgs = {}; let chatEd = '';
const chatImg = (id) => (window.__chatImg ? window.__chatImg(id) : '/api/chatphoto/' + encodeURIComponent(id));
// who a message went to, and who has read it (Casey oversees, so he's never counted as a recipient)
function rcptText(m) {
  const rs = S.chatReads || [], ids = m.toIds || [];
  const who = ids.length ? rs.filter((u) => ids.includes(u.id)) : rs.filter((u) => u.id !== m.user_id && u.role !== 'owner' && (u.role !== 'helper' || m.helpers));
  if (!who.length) return '';
  const first = (u) => u.name.split(' ')[0], read = who.filter((u) => u.last_at && u.last_at >= m.at);
  const rd = read.length === who.length ? (who.length > 1 ? 'Read by everyone' : 'Read') : read.length ? 'Read by ' + read.map(first).join(', ') : 'Not read yet';
  return `<span class="${read.length === who.length ? 'all' : ''}">${esc(rd)}</span>`;
}
const showRcpt = (m) => m.user_id === S.me.id || S.me.role === 'owner';
function refreshRcpts() { document.querySelectorAll('.rcpt[data-rid]').forEach((el) => { const m = S.chatMsgs[el.dataset.rid]; if (m) { const h = rcptText(m); if (el.__h !== h) { el.__h = h; el.innerHTML = h; } } }); }
const bubble = (m) => {
  if (m.deleted) { delete S.chatMsgs[m.id]; return ''; }
  const hs = m.helpers && S.me.role !== 'helper' && !(m.to && m.to.length) ? helpers().filter((u) => u.id !== m.user_id).map((u) => u.name.split(' ')[0]) : [];
  const peek = m.toIds && m.toIds.length && m.user_id !== S.me.id && !m.toIds.includes(S.me.id); // Josh/Casey reading a private chat they're not in
  const mine = m.user_id === S.me.id, to = m.to && m.to.length ? `<span class="to">to ${esc(m.to.map((x) => x.split(' ')[0]).join(', '))}${peek ? ' · private' : ''}</span>` : hs.length ? `<span class="to">with ${esc(hs.join(' & '))}</span>` : '';
  const toLbl = m.to && m.to.length ? esc([...new Set(m.to.map((x) => x.split(' ')[0]))].join(', ')) + (peek ? ' <span class="priv">· private</span>' : '') : 'Everyone' + (hs.length ? ' & ' + esc(hs.join(' & ')) : '');
  S.chatMsgs[m.id] = m;
  return `<div class="msg${mine ? ' mine' : ''}${to ? ' direct' : ''}" data-mid="${esc(m.id)}"><div class="who"><span class="wn">${mine ? 'You' : esc(m.name.split(' ')[0])}</span> <span class="arr">→</span> <span class="wto">${toLbl}</span></div><div class="wt">${esc(whenShort(m.at))}${showRcpt(m) ? ` · <span class="rcpt" data-rid="${esc(m.id)}">${rcptText(m)}</span>` : ''}</div>${m.photo ? `<a class="pic" href="${esc(chatImg(m.id))}" target="_blank" rel="noopener"><img src="${esc(chatImg(m.id))}" alt="Photo from ${esc(m.name)}" loading="lazy"></a>` : ''}${m.body ? `<div class="b">${ux(m.body)}</div>` : ''}${rxRow(m)}${m.edited || (mine && !S.viewAs) ? `<div class="at">${[m.edited ? '<span>Edited</span>' : '', mine && !S.viewAs ? `<button type="button" class="link medit" data-act="chatedit" data-id="${esc(m.id)}">Edit</button>` : ''].filter(Boolean).join(' · ')}</div>` : ''}</div>`;
};
const helpers = () => (S.people || []).filter((u) => u.role === 'helper');
// replying goes back to the same thread: if the latest message sent to you was private, the box starts addressed to those people
function chatAutoTo(ms) {
  if (S.chatToManual || S.viewAs) return;
  const me = S.me.id, owners = new Set((S.chatReads || []).filter((u) => u.role === 'owner').map((u) => u.id));
  const last = [...ms].reverse().find((m) => m.user_id !== me && (!(m.toIds && m.toIds.length) || m.toIds.includes(me)));
  if (!last) return;
  const ok = new Set((S.data.chatPeople || []).map((u) => u.id));
  const want = last.toIds && last.toIds.length ? [...new Set([last.user_id, ...last.toIds])].filter((x) => x !== me && !owners.has(x) && (!ok.size || ok.has(x))) : [];
  if (want.join() === S.chatTo.join()) return;
  S.chatTo = want; const c = $('#tochips'); if (c) c.innerHTML = toChips();
}
/* ---------- chat reactions: press and hold (or double-tap) a message ---------- */
const RX = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const rxName = (id) => { if (id === S.me.id) return 'You'; const u = (S.chatReads || []).find((x) => x.id === id) || (S.data.chatPeople || []).find((x) => x.id === id); return u ? u.name.split(' ')[0] : ''; };
const canReact = (m) => !S.viewAs && !(m.toIds && m.toIds.length && m.user_id !== S.me.id && !m.toIds.includes(S.me.id));
function rxRow(m) {
  const rx = m.rx || {}, L = RX.map((e) => ({ e, ids: Object.keys(rx).filter((k) => rx[k] === e) })).filter((x) => x.ids.length);
  if (!L.length) return '';
  return `<div class="rx">${L.map((x) => { const on = x.ids.includes(S.me.id), who = x.ids.length <= 3 ? x.ids.map(rxName).filter(Boolean).join(', ') : x.ids.length; return `<button type="button" class="rxc${on ? ' on' : ''}" data-rxid="${esc(m.id)}" data-rxe="${x.e}"${canReact(m) ? '' : ' disabled'}>${x.e} <span>${esc(String(who))}</span></button>`; }).join('')}</div>`;
}
// delete: your own messages; Casey can delete any
const canDelMsg = (m) => !S.viewAs && (m.user_id === S.me.id || S.me.role === 'owner');
// reply: the box gets addressed to the same people that message was for (Everyone stays Everyone)
function chatReply(m) {
  const me = S.me.id, owners = new Set((S.chatReads || []).filter((u) => u.role === 'owner').map((u) => u.id)), ok = new Set((S.data.chatPeople || []).map((u) => u.id));
  S.chatTo = m.toIds && m.toIds.length ? [...new Set([m.user_id, ...m.toIds])].filter((x) => x !== me && !owners.has(x) && (!ok.size || ok.has(x))) : [];
  S.chatToManual = true;
  const c = $('#tochips'); if (c) c.innerHTML = toChips();
  const ta = $('form.composer textarea'); if (ta) { ta.focus(); ta.scrollIntoView({ block: 'end' }); }
  toast(S.chatTo.length ? 'Replying to ' + S.chatTo.map(rxName).filter(Boolean).join(', ') : 'Replying to everyone');
}
let rxY = 0;
const rxClose = () => { const p = $('#rxpick'); if (p) p.remove(); document.querySelectorAll('.msg.rxsel').forEach((x) => x.classList.remove('rxsel')); };
function rxOpen(el, tap) {
  rxClose(); try { getSelection().removeAllRanges(); } catch (e) { /* nothing selected */ }
  const m = S.chatMsgs[el.dataset.mid]; if (!m) return;
  const react = canReact(m), del = canDelMsg(m), rep = !S.viewAs;
  if (!react && !del && !rep && (tap || !m.body)) return;
  const d = document.createElement('div'); d.id = 'rxpick'; d.className = 'notr';
  const why = S.viewAs ? 'Switch back to Me to react' : 'Private chat · you can’t react';
  d.innerHTML = (react ? '' : `<span class="rxwhy">${why}</span>`) + (react ? RX.map((e) => `<button type="button" class="${(m.rx || {})[S.me.id] === e ? 'on' : ''}" data-rxid="${esc(m.id)}" data-rxe="${e}" aria-label="React ${e}">${e}</button>`).join('') : '') + `<span class="rxtools">${rep ? `<button type="button" class="rxtool" data-rxreply="${esc(m.id)}">Reply</button>` : ''}${m.body ? `<button type="button" class="rxtool" data-rxcopy="${esc(m.id)}">Copy</button>` : ''}${del ? `<button type="button" class="rxtool rxdel" data-rxdel="${esc(m.id)}">Delete</button>` : ''}</span>`;
  document.body.appendChild(d); el.classList.add('rxsel'); rxY = scrollY;
  const tgt = el.querySelector('.b, .pic') || el, b = tgt.getBoundingClientRect(), w = d.offsetWidth, h = d.offsetHeight;
  d.style.left = Math.max(8, Math.min(innerWidth - w - 8, el.classList.contains('mine') ? b.right - w : b.left)) + 'px';
  d.style.top = (b.top - h - 8 > 60 ? b.top - h - 8 : Math.min(innerHeight - h - 8, b.bottom + 8)) + 'px';
  if (navigator.vibrate) try { navigator.vibrate(10); } catch (e) { /* no buzz */ }
}
async function rxSet(id, e) {
  rxClose();
  const m = S.chatMsgs[id]; if (!m || !canReact(m)) return;
  const before = m.rx || {}, rx = { ...before }; if (rx[S.me.id] === e) delete rx[S.me.id]; else rx[S.me.id] = e;
  const draw = (r) => { const nm = { ...S.chatMsgs[id], rx: r }; const el = document.querySelector(`[data-mid="${CSS.escape(id)}"]`); if (el) el.outerHTML = bubble(nm); else S.chatMsgs[id] = nm; };
  draw(rx);
  try { const r = await api('chat/react', 'POST', { id, e }); if (r.rxAt > chatEd) chatEd = r.rxAt; draw(r.rx || rx); } catch (err) { draw(before); toast(err.message || 'Couldn’t add that. Try again.'); }
}
{
  const tg = (e) => e.target.closest && e.target.closest('#chatlog .msg .b, #chatlog .msg .pic');
  let t = null, sx = 0, sy = 0, fired = 0, moved = 0;
  document.addEventListener('touchstart', (e) => { const el = tg(e); if (!el) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; clearTimeout(t); fired = 0; t = setTimeout(() => { t = null; fired = Date.now(); rxOpen(el.closest('.msg')); }, 450); }, { passive: true });
  document.addEventListener('touchmove', (e) => { if (t && (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10)) { clearTimeout(t); t = null; } if (Math.abs(e.touches[0].clientY - sy) > 10) moved = Date.now(); }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (t) { clearTimeout(t); t = null; } else if (fired && Date.now() - fired < 2000 && tg(e)) { fired = 0; e.preventDefault(); return; } // the hold opened the bar: don't also open the photo
  });
  document.addEventListener('touchcancel', () => { clearTimeout(t); t = null; });
  document.addEventListener('contextmenu', (e) => { const el = tg(e); if (el) { e.preventDefault(); rxOpen(el.closest('.msg')); } });
  document.addEventListener('selectstart', (e) => { if (e.target.closest && e.target.closest('#chatlog .msg')) e.preventDefault(); }, true);
  
  document.addEventListener('click', (e) => {
    const rp = e.target.closest && e.target.closest('[data-rxreply]');
    if (rp) { e.preventDefault(); const m = S.chatMsgs[rp.dataset.rxreply]; rxClose(); if (m) chatReply(m); return; }
    const dl = e.target.closest && e.target.closest('[data-rxdel]');
    if (dl) { e.preventDefault(); const id = dl.dataset.rxdel; rxClose(); sheet(`<h3>Delete this message?</h3><p class="lede">It disappears for everyone. This can’t be undone.</p><div class="actions"><button type="button" class="btn danger big wide" data-act="chatdel" data-id="${esc(id)}">Delete</button></div>`); return; }
    const c = e.target.closest && e.target.closest('[data-rxcopy]');
    if (c) { const m = S.chatMsgs[c.dataset.rxcopy]; rxClose(); if (m) { try { navigator.clipboard.writeText(m.body).then(() => toast('Copied'), () => {}); } catch (err) { /* old phone */ } } return; }
    const b = e.target.closest && e.target.closest('[data-rxe]');
    if (b) { e.preventDefault(); rxSet(b.dataset.rxid, b.dataset.rxe); return; }
    const open = !!$('#rxpick');
    if (!(e.target.closest && e.target.closest('#rxpick'))) rxClose();
    // a plain tap on a message's text opens the bar too (tapping translated text still flips it to the original)
    const bb = e.target.closest && e.target.closest('#chatlog .msg .b');
    if (bb && !open && !e.target.closest('.txd') && Date.now() - moved > 400) rxOpen(bb.closest('.msg'), true);
  }, true);
  addEventListener('scroll', () => { if ($('#rxpick') && Math.abs(scrollY - rxY) > 40) rxClose(); }, { passive: true });
}
function toChips() {
  const hs = S.me.role === 'helper' ? [] : helpers();
  S.chatHelpers = false; // no "+ Also Eva" chip: to write to Eva, tap her name
  return toChips0();
}
function toChips0() {
  const rank = (u) => (u.role === 'payer' ? 0 : u.role === 'admin' ? 1 : u.role === 'helper' ? 3 : 2); // Everyone, then Josh and Keighly, then the aides, Eva last
  const people = (S.data.chatPeople || []).filter((u) => u.id !== S.me.id && u.role !== 'owner').sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)); // Casey oversees; nobody writes to him directly
  return `<div class="tochips" role="group" aria-label="Send to"><span class="tl">To</span><button type="button" class="tc${S.chatTo.length ? '' : ' on'}" data-act="chatto" data-id="">Everyone</button>${people.map((u) => `<button type="button" class="tc${S.chatTo.includes(u.id) ? ' on' : ''}" data-act="chatto" data-id="${esc(u.id)}">${esc(u.name.split(' ')[0])}</button>`).join('')}</div>`;
}
// Home: two plain cards, who's next and add a note
function homeNext(next) {
  if (!next) return `<div class="card whonext"><b>Who’s next</b><span>Nobody else is on the schedule yet.</span></div>`;
  const nf = esc(next.name.split(' ')[0]), rd = relDay(next.date), when = rd === 'Today' ? 'Today' : rd === 'Tomorrow' ? 'Tomorrow' : dayName(next.date);
  return `<div class="card whonext"><span class="wl">Who’s next</span><b>${nf}</b><span>${esc(when)} at ${ts(next.t_in)}</span></div>
  <form class="card nextnote" data-form="handoff"><label for="nnbody"><b>Add a note</b><span>${nf} will see it when they come in.</span></label><textarea id="nnbody" name="body" rows="2" maxlength="4000" placeholder="What should ${nf} know?"></textarea>${photoField()}<p class="err" id="err"></p><div class="actions"><button class="btn">Send to ${nf}</button></div></form>`;
}
function nextNoteBox(next) {
  const nf = next ? esc(next.name.split(' ')[0]) : '';
  return next
    ? `<form class="card nextnote" data-form="handoff"><label for="nnbody"><b>Note for ${nf}</b><span>${nf} is on next: ${esc(relDay(next.date) === 'Today' ? 'today' : relDay(next.date) === 'Tomorrow' ? 'tomorrow' : dayName(next.date))} at ${ts(next.t_in)}</span></label><textarea id="nnbody" name="body" rows="2" maxlength="4000" placeholder="What should ${nf} know?"></textarea>${photoField()}<p class="err" id="err"></p><div class="actions"><button class="btn">Send to ${nf}</button></div></form>`
    : `<div class="card nextnote"><b>Note for the next person</b><span>Nobody else is on the schedule yet.</span></div>`;
}
// does this appointment or visit happen while this aide is working? (overnight shifts count into the next morning)
const duringMine = (shifts, date, time) => shifts.some((s) => {
  const ov = over(s);
  if (s.date === date) return !time || (time >= s.t_in && (ov || time < s.t_out));
  return ov && addDays(s.date, 1) === date && (!time || time < s.t_out);
});
// messages from the last 24 hours show; older ones fold away above them (always at least the last 5)
function chatBody(ms) {
  const cut = new Date(Date.now() - 864e5).toISOString();
  let k = ms.findIndex((m) => m.at >= cut); if (k < 0) k = ms.length; k = Math.min(k, Math.max(0, ms.length - 5));
  const old = ms.slice(0, k), recent = ms.slice(k);
  return (old.length ? `<button type="button" class="chatmore" data-act="chatmore">↑ <span>Earlier messages</span> (${old.length})</button><div id="chatold" hidden>${old.map(bubble).join('')}</div>` : '') + recent.map(bubble).join('');
}
// the title on Chat stays pinned just under the top bar
const setBarH = () => { const b = $('header.bar'); if (b) document.documentElement.style.setProperty('--barh', b.getBoundingClientRect().height + 'px'); };
addEventListener('resize', setBarH);
// lines marked fit1 stay on one line: the text shrinks a little until it fits (never below 10px), in any language
function fitOneLine() {
  requestAnimationFrame(() => document.querySelectorAll('.fit1').forEach((el) => {
    el.style.fontSize = ''; let f = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && f > 10) { f -= 0.5; el.style.fontSize = f + 'px'; }
  }));
}
addEventListener('resize', () => fitOneLine());
// after "Earlier messages": a "Back to bottom" pill; at the bottom the earlier messages fold away again
const chatNearBottom = () => innerHeight + scrollY > document.body.scrollHeight - 80;
function chatBackPill() {
  const o = $('#chatold'), open = o && !o.hidden;
  let p = $('#chatback');
  if (!open) { p?.remove(); return; }
  if (!p) { $('#view').insertAdjacentHTML('beforeend', '<button type="button" id="chatback" class="subpill chatback" data-act="chatback" hidden>Back to bottom <span aria-hidden="true">↓</span></button>'); p = $('#chatback'); }
  p.hidden = chatNearBottom();
  const c = $('form.composer'); if (c) p.style.bottom = Math.max(80, innerHeight - c.getBoundingClientRect().top + 12) + 'px'; // just above the message box
}
function chatFold(scroll) {
  const o = $('#chatold'); if (!o || o.hidden) return;
  o.hidden = true; const b = $('.chatmore'); if (b) b.hidden = false; $('#chatback')?.remove(); S.chatAway = false;
  if (scroll) chatToBottom(); else scrollTo(0, document.body.scrollHeight);
}
addEventListener('scroll', () => {
  if (S.chatGlide || S.tab !== 'chat' || !$('#chatold') || $('#chatold').hidden) return;
  if (!chatNearBottom()) S.chatAway = true; else if (S.chatAway) return chatFold(false);
  chatBackPill();
}, { passive: true });
// while the message box (or any text box) has the keyboard up, the tab bar hides so it can't be tapped by mistake
document.addEventListener('focusin', (e) => { if (e.target.matches?.('textarea, input:not([type=checkbox]):not([type=radio]):not([type=file])')) document.documentElement.classList.add('typing'); });
document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!a || !a.matches?.('textarea, input:not([type=checkbox]):not([type=radio]):not([type=file])')) document.documentElement.classList.remove('typing'); }, 120));
// picking who to send to doesn't close the keyboard: the message box keeps focus (only the ✓ / tapping away closes it)
const keepTyping = (e) => { const ta = document.activeElement; if (ta && ta.matches('form.composer textarea') && e.target.closest?.('#tochips .tc')) { e.preventDefault(); S.chatTyping = true; } };
document.addEventListener('mousedown', keepTyping, true); document.addEventListener('pointerdown', keepTyping, true); document.addEventListener('touchstart', (e) => { const ta = document.activeElement; S.chatTyping = !!(ta && ta.matches('form.composer textarea') && e.target.closest?.('#tochips .tc')); }, { capture: true, passive: true });
function chatToBottom() {
  setBarH();
  const go = () => scrollTo(0, document.body.scrollHeight); go(); requestAnimationFrame(go);
  // photos load after the page is drawn: keep the newest message in view while they do
  const t0 = Date.now(); $('#chatlog')?.querySelectorAll('img').forEach((im) => { if (!im.complete) im.addEventListener('load', () => { if (Date.now() - t0 < 4000) go(); }, { once: true }); });
}
async function vChat() {
  const [d, pp] = await Promise.all([api('chat'), api('people')]);
  const noteBox = ''; // the hand-off note lives on Home only
  S.data.chatPeople = pp.people; S.chatReads = d.reads || [];
  chatAutoTo(d.messages);
  chatLast = d.messages.length ? d.messages[d.messages.length - 1].at : '';
  chatEd = d.messages.reduce((a, m) => [a, m.edited || '', m.rxAt || ''].sort().pop(), chatLast);
  markRead();
  setBarH();
  return noteBox + (noteBox ? '<h2 class="sec">Team chat</h2>' : hero('Chat.', '').replace('class="hero"', 'class="hero chathero"')) +
    `<div class="chat card" id="chatlog">${d.messages.length ? chatBody(d.messages) : '<p class="empty" id="chatempty">No messages yet. Say hello to the team.</p>'}</div>
    <form class="composer${S.viewAs ? ' preview' : ''}" data-form="chat">${S.viewAs ? `<p class="hint pvhint">This is how ${esc(S.me.name.split(' ')[0])}’s message box looks. Switch back to Me to write.</p>` : ''}<div id="tochips">${toChips()}</div><div id="chatprev"></div>
    <div class="crow"><button type="button" class="camb" data-act="chatpic" aria-label="Add a photo">${I.camera}</button><textarea name="body" rows="1" maxlength="2000" placeholder="Message" aria-label="Message"${S.viewAs ? ' disabled' : ''}></textarea><button class="btn" aria-label="Send"${S.viewAs ? ' disabled' : ''}>Send</button></div></form>`;
}
function markRead() { if (chatLast && !S.viewAs) api('chat/read', 'POST', { at: chatLast }).then(updateBadge).catch(() => {}); }
async function pollChat() {
  if (document.hidden) return;
  if (S.tab !== 'chat') return updateBadge();
  try {
    const d = await api('chat?after=' + encodeURIComponent(chatLast) + '&ed=' + encodeURIComponent(chatEd)), log = $('#chatlog'); if (!log) return;
    if (d.reads) { S.chatReads = d.reads; refreshRcpts(); }
    if (!d.messages.length) return;
    $('#chatempty')?.remove();
    const near = innerHeight + scrollY > document.body.scrollHeight - 200;
    // edited messages are swapped in place; new ones are added at the bottom
    const fresh = [];
    for (const m of d.messages) {
      if (m.edited > chatEd) chatEd = m.edited;
      if (m.rxAt && m.rxAt > chatEd) chatEd = m.rxAt;
      const old = log.querySelector(`[data-mid="${CSS.escape(m.id)}"]`);
      if (m.deleted) { old?.remove(); continue; }
      if (old) old.outerHTML = bubble(m); else if (!chatLast || m.at > chatLast) fresh.push(m);
      else if (m.edited && m.edited > m.at) { const after = [...log.querySelectorAll('.msg[data-mid]')].find((x) => (S.chatMsgs[x.dataset.mid]?.at || '') > m.at); if (after) after.insertAdjacentHTML('beforebegin', bubble(m)); } // now sent to you too // a reaction on a message too old to be on screen: nothing to show
    }
    if (!fresh.length) return;
    if (!($('form.composer textarea') || {}).value) chatAutoTo(fresh); // a new private message while you're not mid-reply
    log.insertAdjacentHTML('beforeend', fresh.map(bubble).join('')); chatLast = fresh[fresh.length - 1].at; if (chatLast > chatEd) chatEd = chatLast; markRead();
    if (near) scrollTo(0, document.body.scrollHeight);
  } catch (e) { /* try again next tick */ }
}
async function updateBadge() {
  if (!S.me) return;
  try {
    const u = await api('unread');
    document.querySelectorAll('[data-tab=chat]').forEach((b) => { let n = b.querySelector('.badge'); if (!u.count) { n?.remove(); return; } if (!n) { n = document.createElement('span'); n.className = 'badge'; b.appendChild(n); } n.textContent = u.count > 9 ? '9+' : u.count; });
    return u;
  } catch (e) { return null; }
}
async function chatBanner() {
  const u = await updateBadge(); if (!u || !u.count) return '';
  const l = u.latest, prev = l.body ? (l.body.length > 90 ? l.body.slice(0, 90) + '…' : l.body) : 'Sent a photo';
  return uRow(`${u.count > 1 ? u.count + ' new messages' : 'New message'} from ${esc(l.name.split(' ')[0])}${l.direct ? ' to you' : ''}`, ux(prev), 'Open', ' data-go="chat"');
}
setInterval(pollChat, 8000);
const VIEWS = { home: vHelperHome, calendar: vCalendar, chat: vChat, todos: vTodos, shifts: vShifts, hours: vPay, week: vWeek, schedule: schedView, team: vTeam };

/* ---------- sheets ---------- */
/* receipt photos: pick or take, shrink on the phone, then upload */
async function compressPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That photo couldn’t be opened. Try taking it again.')); i.src = url; });
    let w = img.naturalWidth, h = img.naturalHeight; const k = Math.min(1, 1600 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    let q = 0.72, out = c.toDataURL('image/jpeg', q);
    while (out.length > 2300000 && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function pickPhoto(capture, cb) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; if (capture) inp.setAttribute('capture', 'environment');
  inp.style.display = 'none'; document.body.appendChild(inp);
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
    toast('Preparing photo…');
    try { await cb(await compressPhoto(f)); $('#toast').hidden = true; } catch (e) { toast(e.message); }
  });
  inp.click();
}
function setFormPhoto(dataUrl) {
  const d = $('#photoData'); if (!d) return;
  d.value = dataUrl;
  $('#photoEmpty').hidden = !!dataUrl; $('#photoFull').hidden = !dataUrl;
  $('#photoImg').src = dataUrl || '';
  if (dataUrl) { scanReceipt(dataUrl); } else { const m = $('#scanmsg'); if (m) m.textContent = ''; }
}
async function scanReceipt(dataUrl) {
  const msg = $('#scanmsg'), amt = $('input[name=amount]'); if (!msg || !amt) return;
  msg.textContent = 'Reading the receipt…';
  try {
    const r = await api('scan', 'POST', { photo: dataUrl });
    if ($('#photoData')?.value !== dataUrl) return;
    if (r.ok) {
      if (!amt.value) amt.value = r.total.toFixed(2);
      const d = $('input[name=description]'); if (d && !d.value && r.store) d.value = r.store;
      msg.textContent = `Read ${money(r.total)}${r.store ? ' from ' + r.store : ''}. Check it’s right before adding.`;
    } else msg.textContent = r.available ? 'Couldn’t read the total. Please type it in.' : '';
  } catch (e) { msg.textContent = ''; }
  if (!amt.value) amt.focus();
}
const photoButtons = (extra = '') => `<button type="button" class="btn big wide" data-act="${extra ? 'addphoto' : 'pickphoto'}" data-capture="1"${extra}>${I.camera}Take photo</button><button type="button" class="link" data-act="${extra ? 'addphoto' : 'pickphoto'}"${extra}>Choose from photos</button>`;
function expForm(prefill = '', manual = false) {
  const t = today(), sd0 = S.me.role === 'helper' || S.data.wk.open ? [...Array(7)].map((_, i) => addDays(S.week, i)).filter((x) => x <= t || x === S.week) : schedDates(S.data.wk);
  const sd = S.me.role !== 'helper' && S.data.wk.status?.exp_sub && sd0.some((x) => x >= addDays(S.week, 5)) ? sd0.filter((x) => x >= addDays(S.week, 5)) : sd0, def = sd.includes(t) ? t : (sd.filter((x) => x <= t).pop() || sd[0]);
  sheet(`<h3>${manual ? 'Log an expense' : 'Add a receipt'}</h3><p class="lede">${manual ? 'No receipt? Type in what you paid and what it was for.' : 'Pay period ' + weekLabel(S.week)}</p>
  <form data-form="exp"${manual ? ' data-nophoto="1"' : ''}>
    <div class="photo"${manual ? ' hidden' : ''}><div id="photoEmpty" class="photo-empty">${photoButtons()}</div>
      <div id="photoFull" class="photo-full" hidden><img id="photoImg" alt="Receipt preview"><button type="button" class="link" data-act="clearphoto">Retake photo</button></div>
      <input type="hidden" id="photoData"></div>
    <p class="hint scanmsg" id="scanmsg"></p>
    <div class="two"><label class="field"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="$0.00" required></label><label class="field"><span>Day</span><select name="date">${sd.map((x) => `<option value="${x}"${x === def ? ' selected' : ''}>${dayName(x).slice(0, 3)}, ${short(x)}</option>`).join('')}</select></label></div>
    <label class="field"><span>What was it for?</span><input name="description" maxlength="200" placeholder="Prescription pickup" value="${esc(prefill)}"></label>
    <label class="field"><span>Category</span><select name="category">${CATS.map((c) => `<option>${c}</option>`).join('')}</select></label>
    <p class="err" id="err"></p><div class="actions"><button class="btn big wide">Add expense</button></div></form>`);
}
function expView(e) {
  if (!e) return;
  const locked = !!S.data.wk.status.exp_sub, src = '/api/receipt/' + encodeURIComponent(e.id);
  sheet(`<h3>${esc(money(e.amount))}</h3><p class="lede">${ux(e.description)} · ${esc(e.category)} · ${esc(dayName(e.date))}, ${esc(short(e.date))}</p>
  ${e.receipt ? `<a class="receipt-full" href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="Receipt photo"></a>` : `<div class="photo"><div class="photo-empty"><p class="hint warn">No receipt photo yet.</p>${locked ? '' : photoButtons(` data-id="${esc(e.id)}"`)}</div></div>`}
  ${locked ? '' : `<div class="actions">${e.receipt ? `<button class="link" data-act="addphoto" data-capture="1" data-id="${esc(e.id)}">Retake photo</button>` : ''}<button class="btn danger" data-act="delexp" data-id="${esc(e.id)}">Remove expense</button></div>`}`);
}
async function reviewSheet(id) {
  if (S.me.role === 'payer') return simpleReview(id);
  const d = await api('week?user=' + encodeURIComponent(id) + '&week=' + S.week);
  const st = d.status, total = wkHrs(d), mgh = Number(d.mgmt) || 0, extot = d.expenses.reduce((a, e) => a + e.amount, 0), u = d.user, via = viaLabel(u);
  const days = periodDays(d).map((x) => `<tr><td>${dayName(x.date)}${x.part ? `<div class="hint">${x.part === 'pm' ? 'after 12 PM' : 'before 12 PM'}</div>` : ''}</td><td class="m">${short(x.date)}</td><td class="r ${hrsCls(d, x)}">${hrsCls(d, x) === 'hs-sk' ? skHrs(d, x.date) : x.hrs ? fmtH(x.hrs) : 'Not entered'}</td></tr>`).join('') + (u.mgmt ? `<tr><td>Admin hours</td><td class="m">any day</td><td class="r">${mgh ? fmtH(mgh) : '—'}</td></tr>` : '');
  const ex = d.expenses.map((e) => `<tr><td class="tw">${e.receipt ? `<a href="/api/receipt/${encodeURIComponent(e.id)}" target="_blank" rel="noopener"><img class="thumb" src="/api/receipt/${encodeURIComponent(e.id)}" alt="Receipt"></a>` : '<span class="thumb none" title="No receipt">' + I.receipt + '</span>'}</td><td>${ux(e.description)}<div class="hint">${esc(e.category)} · ${short(e.date)}${e.receipt ? '' : ' · <span class="warn">No receipt</span>'}</div></td><td class="r">${money(e.amount)}</td></tr>`).join('');
  const btn = (kind, action, label, cls = 'btn') => `<button class="${cls}" data-act="rev" data-u="${esc(id)}" data-k="${kind}" data-a="${action}">${label}</button>`;
  const hAct = st.hours_ok ? `<span class="chip ok">Approved</span>${btn('hours', 'undo', 'Undo', 'link')}` : st.hours_sub ? `${btn('hours', 'approve', 'Approve hours')}${btn('hours', 'return', 'Send back', 'btn gray')}` : '<span class="hint">Not submitted yet. This is what they’ve entered so far.</span>';
  const eAct = st.exp_ok ? `<span class="chip ok">Reimbursed</span>${btn('exp', 'undo', 'Undo', 'link')}` : st.exp_sub ? `${btn('exp', 'approve', 'Mark as paid back')}${btn('exp', 'return', 'Send back', 'btn gray')}` : (d.expenses.length ? '<span class="hint">Not submitted yet.</span>' : '');
  const bl = d.bill, owed = bl.owed;
  S.data.pay = { id, name: u.name, zelle: u.zelle, owed, hours: bl.hours, wages: bl.wages, expenses: bl.expenses, rate: u.rate, via: u.payVia, mgmt: bl.mgmt };
  const pay = !S.me.canPay ? '' : st.paid_at
    ? `<div class="paybox paid"><div><div class="l">Paid ${via === 'Zelle' ? 'with Zelle' : 'through Sidekick + Zelle'}</div><div class="n">${money(st.paid_amount)}</div><div class="hint">${esc(when(st.paid_at))}${st.paid_by ? ' by ' + esc(st.paid_by.split(' ')[0]) : ''}</div></div><button class="link" data-act="unpay" data-u="${esc(id)}">Undo</button></div>`
    : `<div class="paybox"><div><div class="l">Owed this Friday</div><div class="n">${money(owed)}</div><div class="hint">${esc(billParts(bl))}${!st.hours_sub ? ' · not submitted yet' : ''}</div>${bl.outHrs || bl.outExp ? `<div class="hint">Next week: ${fmtH(bl.outHrs)}${bl.outExp ? ' + ' + money(bl.outExp) + ' expenses' : ''} (${money(bl.outWages + bl.outExp)}) from Friday after 12 PM to Sunday</div>` : ''}</div><button class="btn" data-act="paysheet" ${owed ? '' : 'disabled'}>Pay ${via === 'Zelle' ? 'with Zelle' : 'Sidekick + Zelle'}</button></div>`;
  if (expOnly(u)) return sheet(`<h3>${esc(u.name)}</h3><p class="lede">Pay period ${weekLabel(S.week)}</p>${pay.replace(/<div class="hint">[^<]*<\/div>/, '')}
  <h4>Expenses</h4>${ex ? `<p class="hint">Tap a receipt to open it full size.</p><table class="table">${ex}<tr><td></td><td><b>Total</b></td><td class="r"><b>${money(extot)}</b></td></tr></table>` : '<p class="hint">No expenses this week.</p>'}<div class="actions">${eAct}</div>`, { wide: true, onClose: refresh });
  sheet(`<h3>${esc(u.name)}</h3><p class="lede">Pay period ${weekLabel(S.week)}</p>${pay}
  <div class="stats"><div class="card stat"><div class="l">Hours</div><div class="n">${Math.round((d.bill ? d.bill.hours : total) * 100) / 100}</div></div><div class="card stat"><div class="l">${u.rate ? 'Pay at ' + money(u.rate) + '/hr' : 'Pay (set a rate in Team)'}</div><div class="n">${money((d.bill ? d.bill.hours : total) * u.rate)}</div></div></div>
  <h4>Timecard</h4><p class="hint">Pay period ${esc(periodLabel(S.week))}</p><table class="table">${days}<tr><td><b>Total</b></td><td></td><td class="r"><b>${fmtH(d.bill ? d.bill.hours : total)}</b></td></tr></table><div class="actions">${hAct}</div>${fillIn(d, id)}
  <h4>Expenses</h4>${ex ? `<p class="hint">Tap a receipt to open it full size.</p><table class="table">${ex}<tr><td></td><td><b>Total</b></td><td class="r"><b>${money(extot)}</b></td></tr></table>` : '<p class="hint">No expenses this week.</p>'}<div class="actions">${eAct}</div>`, { wide: true, onClose: refresh });
}
// the pay period a week's Friday pays: last Friday 12 PM to this Friday 12 PM
// hours colors: submitted green, entered but not submitted yellow, scheduled but nothing entered red
const hrsCls = (d, x) => (d.user && d.user.payVia === 'sidekick' ? 'hs-sk' : !x.hrs ? 'hs-miss' : (x.date < S.week ? d.psub : d.status.hours_sub) ? 'hs-ok' : 'hs-wait');
const skHrs = (d, day) => { const mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5), p = (d.pshifts || []).filter((x) => x.date === day).reduce((a, x) => a + (mm(x.t_out) - mm(x.t_in) + (over(x) ? 1440 : 0)) / 60, 0); return p ? fmtH(p) + ' scheduled' : '—'; };
const periodLabel = (w) => `Fri ${short(addDays(w, -3))}, 12 PM – Fri ${short(addDays(w, 4))}, 12 PM`;
const periodDays = (d) => ((d.bill && d.bill.period) || Array.from({ length: 7 }, (_, i) => addDays(S.week, i)).map((date) => ({ date, hrs: d.days[date] || 0 }))).filter((x) => x.date <= today() && (x.hrs || (d.pshifts || []).some((s) => s.date === x.date))); // only past days that matter for this pay period
// hours the aide already logged: greyed out, with Edit to change them anyway
const pxVal = (h, by) => (h ? `<div class="pxval"><span>${fmtH(h)}${by ? `<small class="pxby">by ${esc(by)}</small>` : ''}</span><button type="button" class="btn gray" data-act="pxedit">Edit</button></div>` : '');
// ✓ after picking or editing hours: saves, greys the day out again and shows who changed it
const pxOk = (id) => `<button type="button" class="pxok" data-act="pxok" data-u="${esc(id)}" aria-label="Done" title="Done">✓</button>`;
// Josh or Casey filling in and submitting a week for an aide who forgot
function fillIn(d, id) {
  const st = d.status, u = d.user, paid = !!st.paid_at;
  if (expOnly(u)) return '';
  // greyed rows: hours already logged (green = submitted, yellow = not submitted); open rows: yellow once picked, red while empty
  const first = esc(u.name.split(' ')[0]), mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  // this pay period: last Friday after 12 PM, the weekend, then Monday to this Friday before 12 PM
  const wsh = d.pshifts || [], hrsOn = (day) => (day < S.week ? (d.pdays || {})[day] : d.days[day]);
  const dates = [...new Set([...wsh.map((x) => x.date), ...Object.keys(d.pdays || {}).filter((x) => x > addDays(S.week, -3)), ...Object.keys(d.days).filter((x) => x < addDays(S.week, 4))])].filter((x) => x <= today()).sort(); // no future days
  const rows = dates.map((day) => {
    const sh = wsh.filter((x) => x.date === day), planned = sh.reduce((a, x) => a + (mm(x.t_out) - mm(x.t_in) + (over(x) ? 1440 : 0)) / 60, 0);
    if (u.payVia === 'sidekick') return `<div class="item pxlock"><div class="main"><div class="t">${dayName(day)}, ${short(day)}</div><div class="s">${sh.length ? sh.map((x) => esc(t12(x.t_in)) + '–' + esc(t12(x.t_out) + nextTag(x))).join(', ') : 'Not scheduled'} · Sidekick</div></div><div class="pxval"><span>${sh.length ? fmtH(planned) + ' scheduled' : '—'}</span></div></div>`;
    const done = day < S.week ? d.psub : st.hours_sub, subBy = day < S.week ? (d.who || {}).psubBy : (d.who || {}).subBy;
    const tm = (d.tm || {})[day];
    if (paid && (hrsOn(day) || !sh.length || day < S.week)) return ''; // last Friday to Sunday were paid with it, so those can't roll forward from here // paid: only the scheduled days that never got hours
    const flag = paid ? ' data-paid="1"' : done ? ' data-sub="1"' : '';
    return `<div class="item trow${hrsOn(day) ? ' pxlock ' + (done ? 'px-ok' : 'px-wait') : ''}"><div class="main"><div class="t">${dayName(day)}, ${short(day)}</div><div class="s">${sh.length ? 'Scheduled ' + sh.map((x) => esc(t12(x.t_in)) + '–' + esc(t12(x.t_out) + nextTag(x))).join(', ') : 'Not scheduled'}${hrsOn(day) && done && subBy ? ` · submitted by ${esc(subBy)}` : ''}</div>${tm ? `<div class="s pxworked">Worked ${esc(tRange(tm))}</div>` : ''}${tPair(day, tm, sh, id, hrsOn(day), flag)}</div>${pxVal(hrsOn(day), (d.who || {}).by?.[day])}</div>`;
  }).join('');
  const mv = Number(d.mgmt) || 0;
  const adm = u.mgmt ? `<div class="item${mv ? ' pxlock ' + (st.hours_sub ? 'px-ok' : 'px-wait') : ''}"><div class="main"><div class="t">Admin hours</div><div class="s">Managing and coordinating this week</div></div>${pxVal(mv, (d.who || {}).mgmtBy)}<label class="hrs hsel"><select data-pxhrs="mgmt" data-u="${esc(id)}" aria-label="Admin hours this week"><option value="0"${mv ? '' : ' selected'}>0 hrs</option>${Array.from({ length: 28 }, (_, i) => (i + 1) / 2).map((h) => `<option value="${h}"${h === mv ? ' selected' : ''}>${h} hrs</option>`).join('')}</select></label>${pxOk(id)}</div>` : '';
  if (paid) return rows ? `<h4>Missed days for ${first}</h4><p class="pxwarn">⚠ Scheduled with no hours entered.</p><p class="hint">This week is already paid. Hours added here go into ${first}’s next Friday payment.</p><div class="card list pxcard">${rows}</div>` : '';
  if (!rows && !adm) return '';
  if (st.hours_sub) return `<h4>${first}’s hours</h4><p class="hint">Submitted${(d.who || {}).subBy ? ' by ' + esc(d.who.subBy) : ` by ${first}`}. Hours marked “by” someone were entered for ${first}. Tap Edit on a day to change it.</p><div class="card list pxcard">${rows}${adm}</div>`;
  return `<h4>Fill in for ${first}</h4><p class="pxwarn">⚠ ${first} hasn’t submitted this week.</p><p class="hint">Greyed-out days were logged by ${first}: green is submitted, yellow isn’t yet. Tap Edit to change one. Red days have nothing logged: pick the start and end time, then submit the week. Each change saves right away.</p><div class="card list pxcard">${rows}${adm}</div>
  <div class="actions"><button class="btn big wide" data-act="pxsubmit" data-u="${esc(id)}">Submit ${first}’s week</button></div>`;
}
async function simpleReview(id) {
  const d = await api('week?user=' + encodeURIComponent(id) + '&week=' + S.week);
  const st = d.status, u = d.user, hrs = wkHrs(d), mgh = Number(d.mgmt) || 0, wages = hrs * u.rate, extot = d.expenses.reduce((a, e) => a + e.amount, 0), via = viaLabel(u), vw = via === 'Zelle' ? 'with' : 'through';
  const xo = expOnly(u);
  const sp = d.bill ? { ...splitPay(d.bill.shiftHrs, d.bill.mgmt, u.rate, d.bill.expenses), exp: d.bill.expenses } : {};
  const bl = d.bill, owed = xo ? r2c(extot) : bl.owed;
  S.data.pay = xo ? { id, name: u.name, zelle: u.zelle, owed, hours: 0, wages: 0, expenses: extot, rate: u.rate, via: u.payVia, mgmt: 0 } : { id, name: u.name, zelle: u.zelle, owed, hours: bl.hours, wages: bl.wages, expenses: bl.expenses, rate: u.rate, via: u.payVia, mgmt: bl.mgmt };
  const dayRows = (xo ? '' : `<div class="item"><div class="main"><div class="t">Pay period</div><div class="s">${esc(periodLabel(S.week))}</div></div></div>`) + periodDays(d).map((x) => `<div class="item"><div class="main"><div class="t">${dayName(x.date)}, ${short(x.date)}${x.part ? (x.part === 'pm' ? ' (after 12 PM)' : ' (before 12 PM)') : ''}</div><div class="s ${hrsCls(d, x)}">${hrsCls(d, x) === 'hs-sk' ? skHrs(d, x.date) + ' · through Sidekick' : x.hrs ? `${fmtH(x.hrs)} at ${money(u.rate)}/hr${hrsCls(d, x) === 'hs-wait' ? ' · not submitted' : ''}` : 'Scheduled, no hours entered'}</div></div><div class="r">${x.hrs ? money(x.hrs * u.rate) : ''}</div></div>`).join('') +
    (mgh ? `<div class="item"><div class="main"><div class="t">Admin hours</div><div class="s">${fmtH(mgh)} at ${money(u.rate)}/hr</div></div><div class="r">${money(mgh * u.rate)}</div></div>` : '');
  const expRows = d.expenses.map((e) => `<div class="item">${e.receipt ? `<a href="/api/receipt/${encodeURIComponent(e.id)}" target="_blank" rel="noopener"><img class="thumb" src="/api/receipt/${encodeURIComponent(e.id)}" alt="Receipt"></a>` : `<span class="thumb none">${I.receipt}</span>`}<div class="main"><div class="t">${ux(e.description)}</div><div class="s">Expense · ${short(e.date)}${e.receipt ? '' : ' · <span class="warn">no receipt</span>'}</div></div><div class="r">${money(e.amount)}</div></div>`).join('');
  const submitted = st.hours_sub || st.exp_sub, approved = (!st.hours_sub || st.hours_ok) && (!st.exp_sub || st.exp_ok) && submitted;
  let action;
  if (st.paid_at) action = `<div class="paybox paid"><div><div class="l">Paid ${vw} ${via}</div><div class="n">${money(st.paid_amount)}</div><div class="hint">${esc(when(st.paid_at))}</div></div><button class="link" data-act="unpay" data-u="${esc(id)}">Undo</button></div>`;
  else if (!submitted) action = xo && !d.expenses.length ? '' : xo ? `<p class="hint">${esc(u.name.split(' ')[0])} hasn’t submitted this week yet. This is what’s logged so far.</p>` : '';
  else if (!approved && ((S.data.ov || {}).overlaps || []).some((o) => o.a.id === id || o.b.id === id)) action = `<p class="pxwarn">⚠ ${esc(u.name.split(' ')[0])}’s hours overlap with someone else’s. Keighly has to fix them before this week can be approved or paid.</p>`;
  else if (!approved) action = `<div class="actions"><button class="btn big wide" data-act="approveall" data-u="${esc(id)}">Approve the week</button><button class="btn gray" data-act="returnall" data-u="${esc(id)}">Send back for changes</button></div>`;
  // the Zelle pay button is always there for Josh once something is owed (paying also approves the week)
  if (!st.paid_at && owed && !(submitted && approved)) action += `<div class="actions"><button class="btn big wide" data-act="paysheet">Pay ${money(owed)} ${vw} ${via}</button></div>`;
  else action = `<div class="actions"><span class="chip ok">Approved</span><button class="btn big wide" data-act="paysheet" ${owed ? '' : 'disabled'}>Pay ${money(owed)} ${vw} ${via}</button></div>`;
  if (!xo) action = fillIn(d, id) + action;
  sheet(`<h3>${esc(u.name)}</h3><p class="lede">Pay period ${weekLabel(S.week)}</p>
  <div class="paybox"><div><div class="l">${xo ? 'Expenses to pay back' : 'Owed this Friday'}</div><div class="n">${money(owed)}</div>${xo ? '' : `<div class="hint">${esc(billParts(bl))}</div>${bl.outHrs || bl.outExp ? `<div class="hint">Carries over to next week: ${fmtH(bl.outHrs)}${bl.outExp ? ' + ' + money(bl.outExp) + ' expenses' : ''} (${money(bl.outWages + bl.outExp)})</div>` : ''}`}</div></div>
  ${!xo && bl.inExp ? `<div class="card list"><div class="item"><div class="main"><div class="t">Weekend expenses from last week</div><div class="s">Friday after 12 PM to Sunday</div></div><div class="r">${money(bl.inExp)}</div></div></div>` : ''}
  ${(xo ? expRows : dayRows || expRows) ? `<div class="card list">${xo ? '' : dayRows}${expRows}</div>` : `<p class="hint">${xo ? 'No expenses this week.' : 'Nothing logged this week.'}</p>`}${expRows ? '<p class="hint">Tap a receipt to see it full size.</p>' : ''}
  ${action}`, { wide: true, onClose: refresh });
}
// Josh pays from Chase: copy the amount, then open the Chase app (Zelle lives inside it; no app can pre-fill a Zelle payment)
const chaseBtn = (amt) => `<div class="actions"><button class="btn big wide" data-act="chasepay" data-amt="${amt.toFixed(2)}">Copy ${money(amt)} and open Chase</button><span class="hint">In Chase, tap Pay &amp; transfer → Send | Zelle®, pick the person and paste the amount. (Opens Chase through the “Pay with Chase” shortcut on this iPhone.)</span></div>`;
// pay hours added after a week was already paid, right now (otherwise they go into next Friday's pay)
function lateSheet(u, mins) {
  const p = S.data.pay, amt = r2c(mins / 60 * p.rate), first = esc(p.name.split(' ')[0]);
  const row = (label, value, copy) => `<div class="item"><div class="main"><div class="s">${label}</div><div class="t">${esc(value)}</div></div>${copy ? `<button class="btn gray" data-act="copy" data-text="${esc(copy)}">Copy</button>` : ''}</div>`;
  sheet(`<h3>Pay ${first} for the added hours</h3><p class="lede">Send ${money(amt)} with Zelle, then come back and tap Mark as paid. If you don’t, it goes into ${first}’s next Friday payment.</p>${chaseBtn(amt)}
  <div class="card list">${p.zelle ? row('Send to', p.zelle, p.zelle) : `<div class="item"><div class="main"><div class="s">Send to</div><div class="t warn">No Zelle info yet</div></div></div>`}${row('Amount', money(amt), amt.toFixed(2))}</div>
  <p class="hint">${fmtH(mins / 60)} at ${money(p.rate)}/hr.</p><div class="actions"><button class="btn big wide" data-act="paylate" data-u="${esc(u)}" data-h="${mins / 60}">I sent it, mark as paid</button></div>`, { onClose: refresh });
}
function paySheet() {
  const p = S.data.pay, memo = `Lisina care, ${weekLabel(S.week)}`;
  const row = (label, value, copy) => `<div class="item"><div class="main"><div class="s">${label}</div><div class="t">${esc(value)}</div></div>${copy ? `<button class="btn gray" data-act="copy" data-text="${esc(copy)}">Copy</button>` : ''}</div>`;
  if (false) { // (old two-part Sidekick + Zelle sheet; Keighly's shifts aren't paid by Josh any more) Keighly: shifts through Sidekick (the service she works through), admin hours + expenses with Zelle
    const first = esc(p.name.split(' ')[0]), sp = splitPay(p.hours - p.mgmt, p.mgmt, p.rate, p.expenses);
    return sheet(`<h3>Pay ${first}</h3><p class="lede">${first}’s pay is split in two. Send each part, then come back and tap Mark as paid.</p>
  <h4>1. Shift hours through Sidekick</h4><div class="card list">${sp.sk ? row(`Shift hours (${fmtH(p.hours - p.mgmt)} at ${money(p.rate)}/hr)`, money(sp.sk), sp.sk.toFixed(2)) : `<div class="item"><div class="main"><div class="t">No shift hours this week</div><div class="s">Nothing to send through Sidekick.</div></div></div>`}</div>
  <h4>2. Admin hours${p.expenses ? ' and expenses' : ''} with Zelle</h4>${sp.zl ? chaseBtn(sp.zl) : ''}<div class="card list">${sp.zl ? (p.zelle ? row('Send to', p.zelle, p.zelle) : `<div class="item"><div class="main"><div class="s">Send to</div><div class="t warn">No Zelle info yet</div><div class="s">Add ${first}’s Zelle phone or email on the Team tab.</div></div></div>`) + row(`Amount (${p.mgmt ? fmtH(p.mgmt) + ' admin' : 'no admin hours'}${p.expenses ? ' + ' + money(p.expenses) + ' expenses' : ''})`, money(sp.zl), sp.zl.toFixed(2)) + row('Memo', memo, memo) : `<div class="item"><div class="main"><div class="t">No admin hours this week</div><div class="s">Nothing to send with Zelle.</div></div></div>`}</div>
  <p class="hint">Total for the week: ${money(p.owed)}.</p>
  <div class="actions"><button class="btn big wide" data-act="markpaid">I sent both, mark as paid</button></div>`, { onClose: refresh });
  }
  sheet(`<h3>Pay ${esc(p.name.split(' ')[0])} with Zelle</h3><p class="lede">Copy these into Zelle in your bank’s app, send it, then come back and tap Mark as paid.</p>
  ${chaseBtn(p.owed)}
  <div class="card list">${p.zelle ? row('Send to', p.zelle, p.zelle) : `<div class="item"><div class="main"><div class="s">Send to</div><div class="t warn">No Zelle info yet</div><div class="s">Add ${esc(p.name.split(' ')[0])}’s Zelle phone or email on the Team tab.</div></div></div>`}${row('Amount', money(p.owed), p.owed.toFixed(2))}${row('Memo', memo, memo)}</div>
  <p class="hint">${fmtH(p.hours)} at ${money(p.rate)}/hr = ${money(p.wages)}${p.expenses ? ', plus ' + money(p.expenses) + ' in expenses' : ''}.</p>
  <div class="actions"><button class="btn big wide" data-act="markpaid">I sent it, mark as paid</button></div>`, { onClose: refresh });
}
function userForm(u) {
  if (!u) {
    sheet(`<h3>Add family</h3><p class="lede">For Keighly, Josh or anyone helping run things. They sign in with this username and password and can change the password later.</p><form data-form="newuser">
    <label class="field"><span>Name</span><input name="name" maxlength="60" required autocomplete="off"></label>
    <div class="two"><label class="field"><span>Username</span><input name="username" maxlength="40" autocapitalize="words" spellcheck="false" autocomplete="off" placeholder="Same as their name"></label><label class="field"><span>Temporary password</span><input name="password" value="${genPassword()}" minlength="8" required autocomplete="off"></label></div>
    <label class="field"><span>Phone (optional)</span><input name="phone" type="tel" maxlength="30"></label>
    <label class="field"><span>Role</span><select name="role"><option value="admin">Admin — makes the schedule, to-dos and visits</option><option value="payer">Approvals and payments — invites aides, approves and pays</option></select></label>
    <label class="check"><input type="checkbox" name="works" value="1"><span>Also works shifts (logs hours and gets paid)</span></label>
    <div class="two"><label class="field"><span>Hourly rate (if they work)</span><input name="rate" type="number" min="0" step="0.25" inputmode="decimal" placeholder="$0.00"></label><label class="field"><span>Zelle (if they work)</span><input name="zelle" maxlength="100"></label></div>
    <p class="err" id="err"></p><div class="actions"><button class="btn">Add</button></div></form>`);
    return;
  }
  const self = u.id === S.me.id;
  sheet(`<h3>${esc(u.name)}</h3><p class="lede">${esc(ROLE_LABEL[u.role] || '')} · signs in as <b>${esc(u.username)}</b></p>${!self && (u.phone || u.email) ? `<a class="btn gray wide savec" href="/api/vcard/${esc(u.id)}">Save ${esc(u.name.split(' ')[0])} to my contacts</a>` : ''}<form data-form="edituser" data-id="${esc(u.id)}">
  <label class="field"><span>Name</span><input name="name" maxlength="60" value="${esc(u.name)}" required></label>
  <div class="two"><label class="field"><span>Phone</span><input name="phone" type="tel" maxlength="30" value="${esc(u.phone)}"></label>${isWorker(u) ? `<label class="field"><span>Hourly rate</span><input name="rate" type="number" min="0" step="0.25" inputmode="decimal" value="${u.rate || ''}" placeholder="$0.00"></label>` : ''}</div>
  ${isWorker(u) ? `<div class="two"><label class="field"><span>Shift hours paid through</span><select name="payVia"><option value="zelle"${u.payVia === 'sidekick' ? '' : ' selected'}>Zelle</option><option value="sidekick"${u.payVia === 'sidekick' ? ' selected' : ''}>Sidekick</option></select></label><label class="field"><span>Zelle phone or email</span><input name="zelle" maxlength="100" value="${esc(u.zelle)}" placeholder="(845) 555-0142"></label></div>` : ''}
  ${S.me.isOwner && u.role !== 'aide' ? `<label class="check"><input type="checkbox" name="works" value="1"${u.works ? ' checked' : ''}><span>Also works shifts (logs hours and gets paid)</span></label>` : ''}
  ${S.me.isOwner && u.role !== 'owner' && u.role !== 'aide' ? `<label class="field"><span>Role</span><select name="role">${['admin', 'payer', 'helper'].map((r) => `<option value="${r}"${u.role === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></label>` : ''}
  ${self ? '' : `<label class="field"><span>New password (leave blank to keep theirs)</span><input name="password" minlength="8" autocomplete="off" placeholder="Reset password"></label>`}
  <p class="err" id="err"></p><div class="actions"><button class="btn">Save</button>${self ? '' : u.active ? `<button type="button" class="btn danger" data-act="deactivate" data-id="${esc(u.id)}">Remove access</button>` : `<button type="button" class="btn gray" data-act="reactivate" data-id="${esc(u.id)}">Restore access</button>`}</div></form>`);
}
function credsSheet(u, pw) {
  const site = location.origin;
  const msg = `Here’s your sign-in for the care log:\n${site}\nUsername: ${u.username}\nPassword: ${pw}`;
  sheet(`<h3>${esc(u.name)} is set up.</h3><p class="lede">Send them these details. They can change the password from their account menu.</p>
  <div class="creds"><b>Website</b> ${esc(site)}<br><b>Username</b> ${esc(u.username)}<br><b>Password</b> ${esc(pw)}</div>
  <div class="actions"><button class="btn" data-act="copy" data-text="${esc(msg)}">Copy details</button><button class="btn gray" data-act="close">Done</button></div>`, { onClose: refresh });
}
function accountSheet() {
  sheet(`<h3>${esc(S.me.name)}</h3><p class="lede">Signed in as ${esc(S.me.username)}</p>
  <form data-form="password" class="card" style="padding:22px 20px"><h4 style="margin-top:0">Change password</h4>
  <label class="field"><span>Current password</span><input type="password" name="current" autocomplete="current-password" required></label>
  <label class="field"><span>New password</span><input type="password" name="next" autocomplete="new-password" minlength="8" required></label>
  <p class="err" id="err"></p><button class="btn gray">Update password</button></form>
  <div class="actions"><button class="btn gray" data-act="guide">How the app works</button><button class="btn danger" data-act="logout">Sign out</button></div>`);
}

/* ---------- actions ---------- */
const findIn = (arr, id) => (arr || []).find((x) => x.id === id);
const A = {
  close: closeSheet,
  reload: () => location.reload(),
  account: accountSheet,
  logout: async () => { await api('logout', 'POST'); S.me = null; closeSheet(); history.replaceState(null, '', location.pathname); showLogin(); },
  wprev: () => { S.week = addDays(S.week, -7); go(S.tab, true); },
  wnext: () => { S.week = addDays(S.week, 7); go(S.tab, true); },
  wnow: () => { S.week = nowWeek(); go(S.tab, true); },
  submitweek: async () => { document.activeElement?.blur?.(); await hoursSaving; if (!(await hoursCheck())) return; const d = await api('week?week=' + S.week), st = d.status; if (!st.hours_sub && perHrs(d) > 0) await api('submit', 'POST', { week: S.week, kind: 'hours', on: true, note: S.olNote || '' }); if (!st.exp_sub && d.expenses.length) await api('submit', 'POST', { week: S.week, kind: 'exp', on: true }); toast('Your week is sent to Josh'); refresh(); },
  submit: async (b) => { document.activeElement?.blur?.(); await hoursSaving; if (b.dataset.k === 'hours' && !(await hoursCheck())) return; await api('submit', 'POST', { week: S.week, kind: b.dataset.k, on: true, note: b.dataset.k === 'hours' ? S.olNote || '' : '' }); toast(b.dataset.k === 'hours' ? 'Hours sent to the family' : 'Expenses sent to the family'); refresh(); },
  clrhrs: (b) => { const pr = b.closest('.tpair'); if (!pr) return; pr.querySelectorAll('select').forEach((x) => (x.value = '')); clearTimes(pr); },
  editweek: async () => { const st = (await api('week?week=' + S.week)).status;
    if (st.hours_sub && !st.hours_ok) await api('submit', 'POST', { week: S.week, kind: 'hours', on: false });
    if (st.exp_sub && !st.exp_ok) await api('submit', 'POST', { week: S.week, kind: 'exp', on: false });
    toast('You can make changes now. Submit again when you’re done.'); refresh(); },
  unsubmit: async (b) => { await api('submit', 'POST', { week: S.week, kind: b.dataset.k, on: false }); refresh(); },
  addexp: () => expForm(''),
  addexpmanual: () => expForm('', true),
  viewexp: (b) => expView(findIn(S.data.wk.expenses, b.dataset.id)),
  addphoto: (b) => pickPhoto(b.dataset.capture === '1', async (dataUrl) => { await api('receipt', 'POST', { expense_id: b.dataset.id, photo: dataUrl }); closeSheet(); toast('Receipt added'); refresh(); }),
  pickphoto: (b) => pickPhoto(b.dataset.capture === '1', (dataUrl) => setFormPhoto(dataUrl)),
  clearphoto: () => setFormPhoto(''),
  testemail: async () => { await api('testemail', 'POST'); toast('Test email sent. Check your inbox.'); },
  delexp: async (b) => { await api('expenses/' + encodeURIComponent(b.dataset.id), 'DELETE'); closeSheet(); toast('Expense removed'); refresh(); },
  _np: null,
  review: (b) => reviewSheet(b.dataset.id).catch((e) => toast(e.message)),
  pxok: async (b) => { // ✓ saves every day being edited (not just this one), then greys them all out
    b.disabled = true; const u = b.dataset.u;
    await Promise.all([...(S.pxSaves || [])]);
    const sels = [...(b.closest('.pxcard') || document).querySelectorAll('.item:not(.pxlock) select[data-pxhrs="mgmt"]')].filter((s) => s.value !== '' && s.value !== '0');
    try { await Promise.all(sels.map((s) => (s.dataset.pxhrs === 'mgmt' ? api('mgmt', 'PUT', { user_id: u, week: S.week, hrs: Number(s.value) || 0 }) : api('hours', 'PUT', { user_id: u, date: s.dataset.pxhrs, hrs: s.value })))); if (sels.length > 1) toast(`Saved ${sels.length} days`); }
    catch (e) { toast(e.message); }
    reviewSheet(u).catch((e) => toast(e.message));
  },
  pxedit: (b) => { const r = b.closest('.item'); r.classList.remove('pxlock'); r.querySelector('select')?.focus(); },
  olfix: (b) => olFix(Number(b.dataset.i)).catch((e) => toast(e.message)),
  pxsubmit: async (b) => {
    const u = b.dataset.u, d = await api('week?user=' + encodeURIComponent(u) + '&week=' + S.week);
    if (!wkHrs(d)) return toast('Enter their hours first.');
    const nm = d.user.name.split(' ')[0], hrsOn = (day) => (day < S.week ? (d.pdays || {})[day] : d.days[day]);
    const miss = [...new Set((d.pshifts || []).filter((x) => x.date < today() && !hrsOn(x.date)).map((x) => x.date))].sort();
    if (miss.length) {
      const a = await askSheet(`<h3>${miss.length > 1 ? miss.length + ' scheduled days have' : 'A scheduled day has'} no hours</h3><div class="card list">${miss.map((x) => { const sh = d.pshifts.filter((y) => y.date === x); return `<div class="item"><div class="main"><div class="t">${esc(dayName(x))}, ${esc(short(x))}</div><div class="s">Scheduled ${sh.map((y) => esc(t12(y.t_in)) + '–' + esc(t12(y.t_out) + nextTag(y))).join(', ')}</div></div></div>`; }).join('')}</div><p class="lede">${esc(nm)} was scheduled but nothing is entered. Go back and fill ${miss.length > 1 ? 'them' : 'it'} in, or submit without ${miss.length > 1 ? 'those days' : 'that day'}.</p>`, [['back', 'Go back and fill in'], ['go', 'Submit without it']]);
      if (a !== 'go') return reviewSheet(u).catch((e) => toast(e.message));
    }
    b.disabled = true;
    try {
      await api('submit', 'POST', { kind: 'hours', week: S.week, user_id: u, on: 1 });
      if (d.expenses.length && !d.status.exp_sub) await api('submit', 'POST', { kind: 'exp', week: S.week, user_id: u, on: 1 });
      toast('Submitted'); reviewSheet(u);
    } catch (e) { b.disabled = false; toast(e.message); }
  },
  chase: (b) => { S.week = mondayOf(b.dataset.date); go(S.tab, true).then(() => reviewSheet(b.dataset.id)).catch((e) => toast(e.message)); },
  rev: async (b) => { await api('review', 'POST', { user_id: b.dataset.u, week: S.week, kind: b.dataset.k, action: b.dataset.a }); await reviewSheet(b.dataset.u); toast(b.dataset.a === 'approve' ? 'Done' : b.dataset.a === 'return' ? 'Sent back so they can make changes' : 'Undone'); },
  addtodo: async () => { if (!S.data.users) S.data.users = (await api('users')).users; todoForm(); },
  setlang: async (b) => { const l = ['ka', 'he'].includes(b.dataset.v) ? b.dataset.v : 'en'; if (!S.viewAs) lsSet('cl_lang', l); if (!S.me) { location.reload(); return; } if (!S.viewAs) await api('lang', 'POST', { lang: l }); S.me.lang = l; setDir(); closeSheet(); if (S.gate) { renderGate(); return; } shell(); await go(S.tab); if (S.tourI != null) showGuide(S.tourI); },
  planw: (b) => { S.planW = addDays(S.planW || fridayOf(today()), Number(b.dataset.n)); S.planExtra = {}; go('schedule'); },
  schedsubmit: async () => {
    const gaps = await weekGaps(S.planW);
    if (!gaps.length) return A.schedsubmitgo();
    sheet(`<h3>${uiTr('There are gaps in this week')}</h3><p class="lede">${uiTr('Nobody is scheduled at these times:')}</p>
    <div class="card list gaplist">${gaps.map((g) => `<div class="item"><div class="main"><div class="t">${esc(g.day)}</div><div class="s">${esc(g.time)}</div></div></div>`).join('')}</div>
    <div class="actions"><button class="btn" data-act="close">${uiTr('Go back and fix')}</button><button class="btn gray" data-act="schedsubmitgo">${uiTr('Submit anyway')}</button></div>`);
  },
  schedsubmitgo: async () => { closeSheet(); const r = await api('schedstatus', 'POST', { week: S.planW, submitted: true }); textSheet({ ...r, message: '' }); refresh(); },
  schedreopen: async () => { await api('schedstatus', 'POST', { week: S.planW, submitted: false }); toast('You can change the schedule now'); refresh(); },
  planrepeat: (b) => {
    const x = findIn(S.data.shifts, b.dataset.id); if (!x) return;
    const nm = (x.name || nameOf(x.user_id)).split(' ')[0], day = dayName(x.date);
    sheet(`<h3>Repeat ${esc(nm)}’s shift</h3><p class="lede">${esc(day)}, ${esc(ts(x.t_in))}–${esc(ts(x.t_out) + nextTag(x))}${over(x) && !nextTag(x) ? ' (overnight)' : ''}</p>
      <form data-form="repeat" data-id="${esc(x.id)}"><label class="field"><span>Repeat</span><select name="every">${x.series ? '<option value="">Repeating now</option>' : ''}<option value="7">Every week</option><option value="14">Every other week</option></select></label>
      <p class="hint">It repeats on ${esc(day)}s for the next 6 months. Weeks that already have it are skipped, and you can still change or remove any one day.</p>
      <div class="actions"><button class="btn big wide">Repeat</button>${x.series ? `<button type="button" class="btn gray" data-act="planstop" data-id="${esc(x.id)}">Stop repeating</button>` : ''}</div></form>`);
  },
  planstop: async (b) => { const r = await api('shifts/' + encodeURIComponent(b.dataset.id) + '?future=1', 'DELETE'); closeSheet(); toast(r.removed ? `Removed ${r.removed} later shift${r.removed > 1 ? 's' : ''}` : 'Stopped'); refresh(); },
  gatebar: () => { S.barTop = !S.barTop; renderGate(); scrollTo(0, S.barTop ? 0 : document.body.scrollHeight); },
  gatecopy: async (b) => { try { await navigator.clipboard.writeText(location.href); b.textContent = 'Copied. Now open Safari and paste it.'; } catch (e) { b.textContent = location.href; } },
  planadd: (b) => { S.planExtra[b.dataset.date] = true; refresh(); },
  addvisit: (b) => visitForm(b.dataset.name || 'Ken'),
  addevent: () => eventForm(),
  editevent: (b) => { const e = findEv(b.dataset.id); if (e) eventView(e); },
  eventedit: (b) => { const e = findEv(b.dataset.id); if (e) eventForm(e); },
  delevent: async (b) => { await api('events/' + encodeURIComponent(b.dataset.id), 'DELETE'); closeSheet(); toast('Removed from her schedule'); refresh(); },
  yearly: () => { const y = new Date().getFullYear(); sheet(`<h3>Year-end summary</h3><p class="lede">Each worker’s hours and wages for the year, with expense reimbursements kept separate because they aren’t wages. Ready to send to the accountant.</p><form data-form="yearly"><label class="field"><span>Year</span><select name="year">${[y, y - 1].map((x) => `<option>${x}</option>`).join('')}</select></label><p class="err" id="err"></p><div class="actions"><button class="btn">Email it to ${esc(S.settings.summaryEmail || 'joshsimonsays5@gmail.com')}</button><a class="btn gray" id="ycsv" href="/api/yearlycsv?year=${y}" download>Download spreadsheet</a></div></form><p class="hint">It’s also emailed automatically every January for the year before.</p>`); $('select[name=year]').addEventListener('change', (e) => { $('#ycsv').href = '/api/yearlycsv?year=' + e.target.value; }); },
  chathelpers: () => { S.chatHelpers = !S.chatHelpers; $('#tochips').innerHTML = toChips(); },
  chatto: (b) => { S.chatToManual = true; const id = b.dataset.id; if (!id) S.chatTo = []; else S.chatTo = S.chatTo.includes(id) ? S.chatTo.filter((x) => x !== id) : [...S.chatTo, id]; $('#tochips').innerHTML = toChips(); if (S.chatTyping) $('form.composer textarea')?.focus(); S.chatTyping = false; },
  chatpic: () => pickPhoto(false, (d) => { S.chatPhoto = d; $('#chatprev').innerHTML = `<div class="cprev"><img src="${d}" alt="Photo to send"><button type="button" class="link" data-act="chatunpic">Remove</button></div>`; }),
  chatunpic: () => { S.chatPhoto = ''; $('#chatprev').innerHTML = ''; },
  summary: async () => { const r = await api('summary', 'POST', { week: S.week }); toast('Summary for ' + weekLabel(S.week) + ' sent to ' + r.to); },
  guide: () => showGuide(),
  install: () => install(),
  pickcontact: () => pickContact(),
  chatedit: (b) => {
    const m = S.chatMsgs[b.dataset.id]; if (!m) return;
    const rank = (u) => (u.role === 'payer' ? 0 : u.role === 'admin' ? 1 : u.role === 'helper' ? 3 : 2), tos = m.toIds || [];
    const people = (S.data.chatPeople || []).filter((u) => u.id !== S.me.id && u.role !== 'owner').sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const chips = `<div class="field"><span>Send to</span><div class="tochips edto" role="group" aria-label="Send to"><button type="button" class="tc${tos.length ? '' : ' on'}" data-act="edto" data-id="">Everyone</button>${people.map((u) => `<button type="button" class="tc${tos.includes(u.id) ? ' on' : ''}" data-act="edto" data-id="${esc(u.id)}">${esc(u.name.split(' ')[0])}</button>`).join('')}</div></div>`;
    sheet(`<h3>Edit message</h3><form data-form="chatedit" data-id="${esc(m.id)}">${m.body || !m.photo ? `<label class="field"><span>Message</span><textarea name="body" rows="4" maxlength="2000">${esc(m.body || '')}</textarea></label>` : ''}${S.data.chatPeople ? chips : ''}<p class="err" id="err"></p><div class="actions"><button class="btn big wide">Save</button></div></form>`);
    const ta = $('.sheet textarea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  },
  // Edit message: change who it goes to (tap names; Everyone clears them)
  edto: (b) => { const g = b.closest('.edto'), all = g.querySelector('[data-id=""]'); if (!b.dataset.id) { g.querySelectorAll('.tc').forEach((x) => x.classList.toggle('on', x === b)); return; } b.classList.toggle('on'); all.classList.toggle('on', !g.querySelector('.tc.on[data-id]:not([data-id=""])')); },
  pushon: () => pushOn(),
  nagon: () => { nagClose(); pushOn(); },
  nagx: () => nagClose(),
  pushlater: () => { lsSet('cl_nopush', Date.now()); refresh(); },
  paynoteok: () => { lsSet('cl_paynote1', '1'); $('.paynote')?.remove(); },
  schedmode: (b) => { S.schedMode = b.dataset.v; refresh(); },
  ggo: (b) => { if (schedModeNow() === 'day') S.gridD = addDays(S.gridD || today(), +b.dataset.n); else S.gridW = addDays(S.gridW || weekStart(), +b.dataset.n); refresh(); },
  hoursmode: (b) => { S.hoursMode = b.dataset.v; refresh(); },
  gopen: (b) => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'event') { const e = findEv(id); return e && eventView(e); }
    if (k === 'visit') return A.editvisit(b);
    const x = findIn(S.data.gridShifts || [], id); if (!x) return;
    sheet(`<h3><span class="dot" style="background:${colorOf(x.user_id)};display:inline-block;margin-right:8px"></span>${esc(x.name || nameOf(x.user_id))}</h3><p class="lede">${esc(dayName(x.date))}, ${esc(MON[parse(x.date).getMonth()])} ${parse(x.date).getDate()} · ${esc(t12(x.t_in))}–${esc(t12(x.t_out) + nextTag(x))}${x.note ? '<br>' + ux(x.note) : ''}</p>${missLine(x)}${S.me.canSchedule ? `<div class="actions"><button class="btn big wide" data-act="mweek" data-date="${x.date}">Edit this week</button></div>` : ''}`);
  },
  mgo: (b) => { S.monthOf = b.dataset.m; refresh(); },
  mday: (b) => monthDay(b.dataset.date),
  mweek: (b) => { closeSheet(); S.planW = fridayOf(b.dataset.date); S.schedMode = 'week'; refresh(); },
  gateadd: () => gateAdd(),
  pview: async (b) => { S.viewAs = b.dataset.id || ''; const m = await api('me'); S.me = m.user; if (S.viewAs) S.me.lang = 'en'; setSettings(m); S.data = {}; S.week = curWeek(); setDir(); shell(); go(''); scrollTo(0, 0); },
  noinstall: () => { lsSet('cl_noinstall', String(Date.now())); $('.installbar')?.remove(); },
  chatmore: (b) => { const o = $('#chatold'); if (!o) return; const h0 = document.body.scrollHeight, y0 = scrollY; o.hidden = false; b.hidden = true; S.chatAway = false; scrollTo(0, y0 + document.body.scrollHeight - h0); chatBackPill(); },
  chatback: async () => { S.chatGlide = true; $('#chatback')?.remove(); await Promise.race([glide(document.body.scrollHeight), wait(1600)]); S.chatGlide = false; chatFold(false); }, // glides down, then the earlier messages fold away
  gnext: (b) => showGuide(+b.dataset.i),
  gpush: async (b) => { await pushOn(true); showGuide(+b.dataset.i); },
  handoff: () => { S.notePhoto = ''; handoffForm().catch((e) => toast(e.message)); },
  notepic: () => pickPhoto(false, (d) => { S.notePhoto = d; const p = $('#nprev'); if (p) p.innerHTML = `<div class="cprev"><img src="${d}" alt="Photo to add"><button type="button" class="link" data-act="noteunpic">Remove</button></div>`; }),
  noteunpic: () => { S.notePhoto = ''; const p = $('#nprev'); if (p) p.innerHTML = ''; },
  seenhandoff: async (b) => { await api('notes/' + encodeURIComponent(b.dataset.id) + '/seen', 'POST'); refresh(); },
  paysheet: () => paySheet(),
  gift: (b) => giftSheet(b.dataset.id),
  giftedit: (b) => giftSheet(b.dataset.id, true),
  giftsent: async (b) => { await api('gifts/sent', 'POST', { user_id: b.dataset.id }); toast('Gift marked as sent'); await giftReload(b.dataset.id); },
  giftundo: async (b) => { await api('gifts/undo', 'POST', { user_id: b.dataset.id }); await giftReload(b.dataset.id); },
  giftdel: async (b) => { await api('gifts', 'POST', { user_id: b.dataset.id, remove: true }); toast('Gift removed'); closeSheet(); },
  approveall: async (b) => { const u = b.dataset.u, st = (await api('week?user=' + encodeURIComponent(u) + '&week=' + S.week)).status; if (st.hours_sub && !st.hours_ok) await api('review', 'POST', { user_id: u, week: S.week, kind: 'hours', action: 'approve' }); if (st.exp_sub && !st.exp_ok) await api('review', 'POST', { user_id: u, week: S.week, kind: 'exp', action: 'approve' }); toast('Week approved'); await simpleReview(u); },
  returnall: async (b) => { const u = b.dataset.u; await api('review', 'POST', { user_id: u, week: S.week, kind: 'hours', action: 'return' }); await api('review', 'POST', { user_id: u, week: S.week, kind: 'exp', action: 'return' }); toast('Sent back so they can make changes'); await simpleReview(u); },
  paylate: async (b) => { const u = b.dataset.u; try { const r = await api('paylate', 'POST', { user_id: u, week: S.week, hrs: Number(b.dataset.h) }); toast('Marked ' + money(r.cents / 100) + ' as paid'); } catch (e) { toast(e.message); } await reviewSheet(u).catch((e) => toast(e.message)); },
  markpaid: async () => { const p = S.data.pay; await api('pay', 'POST', { user_id: p.id, week: S.week, amount: p.owed }); toast(p.name.split(' ')[0] + ' marked as paid'); await reviewSheet(p.id); },
  unpay: async (b) => { await api('pay', 'POST', { user_id: b.dataset.u, week: S.week, undo: true }); await reviewSheet(b.dataset.u); },
  ackvisit: async (b) => { await api('visits/' + encodeURIComponent(b.dataset.id) + '/ack', 'POST'); toast('Thanks, the family will see you got it'); refresh(); },
  editvisit: (b) => { const v = findIn(S.data.visits, b.dataset.id); if (!v) return; sheet(`<h3>${esc(v.name)}</h3><p class="lede">Coming ${esc(visitWhen(v))}${v.note ? '<br>' + ux(v.note) : ''}<br>${v.seenBy.length ? 'Seen by ' + esc(v.seenBy.join(', ')) : 'No aide has seen it yet'}</p><div class="actions"><button class="btn danger" data-act="delvisit" data-id="${esc(v.id)}">Cancel this visit</button></div>`); },
  chatdel: async (b) => { const id = b.dataset.id; await api('chat/' + encodeURIComponent(id), 'DELETE'); closeSheet(); document.querySelector(`#chatlog [data-mid="${CSS.escape(id)}"]`)?.remove(); delete S.chatMsgs[id]; toast('Message deleted'); },
  delvisit: async (b) => { await api('visits/' + encodeURIComponent(b.dataset.id), 'DELETE'); closeSheet(); toast('Visit removed'); refresh(); },
  toggletodo: async (b) => {
    const t = findIn(S.data.todos, b.dataset.id); if (!t) return;
    if (t.busy) return; t.busy = true;
    const was = t.done_at; await api('todos/' + encodeURIComponent(t.id), 'PATCH', { done: !was });
    t.done_at = was ? null : new Date().toISOString();
    toast(was ? 'Marked as not done' : 'Done. Thank you!'); refresh();
  },
  edittodo: (b) => { const t = findIn(S.data.todos, b.dataset.id); if (!t) return; sheet(`<h3>${ux(t.title)}</h3><p class="lede">${esc([t.kind === 'purchase' ? 'Something to buy' : 'Task', t.assigned_name || 'Any aide', t.due ? 'by ' + longDate(t.due) : ''].filter(Boolean).join(' · '))}${t.details ? '<br>' + ux(t.details) : ''}${t.done_at ? '<br>Done ' + esc(when(t.done_at)) + (t.done_name ? ' by ' + esc(t.done_name) : '') : ''}</p><div class="actions"><button class="btn gray" data-act="todostate" data-id="${esc(t.id)}" data-done="${t.done_at ? '' : '1'}">${t.done_at ? 'Mark as not done' : 'Mark as done'}</button><button class="btn danger" data-act="deltodo" data-id="${esc(t.id)}">Delete</button></div>`); },
  todostate: async (b) => { await api('todos/' + encodeURIComponent(b.dataset.id), 'PATCH', { done: !!b.dataset.done }); closeSheet(); refresh(); },
  deltodo: async (b) => { await api('todos/' + encodeURIComponent(b.dataset.id), 'DELETE'); closeSheet(); toast('To-do deleted'); refresh(); },
  adduser: () => userForm(null),
  invite: () => inviteForm(),
  delinvite: async (b) => { await api('invites/' + encodeURIComponent(b.dataset.id), 'DELETE'); toast('Invite cancelled'); refresh(); },
  edituser: (b) => userForm(findIn(S.data.users, b.dataset.id)),
  deactivate: async (b) => { await api('users/' + encodeURIComponent(b.dataset.id), 'PATCH', { active: false }); closeSheet(); toast('Access removed. Their past records are kept.'); refresh(); },
  reactivate: async (b) => { await api('users/' + encodeURIComponent(b.dataset.id), 'PATCH', { active: true }); closeSheet(); toast('Access restored'); refresh(); },
  chasepay: async (b) => {
    try { await navigator.clipboard.writeText(b.dataset.amt); toast('Copied ' + b.dataset.amt + '. Opening Chase…'); } catch (e) { toast('Couldn’t copy. The amount is ' + b.dataset.amt); }
    location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('Pay with Chase'); // Josh's one-time iPhone shortcut: Open App → Chase
  },
  copy: async (b) => { try { await navigator.clipboard.writeText(b.dataset.text); toast('Copied'); } catch (e) { toast('Couldn’t copy. Select the text and copy it instead.'); } },
};
document.addEventListener('click', async (e) => {
  const g = e.target.closest('[data-go],[data-tab]');
  if (g) { closeSheet(); const tb = g.dataset.go || g.dataset.tab; if (tb === 'week' || tb === 'hours') S.week = nowWeek(); go(tb); return; } // tapping This Week / Overview / Hours jumps back to the current week
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const fn = A[b.dataset.act]; if (!fn) return;
  e.preventDefault();
  b.disabled = true;
  try { await fn(b); } catch (err) { toast(err.message); } finally { b.disabled = false; }
});

/* ---------- schedule: times in the week being planned with nobody on shift (15 minutes or more, not counting time already past) ---------- */
async function weekGaps(w) {
  const r = await api('shifts?team=1&from=' + addDays(w, -1) + '&to=' + addDays(w, 6));
  const mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5), idx = (d) => Math.round((parse(d) - parse(w)) / 864e5);
  const iv = r.shifts.map((x) => { const a = idx(x.date) * 1440 + mm(x.t_in); return [a, a + mm(x.t_out) - mm(x.t_in) + (over(x) ? 1440 : 0)]; }).sort((x, y) => x[0] - y[0]);
  const n = new Date(), nowM = idx(today()) * 1440 + n.getHours() * 60 + n.getMinutes();
  let at = Math.max(0, nowM); const end = 7 * 1440, gaps = [];
  for (const [a, b] of iv) { if (b <= at) continue; if (a > at) gaps.push([at, Math.min(a, end)]); at = Math.max(at, b); if (at >= end) break; }
  if (at < end) gaps.push([at, end]);
  const lab = (m) => { const t = ((m % 1440) + 1440) % 1440; return ts(pad(Math.floor(t / 60)) + ':' + pad(t % 60)); };
  return gaps.filter(([a, b]) => b - a >= 15).map(([a, b]) => {
    const d0 = addDays(w, Math.floor(a / 1440)), d1 = addDays(w, Math.floor((b - 1) / 1440));
    const day = longDate(d0), endLab = b % 1440 === 0 ? 'midnight' : lab(b), startLab = a % 1440 === 0 ? 'midnight' : lab(a);
    return { day, time: `${startLab} – ${d1 !== d0 ? dayName(d1) + ' ' : ''}${endLab}` };
  });
}
/* ---------- hours: once they start entering hours, a pulsing reminder points at Submit ---------- */
let subObs = null;
function subNudge(fresh = true) {
  // nothing left to submit (all hours cleared): take the reminder away
  // the reminder only shows once every scheduled day has its hours (an open week with no shifts: once any hours are in)
  const hs = [...document.querySelectorAll('.tpair:not([data-u])')], sch = hs.filter((x) => x.dataset.s), allIn = sch.length ? sch.every((x) => x.dataset.saved) : hs.some((x) => x.dataset.saved);
  if ((!(wkHrs(S.data.wk) > 0) && !(S.data.wk.expenses || []).length) || (hs.length && !allIn)) { $('#subnudge')?.remove(); $('#subpill')?.remove(); subObs?.disconnect(); document.querySelectorAll('.pulsebtn').forEach((x) => x.classList.remove('pulsebtn')); return; }
  const ps = $('.psub[hidden]'); if (ps && wkHrs(S.data.wk) > 0) ps.hidden = false;
  const btn = $('[data-act=submitweek]') || $('#subhrs'), view = $('#view');
  if (btn && btn.closest('[hidden]')) return;
  if (!btn || btn.disabled || !view) return;
  // clearing a day (the ×) never sets the reminder flashing again; only entering hours does
  if (!fresh) return;
  const msg = uiTr('Remember to click Submit');
  $('#subnudge')?.remove(); // put it back fresh so it flashes again each time hours are entered
  btn.classList.remove('pulsebtn'); void btn.offsetWidth;
  btn.insertAdjacentHTML('beforebegin', `<div id="subnudge" class="subnudge" aria-hidden="true"><span>${esc(msg)}</span><svg width="34" height="34" viewBox="0 0 24 24"><path d="M12 3v15m0 0-6-6m6 6 6-6" fill="none" stroke="#ff3b30" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`);
  btn.classList.add('pulsebtn');
  if (!$('#subpill')) {
    view.insertAdjacentHTML('beforeend', `<button type="button" id="subpill" class="subpill" hidden>${esc(msg)} <span aria-hidden="true">↓</span></button>`);
    $('#subpill').onclick = () => btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  subObs?.disconnect();
  subObs = new IntersectionObserver(([e]) => { const p = $('#subpill'); if (p) p.hidden = e.isIntersecting; });
  subObs.observe(btn);
}
/* ---------- "next day" after a time: small, stacked on two lines, the height of the text beside it ---------- */
const stackND = (root) => {
  if (!root || root.nodeType === 3 || !root.querySelectorAll && root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/next day/i.test(n.nodeValue) && n.parentNode && !/^(OPTION|OPTGROUP|TEXTAREA|SCRIPT|STYLE|TITLE)$/.test(n.parentNode.nodeName) && !n.parentNode.closest('.nd, select') ? 1 : 2) });
  const hits = []; while (w.nextNode()) hits.push(w.currentNode);
  for (const n of hits) {
    const f = document.createDocumentFragment();
    // the end time right before "next day" takes the same color, so the whole thing reads as one
    n.nodeValue.split(/((?:\d{1,2}(?::\d{2})?\s?(?:[AP]M)?)?\s?next day)/i).forEach((part) => {
      const m = part && part.match(/^(\d{1,2}(?::\d{2})?\s?(?:[AP]M)?)?(\s?)next day$/i);
      if (m) { if (m[1]) { const t = document.createElement('span'); t.className = 'ndt'; t.textContent = m[1]; f.appendChild(t); } const sp = document.createElement('span'); sp.className = 'nd'; sp.innerHTML = '<span>next</span><span>day</span>'; sp.setAttribute('aria-label', 'next day'); f.appendChild(sp); }
      else if (part) f.appendChild(document.createTextNode(part));
    });
    n.parentNode.replaceChild(f, n);
  }
};
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType === 1) stackND(n); else if (n.nodeType === 3 && n.parentNode && /next day/i.test(n.nodeValue)) stackND(n.parentNode); } }).observe(document.documentElement, { childList: true, subtree: true });
/* ---------- chat: the message box grows as you type, so you can read it back before sending ---------- */
const growBox = (t) => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, Math.round(innerHeight * 0.4)) + 'px'; t.style.overflowY = t.scrollHeight + 2 > innerHeight * 0.4 ? 'auto' : 'hidden'; };
document.addEventListener('input', (e) => { if (e.target.matches?.('.composer textarea')) growBox(e.target); });
// appointments: picking a start fills the end an hour later (until they set the end themselves)
document.addEventListener('change', (e) => {
  const t = e.target, f = t.form; if (!f || f.dataset.form !== 'event') return;
  const end = f.elements.end_time; if (!end) return;
  if (t.name === 'end_time') { end.dataset.mine = end.value ? '1' : ''; return; }
  if (t.name !== 'time' || end.dataset.mine) return;
  if (!/^\d{2}:\d{2}$/.test(t.value)) { end.value = ''; return; }
  const [h, mi] = t.value.split(':').map(Number), m = Math.min(h * 60 + mi + 60, 23 * 60 + 59); end.value = pad(Math.floor(m / 60)) + ':' + pad(m % 60);
});
document.addEventListener('reset', (e) => { const t = e.target.querySelector?.('.composer textarea, textarea'); if (t && e.target.closest?.('.composer, [data-form=chat]')) setTimeout(() => growBox(t)); }, true);
/* ---------- hours: save as you type ---------- */
let hoursSaving = Promise.resolve();
// start and end pop-downs: picking one fills the other from the schedule; once both are in, the hours show beside them and save
document.addEventListener('change', (e) => {
  const t = e.target, pr = t.closest && t.closest('.tpair'); if (!pr || t.tagName !== 'SELECT') return;
  const [si, so] = pr.querySelectorAll('select'), has = (sel, v) => [...sel.options].some((o) => o.value === String(v));
  if (t === si && si.value && !so.value && pr.dataset.e && has(so, pr.dataset.e)) so.value = pr.dataset.e;
  if (t === so && so.value && !si.value && pr.dataset.s && has(si, pr.dataset.s)) si.value = pr.dataset.s;
  const dur = pr.querySelector('.tdur');
  if (si.value === '' && so.value === '') return clearTimes(pr);
  if (si.value === '' || so.value === '') { dur.textContent = fmtH(0); return; }
  const mi = +si.value, mo = +so.value;
  if (mo <= mi) { dur.textContent = uiTr('End is before start'); dur.classList.add('bad'); return; }
  dur.classList.remove('bad'); dur.textContent = fmtH((mo - mi) / 60); pr.classList.add('on');
  saveTimes(pr, mi, mo);
});
const olWarn = (pr, ol) => { const w = pr.closest('.main')?.querySelector('.olwarn'); if (!w) return; w.hidden = !ol.length;
  w.innerHTML = ol.length ? `<b>⚠ ${esc(uiTr('These hours overlap with someone else’s:'))}</b>${ol.map((o) => `<div class="olline">${olText(o)}</div>`).join('')}<span>${esc(uiTr('Change your times if they’re wrong. If you submit like this, Keighly will fix it.'))}</span>` : ''; };
function saveTimes(pr, mi, mo) {
  const date = pr.dataset.day, u = pr.dataset.u;
  if (u && (pr.dataset.sub || pr.dataset.paid) && !pr.dataset.ok) { // the week is already submitted (or paid): say so first, then pay now or later
    const P = S.data.pay || {}, nm = (P.name || 'Their').split(' ')[0], hrs = fmtH((mo - mi) / 60), add = !pr.dataset.saved, when = `${dayName(date)}, ${short(date)}`, canPay = S.me.canPay, paid = !!pr.dataset.paid;
    const amt = r2c((mo - mi) / 60 * (P.rate || 0));
    askSheet(paid
      ? `<h3>${esc(nm)}’s pay for this week was already sent</h3><p class="lede">Add ${esc(hrs)} for ${esc(when)}${amt ? ' (' + money(amt) + ')' : ''}. Pay it now, or add it to ${esc(nm)}’s next Friday payment?</p>`
      : `<h3>${esc(nm)}’s hours are already submitted</h3><p class="lede">${add ? 'Add' : 'Change to'} ${esc(hrs)} for ${esc(when)}? This week hasn’t been paid yet, so it’s part of this Friday’s pay. You can also pay the week now.</p>`,
      [...(canPay ? [['now', paid ? 'Pay ' + (amt ? money(amt) + ' ' : '') + 'now' : 'Save and pay the week now']] : []), ['yes', paid ? 'Add to next Friday’s pay' : add ? 'Add to this Friday’s pay' : 'Save the change'], ['no', 'Cancel']])
      .then(async (a) => {
        if (a === 'yes' || a === 'now') { try { await api('hours', 'PUT', { user_id: u, date, m_in: mi, m_out: mo }); if (a === 'yes') toast(paid ? 'Added to next Friday’s pay' : 'Saved'); } catch (e) { toast(e.message); return reviewSheet(u).catch((x) => toast(x.message)); } }
        await reviewSheet(u).catch((e) => toast(e.message));
        if (a === 'now') { if (paid) lateSheet(u, mo - mi); else paySheet(); }
      });
    return;
  }
  if (u) { // Josh, Casey or Keighly changing someone else's hours
    const p = (async () => { try { await api('hours', 'PUT', { user_id: u, date, m_in: mi, m_out: mo }); pr.dataset.saved = '1'; toast('Saved'); if (pr.closest('.olfix')) await olFix(Number(pr.closest('.olfix').dataset.i), true); } catch (err) { toast(err.message); } })();
    (S.pxSaves = S.pxSaves || new Set()).add(p); p.then(() => S.pxSaves.delete(p)); return;
  }
  hoursSaving = hoursSaving.then(async () => {
    try {
      const r = await api('hours', 'PUT', { date, m_in: mi, m_out: mo }), wk = S.data.wk;
      if (date < S.week) (wk.pdays = wk.pdays || {})[date] = r.hrs; else wk.days[date] = r.hrs; (wk.tm = wk.tm || {})[date] = [mi, mo];
      pr.dataset.saved = '1'; pr.classList.remove('bad'); pr.classList.add('saved'); setTimeout(() => pr.classList.remove('saved'), 1400);
      const np = document.getElementById('np-' + date); if (np && date === addDays(S.week, 4)) np.innerHTML = npCount(Math.max(0, mo - Math.max(mi, 720)) / 60); // after 12 PM Friday → next week's pay
      olWarn(pr, r.overlaps || []); refreshBill(); subNudge(true);
    } catch (err) { pr.classList.add('bad'); toast(err.message); }
  });
}
function clearTimes(pr) {
  const date = pr.dataset.day, dur = pr.querySelector('.tdur'); dur.textContent = fmtH(0); dur.classList.remove('bad'); pr.classList.remove('on');
  if (!pr.dataset.saved) return; pr.dataset.saved = '';
  if (pr.dataset.u) { api('hours', 'PUT', { user_id: pr.dataset.u, date, hrs: '' }).then(() => toast('Removed')).catch((e) => toast(e.message)); return; }
  hoursSaving = hoursSaving.then(async () => {
    try { await api('hours', 'PUT', { date, hrs: '' }); const wk = S.data.wk; if (date < S.week) delete (wk.pdays || {})[date]; else delete wk.days[date]; delete (wk.tm || {})[date];
      const np = document.getElementById('np-' + date); if (np && date === addDays(S.week, 4)) np.innerHTML = npCount(0); olWarn(pr, []); refreshBill(); subNudge(false); }
    catch (err) { toast(err.message); }
  });
}
// a sheet with a question and buttons; resolves with the button tapped (null if closed)
const askSheet = (html, btns) => new Promise((res) => { let done = false;
  sheet(html + `<div class="actions">${btns.map(([v, l], i) => `<button type="button" class="btn${i ? ' gray' : ''}" data-ask="${v}">${esc(uiTr(l))}</button>`).join('')}</div>`, { onClose: () => { if (!done) res(null); } });
  document.querySelectorAll('#sheet [data-ask]').forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); done = true; S.askNote = (document.querySelector('#sheet textarea[name=asknote]')?.value || '').trim(); closeSheet(); res(b.dataset.ask); })); });
// before an aide submits: offer the scheduled times for days left empty, then warn about hours that overlap someone else's
async function hoursCheck() {
  await hoursSaving; S.olNote = '';
  const d = S.data.wk; if (!d || d.user.payVia === 'sidekick') return true;
  const empties = [...document.querySelectorAll('.tpair:not([data-u])[data-s]')].filter((p) => !p.dataset.saved && p.dataset.day <= today());
  if (empties.length) {
    const a = await askSheet(`<h3>${esc(uiTr('Some days have no hours yet'))}</h3><div class="card list">${empties.map((p) => `<div class="item"><div class="main"><div class="t">${esc(dayName(p.dataset.day))}, ${esc(short(p.dataset.day))}</div><div class="s">${esc(tRange([+p.dataset.s, +p.dataset.e]))}</div></div></div>`).join('')}</div><p class="lede">${esc(uiTr('Use your scheduled times for these days? If you worked different hours on one, go back and change it.'))}</p>`, [['yes', 'Use scheduled times'], ['no', 'Go back']]);
    if (a !== 'yes') return false;
    try { for (const p of empties) await api('hours', 'PUT', { date: p.dataset.day, m_in: +p.dataset.s, m_out: +p.dataset.e }); } catch (e) { toast(e.message); refresh(); return false; }
  }
  const ol = (await api('overlaps?week=' + S.week)).overlaps || [];
  if (ol.length) {
    const a = await askSheet(`<h3>${esc(uiTr('Your hours overlap with someone else’s'))}</h3><div class="card list">${ol.map((o) => `<div class="item"><div class="main">${olText(o)}</div></div>`).join('')}</div><p class="lede">${esc(uiTr('Only one person gets paid for the same time. Fix your times if they’re wrong. If you submit anyway, Keighly gets an alert and will fix it.'))}</p><label class="asknote"><span>${esc(uiTr('Note to Keighly (optional)'))}</span><textarea name="asknote" rows="3" maxlength="500" placeholder="${esc(uiTr('For example: Sofia came in late, so I stayed until 1:30.'))}"></textarea></label>`, [['go', 'Submit anyway'], ['fix', 'Fix my hours']]);
    if (a !== 'go') { refresh(); return false; }
    S.olNote = S.askNote || '';
  }
  return true;
}
// Keighly (and Josh or Casey): hours that overlap, to fix
const overlapCard = async () => overlapCardSync((await api('overlaps')).overlaps || []);
function overlapCardSync(ol) {
  S.olList = ol;
  if (!ol.length) return '';
  const fam = S.me.role !== 'admin';
  return `<h2 class="sec">${ol.length > 1 ? ol.length + ' hours overlap' : 'Hours overlap'}</h2><p class="hint plede">Two people’s hours cover the same time, so it would be paid twice. ${fam ? 'Keighly gets an alert to fix it. Those hours can’t be approved or paid until it’s fixed. You can fix it here too.' : 'Tap one to change the times. Josh can’t approve or pay those hours until it’s fixed.'}</p><div class="card list olcard">${ol.map((o, i) => `<button type="button" class="item" data-act="olfix" data-i="${i}"><div class="main">${olText(o)}</div>${I.chev}</button>`).join('')}</div>`;
}
async function olFix(i, again) {
  let o = (S.olList || [])[i]; if (!o) return;
  const key = (x) => [x.a.id, x.b.id].sort().join() + x.date;
  if (again) { // after a change: still overlapping?
    const ol = (await api('overlaps?from=' + addDays(o.date, -1) + '&to=' + addDays(o.date, 1))).overlaps || [];
    const now = ol.find((x) => key(x) === key(o));
    if (!now) { S.olList.splice(i, 1); closeSheet(); toast('Fixed. The hours don’t overlap anymore.'); return; }
    S.olList[i] = now; const h = document.querySelector('#sheet .olhead'); if (h) h.innerHTML = olText(now); return;
  }
  const [lo, hi] = [o.a.date, o.b.date].sort();
  const sh = (await api('shifts?team=1&from=' + lo + '&to=' + hi)).shifts || [];
  const row = (x) => { const s0 = sh.filter((s) => s.user_id === x.id && s.date === x.date);
    return `<div class="item trow"><div class="main"><div class="t">${esc(x.name)}</div><div class="s">${esc(dayName(x.date))}, ${esc(short(x.date))} · ${s0.length ? 'Scheduled ' + s0.map((s) => esc(t12(s.t_in)) + '–' + esc(t12(s.t_out) + nextTag(s))).join(', ') : 'Not scheduled'}</div>${tPair(x.date, [x.m_in, x.m_out], s0, x.id)}</div></div>`; };
  sheet(`<h3>Fix overlapping hours</h3><div class="card list"><div class="item"><div class="main olhead">${olText(o)}</div></div></div><p class="lede">Change a start or end time so they don’t overlap. Each change saves right away, and it shows that you changed it.</p><div class="card list olfix" data-i="${i}">${row(o.a)}${row(o.b)}</div><div class="actions"><button class="btn gray" data-act="close">Done</button></div>`, { onClose: refresh });
}

document.addEventListener('change', (e) => {
  const t = e.target; if (t.dataset?.hrs === undefined) return;
  const date = t.dataset.hrs, val = t.value.trim();
  if (date === 'mgmt') {
    hoursSaving = hoursSaving.then(async () => {
      try { const r = await api('mgmt', 'PUT', { week: S.week, hrs: Number(val) || 0 }); S.data.wk.mgmt = r.hrs; refreshBill(); t.classList.remove('bad'); t.classList.add('saved'); setTimeout(() => t.classList.remove('saved'), 1400); const ps = $('.psub[hidden]'); if (ps && wkHrs(S.data.wk) > 0) ps.hidden = false; }
      catch (err) { t.classList.add('bad'); toast(err.message); }
    });
    return;
  }
});

/* ---------- forms ---------- */
function textSheet(r) {
    const manual = r.aides.filter((a) => !a.texted);
    if (!manual.length) { closeSheet(); toast(r.aides.length ? 'Texted ' + r.aides.map((a) => a.name.split(' ')[0]).join(' and ') + ', and it’s on their app' : 'It’s on the aides’ app'); refresh(); return; }
    sheet(`<h3>Now text ${manual.length > 1 ? 'them' : esc(manual[0].name.split(' ')[0])}.</h3><p class="lede">It’s on their app. Tap below to send the text from your phone. The message is already written.</p>
    <div class="card list">${manual.map((a) => `<div class="item"><div class="main"><div class="t">${esc(a.name)}</div><div class="s">${a.phone ? esc(a.phone) : 'No mobile number on file'}</div></div>${a.phone ? `<a class="btn" href="${esc(smsHref(a.phone, a.message || r.message))}">Text ${esc(a.name.split(' ')[0])}</a>` : ''}</div>`).join('')}</div>
    ${r.message ? `<p class="hint">“${esc(r.message)}”</p>` : ''}<div class="actions"><button class="btn gray" data-act="close">Done</button></div>`, { onClose: refresh });
}
const F = {
  login: async (v) => { const pick = lsGet('cl_lang'); await api('login', 'POST', v); const m = await api('me'); S.me = m.user; if (pick && pick !== S.me.lang) { S.me.lang = pick; api('lang', 'POST', { lang: pick }).catch(() => {}); } S.title = m.title; setSettings(m); await start(); },
  setup: async (v) => { await api('setup', 'POST', v); const m = await api('me'); S.me = m.user; S.title = m.title; setSettings(m); await start(); toast('You’re set up. Now add your aides.'); go('team'); },
  exp: async (v, f) => { if (!(Number(v.amount) > 0)) throw new Error('Enter the amount.'); const photo = $('#photoData')?.value || ''; if (!photo && !f.dataset.nophoto) { f.dataset.nophoto = '1'; throw new Error('No receipt photo yet. Tap Add expense again to save it without one.'); } await api('expenses', 'POST', { ...v, photo }); closeSheet(); toast('Expense added'); refresh(); },
  visit: async (v) => textSheet(await api('visits', 'POST', { ...v, today: today() })),

  handoff: async (v) => { if (!v.body.trim() && !S.notePhoto) throw new Error('Write a note first.'); const n = new Date(); const r = await api('notes', 'POST', { body: v.body, photo: S.notePhoto || undefined, handoff: true, date: today(), time: pad(n.getHours()) + ':' + pad(n.getMinutes()) }); S.notePhoto = ''; if (r.to && !r.texted && r.phone) {
      const f1 = r.to.split(' ')[0];
      sheet(`<h3>Now text ${esc(f1)}.</h3><p class="lede">The note is on ${esc(f1)}’s app. Tap below to text it too. The message is already written.</p><div class="actions"><a class="btn big wide" href="${esc(smsHref(r.phone, r.message))}">Text ${esc(f1)} the note</a><button class="btn gray" data-act="close">Done</button></div>`, { onClose: refresh });
      return;
    }
    closeSheet(); toast(r.texted ? 'Sent and texted to ' + r.to.split(' ')[0] : r.to ? 'Sent. ' + r.to.split(' ')[0] + ' will see it when they open the app.' : 'Note saved'); refresh(); },
  chat: async (v, f) => { if (!v.body.trim() && !S.chatPhoto) return; await api('chat', 'POST', { body: v.body, to: S.chatTo, helpers: !!S.chatHelpers, photo: S.chatPhoto || undefined }); f.reset(); S.chatPhoto = ''; S.chatToManual = false; $('#chatprev').innerHTML = ''; await pollChat(); scrollTo(0, document.body.scrollHeight); },
  repeat: async (v, f) => {
    const x = findIn(S.data.shifts, f.dataset.id); if (!x || !v.every) { closeSheet(); return; }
    const step = +v.every, reps = step === 14 ? 13 : 26;
    const r = await api('shifts', 'POST', { user_id: x.user_id, date: addDays(x.date, step), t_in: x.t_in, t_out: x.t_out, next_day: over(x) ? 1 : 0, note: x.note || '', repeat: reps, every: step, from_id: x.id });
    closeSheet(); toast(step === 14 ? 'Repeats every other week' : 'Repeats every week'); refresh();
  },
  event: async (v, f) => { const id = f.dataset.id; await api('events' + (id ? '/' + encodeURIComponent(id) : ''), id ? 'PATCH' : 'POST', v); closeSheet(); toast((id ? 'Saved for ' : 'Added for ') + dayLabel(v.date)); refresh(); },
  yearly: async (v) => { await api('yearly', 'POST', v); closeSheet(); toast(v.year + ' summary sent to ' + (S.settings.summaryEmail || 'joshsimonsays5@gmail.com')); },
  gift: async (v, f) => { await api('gifts', 'POST', { user_id: f.dataset.id, amount: v.amount, note: v.note }); await giftReload(f.dataset.id); },
  todo: async (v) => { await api('todos', 'POST', v); closeSheet(); toast('To-do added'); refresh(); },
  newuser: async (v) => { const d = await api('users', 'POST', v); credsSheet(d.user, v.password); },
  chatedit: async (v, f) => {
    const id = f.dataset.id, g = f.querySelector('.edto'), body = {};
    if (f.querySelector('textarea')) body.body = v.body;
    if (g) body.to = [...g.querySelectorAll('.tc.on')].map((x) => x.dataset.id).filter(Boolean);
    const r = await api('chat/' + encodeURIComponent(id), 'PATCH', body);
    const m = { ...S.chatMsgs[id], ...(body.body !== undefined ? { body: String(v.body || '').trim() } : {}), edited: r.edited, toIds: r.toIds || S.chatMsgs[id].toIds, to: r.to || S.chatMsgs[id].to };
    if (r.edited > chatEd) chatEd = r.edited;
    closeSheet(); const el = document.querySelector(`[data-mid="${CSS.escape(id)}"]`); if (el) el.outerHTML = bubble(m);
    toast('Message updated');
  },
  invite: async (v) => { const r = await api('invites', 'POST', v); inviteSent(v, r); },
  edituser: async (v, f) => { const body = { name: v.name, phone: v.phone, rate: v.rate, zelle: v.zelle }; if (v.payVia) body.payVia = v.payVia; if (v.password) body.password = v.password; if (v.role) body.role = v.role; if (f.querySelector('[name=works]')) body.works = !!v.works; await api('users/' + encodeURIComponent(f.dataset.id), 'PATCH', body); closeSheet(); toast(v.password ? 'Saved. Give them the new password.' : 'Saved'); refresh(); },
  password: async (v, f) => { await api('password', 'POST', v); f.reset(); closeSheet(); toast('Password updated'); },
  alerts: async (v) => { await api('settings', 'PUT', v); S.settings.alertEmail = v.alert_email.trim(); S.settings.summaryEmail = v.summary_email.trim(); S.settings.emailCc = (v.email_cc || '').trim(); toast('Saved'); },
  join: async (v, f) => { await api('join', 'POST', { token: f.dataset.token, username: v.username, password: v.password, lang: curLang() }); history.replaceState(null, '', '/'); const m = await api('me'); S.me = m.user; S.title = m.title; setSettings(m); await start(); },
  title: async (v) => { await api('settings', 'PUT', v); S.title = v.title.trim(); setBrand(); toast('Saved'); },
};
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const fn = F[f.dataset.form]; if (!fn) return;
  const v = Object.fromEntries(new FormData(f).entries());
  const btn = f.querySelector('button:not([type=button])'), err = f.querySelector('.err') || $('#err');
  if (err) err.textContent = '';
  if (btn) btn.disabled = true;
  try { await fn(v, f); } catch (x) { if (x.message) { if (err && document.body.contains(err)) err.textContent = x.message; else toast(x.message); } } finally { if (btn) btn.disabled = false; }
});

/* ---------- boot ---------- */
function setSettings(m) { S.settings = { summaryEmail: m.summaryEmail || '', alertEmail: m.alertEmail || '', emailCc: m.emailCc || '', emailReady: !!m.emailReady }; }
async function loadColors() { try { S.people = (await api('people')).people; S.colors = Object.fromEntries(S.people.map((u) => [u.id, u.color])); } catch (e) { /* hashed colors still work */ } }
let seenT = 0; const checkIn = () => { if (!S.me || S.viewAs || Date.now() - seenT < 6e5) return; seenT = Date.now(); api('seen', 'POST', { app: isApp(), ...(isApp() ? { notif: 'Notification' in window && 'PushManager' in window ? Notification.permission : 'none' } : {}) }).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIn(); });
async function start() { if (!S.weekFromLink) S.week = nowWeek(); lsSet('cl_lang', curLang()); setDir(); checkIn(); if (mustInstall()) return showGate(); await loadColors(); pushSync(); if (S.me.role === 'owner') { S.owner = true; S.viewAs = ''; try { S.pv = (await api('users')).users.filter((u) => u.active && u.role !== 'owner'); } catch (e) { S.pv = []; } if (!S.pv.some((u) => u.role === 'helper')) S.pv.push({ id: 'preview-helper', name: 'Eva (preview)', role: 'helper' }); } shell(); await go(location.hash.slice(1)); if (!S.me.guided && S.me.role !== 'owner') showGuide(0); else pushNag(); }
function showJoin(tok, inv) {
  document.title = 'Join · Care Log';
  authShell(`<h1>Welcome, ${esc(inv.name.split(' ')[0])}.</h1><p class="lede">Your username is your name. Just choose a password.</p>
  <form data-form="join" data-token="${esc(tok)}"><div class="group">
    <input name="username" value="${esc(inv.name)}" placeholder="First and last name" autocomplete="username" autocapitalize="words" spellcheck="false" required aria-label="First and last name">
    <input name="password" type="password" placeholder="Password (8+ characters)" autocomplete="new-password" minlength="8" required aria-label="Password">
  </div><p class="err" id="err"></p><button class="btn big wide">Create my account</button></form>
${langPills(curLang(), 'setlang')}`);
}
(async () => {
  try {
    const qwk = new URLSearchParams(location.search).get('week');
    if (qwk && /^\d{4}-\d{2}-\d{2}$/.test(qwk)) { S.week = mondayOf(qwk); S.weekFromLink = true; history.replaceState(null, '', '/' + location.hash); }
    const qk = new URLSearchParams(location.search).get('k');
    if (qk) {
      history.replaceState(null, '', '/' + location.hash);
      if (isApp()) await fetch('/api/carryin', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: qk }) }).catch(() => {});
    }
    if (new URLSearchParams(location.search).has('installtest')) { S.title = 'Care Log'; S.me = null; return renderGate(); }
    const jm = location.pathname.match(/^\/join\/([a-f0-9]{48})$/);
    if (jm) {
      try { const inv = await api('invite/' + jm[1]); S.title = inv.title; if (!lsGet('cl_lang')) { lsSet('cl_lang', inv.lang || 'en'); setDir(); }; return showJoin(jm[1], inv); }
      catch (e) { history.replaceState(null, '', '/'); S.title = ''; return showLogin(e.message); }
    }
    const st = await api('status');
    S.title = st.title;
    if (st.needsSetup) return showSetup();
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.status === 401) return showLogin();
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    S.me = d.user; S.title = d.title; setSettings(d); await start();
  } catch (e) {
    $('#app').innerHTML = `<div class="auth"><div class="auth-box"><div class="logo">${I.heart}</div><h1>Can’t connect.</h1><p class="lede">${esc(e.message)}</p><div class="actions" style="justify-content:center"><button class="btn" data-act="reload">Try again</button></div></div></div>`;
  }
})();
})();
