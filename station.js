// Διαβάζει τον σταθμό IVASSI22 (με άδεια) και τυπώνει JSON. Χρειάζεται μόνο Node και Chrome.
const run = require('util').promisify(require('child_process').execFile);
const fs = require('fs'), os = require('os'), path = require('path');
const STATION = 'IVASSI22';
const DAYS_BACK = 31;

// Ώρα Ελλάδας ως "YYYY-MM-DD HH:MM".
function athens(ms) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens', dateStyle: 'short', timeStyle: 'short' }).format(ms);
}
// Η ίδια ώρα ως "ρολόι" σε ms, για αφαιρέσεις μεταξύ τοπικών ωρών.
const clock = local => Date.parse(local.replace(' ', 'T') + 'Z');

const text = cell => cell.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
function millimetres(value) {
  const n = parseFloat(value);
  if (Number.isNaN(n)) return null;
  return /in/.test(value) ? n * 25.4 : n;
}

// Γραμμές του πίνακα μιας ημέρας: { at, rate, accum }.
function parseTable(html, date) {
  for (const table of html.match(/<table[\s\S]*?<\/table>/g) || []) {
    const rows = (table.match(/<tr[\s\S]*?<\/tr>/g) || [])
      .map(r => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(text));
    const head = rows[0] || [];
    const time = head.indexOf('Time');
    const rate = head.findIndex(h => /Precip\.? Rate/.test(h));
    const accum = head.findIndex(h => /Precip\.? Accum/.test(h));
    if (time < 0 || rate < 0 || accum < 0) continue;
    // Οι γραμμές δεδομένων μπορεί να έχουν λιγότερα κελιά τίτλου: μετράμε από τη στήλη της ώρας.
    return rows.slice(1).map(c => {
      const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/.exec(c[time] || '');
      if (!m) return null;
      const hour = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
      const at = clock(`${date} ${String(hour).padStart(2, '0')}:${m[2]}`);
      const r = millimetres(c[rate]), a = millimetres(c[accum]);
      return r === null || a === null ? null : { at, rate: r, accum: a };
    }).filter(Boolean);
  }
  return [];
}

// Βροχή των τελευταίων 3 ωρών από το αθροιστικό της ημέρας (μηδενίζεται τα μεσάνυχτα).
function summarise(rows) {
  const last = rows[rows.length - 1];
  const day = at => Math.floor(at / 86400e3);
  let rain3h = 0;
  rows.forEach((row, i) => {
    if (row.at <= last.at - 3 * 3600e3) return;
    const prev = rows[i - 1];
    const same = prev && day(prev.at) === day(row.at) && row.accum >= prev.accum;
    rain3h += same ? row.accum - prev.accum : row.accum;
  });
  const one = v => Math.round(v * 10) / 10;
  return { local: new Date(last.at).toISOString().slice(0, 16).replace('T', ' '), rate: one(last.rate), rain3h: one(rain3h), today: one(last.accum) };
}

// Ημερήσιες βροχές από τον μηνιαίο πίνακα: { "YYYY-MM-DD": mm }. Τα κελιά δεν γράφουν μονάδα,
// τη γράφει η επικεφαλίδα ("Total (mm)" ή "Total (in)"). Χωρίς σίγουρη μονάδα: null.
function parseMonthly(html, month) {
  for (const table of html.match(/<table[\s\S]*?<\/table>/g) || []) {
    const rows = (table.match(/<tr[\s\S]*?<\/tr>/g) || [])
      .map(r => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(text));
    const head = rows.find(r => r.some(h => /^total\s*(\(|$)/i.test(h) && r.length > 5));
    if (!head) continue;
    const at = head.findIndex(h => /^total\s*(\(|$)/i.test(h));
    const unit = /^total\s*\(\s*(mm|in)\s*\)$/i.exec(head[at]);
    if (!unit) return null;
    const days = {};
    for (const c of rows) {
      const m = /^(\d{1,2})\/(\d{1,2})$/.exec(c[0] || '');
      // Η γραμμή δεδομένων έχει ένα κελί παραπάνω (την ημερομηνία) από τη γραμμή των μονάδων.
      if (!m || c.length !== head.length + 1 || Number(m[1]) !== Number(month.slice(5, 7))) continue;
      const v = c[at + 1];
      if (!/^\d+(\.\d+)?$/.test(v)) continue;
      days[month + '-' + m[2].padStart(2, '0')] = Math.round(Number(v) * (unit[1].toLowerCase() === 'in' ? 25.4 : 1) * 100) / 100;
    }
    return days;
  }
  return null;
}

async function render(date, kind = 'daily') {
  const url = `https://www.wunderground.com/dashboard/pws/${STATION}/table/${date}/${date}/${kind}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'station-'));
  try {
    const { stdout } = await run(process.env.CHROME || 'google-chrome', ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`,
      '--virtual-time-budget=30000', '--dump-dom', url], { encoding: 'utf8', timeout: 90000, maxBuffer: 20e6 });
    return stdout;
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ο browser μπορεί να κρατάει ακόμη αρχεία */ }
  }
}

// Τρέχων και προηγούμενος μήνας. Ό,τι αποτύχει απλώς λείπει: η ζωντανή μέτρηση δεν εξαρτάται από αυτό.
async function history(today) {
  const day = ms => new Date(ms).toISOString().slice(0, 10);
  const first = today.slice(0, 8) + '01';
  const previous = day(clock(first + ' 12:00') - 86400e3).slice(0, 8) + '01';
  const since = day(clock(today + ' 12:00') - DAYS_BACK * 86400e3);
  const months = await Promise.all([previous, first].map(async date => {
    try {
      return parseMonthly(await render(date, 'monthly'), date.slice(0, 7));
    } catch (e) {
      console.error('monthly ' + date.slice(0, 7) + ': ' + (e.killed ? 'timeout' : e.code || 'error'));
      return null;
    }
  }));
  const days = Object.entries(Object.assign({}, ...months)).filter(([d]) => d >= since && d <= today);
  return days.length ? Object.fromEntries(days.sort()) : null;
}

async function read(now = Date.now()) {
  const local = athens(now);
  const today = local.slice(0, 10);
  const yesterday = new Date(clock(local) - 86400e3).toISOString().slice(0, 10);
  // Νωρίς τη νύχτα το τρίωρο πιάνει και τη χθεσινή ημέρα.
  const dates = Number(local.slice(11, 13)) < 4 ? [yesterday, today] : [today];
  const past = history(today);
  const rows = (await Promise.all(dates.map(async d => parseTable(await render(d), d)))).flat();
  if (!rows.length) throw new Error('Δεν βρέθηκαν μετρήσεις στη σελίδα του σταθμού.');
  const result = summarise(rows);
  const age = clock(local) - clock(result.local);
  if (age < -10 * 60e3) throw new Error('Μέτρηση από το μέλλον: ' + result.local);
  const days = await past;
  return { station: STATION, time: new Date(now - age).toISOString().slice(0, 16) + 'Z', ...result, ...(days && { days }) };
}

module.exports = { parseTable, parseMonthly, summarise };
if (require.main === module) {
  read().then(x => console.log(JSON.stringify(x))).catch(e => { console.error(e.message); process.exit(1); });
}
