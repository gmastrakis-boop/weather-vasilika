// Διαβάζει τον σταθμό IVASSI22 (με άδεια) και τυπώνει JSON. Χρειάζεται μόνο Node και Chrome.
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const STATION = 'IVASSI22';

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

function render(date) {
  const url = `https://www.wunderground.com/dashboard/pws/${STATION}/table/${date}/${date}/daily`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'station-'));
  try {
    return execFileSync(process.env.CHROME || 'google-chrome', ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`,
      '--virtual-time-budget=30000', '--dump-dom', url], { encoding: 'utf8', timeout: 90000, maxBuffer: 20e6, stdio: ['ignore', 'pipe', 'ignore'] });
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ο browser μπορεί να κρατάει ακόμη αρχεία */ }
  }
}

function read(now = Date.now()) {
  const local = athens(now);
  const today = local.slice(0, 10);
  const yesterday = new Date(clock(local) - 86400e3).toISOString().slice(0, 10);
  // Νωρίς τη νύχτα το τρίωρο πιάνει και τη χθεσινή ημέρα.
  const dates = Number(local.slice(11, 13)) < 4 ? [yesterday, today] : [today];
  const rows = dates.flatMap(d => parseTable(render(d), d));
  if (!rows.length) throw new Error('Δεν βρέθηκαν μετρήσεις στη σελίδα του σταθμού.');
  const result = summarise(rows);
  const age = clock(local) - clock(result.local);
  if (age < -10 * 60e3) throw new Error('Μέτρηση από το μέλλον: ' + result.local);
  return { station: STATION, time: new Date(now - age).toISOString().slice(0, 16) + 'Z', ...result };
}

module.exports = { parseTable, summarise };
if (require.main === module) {
  try { console.log(JSON.stringify(read())); }
  catch (e) { console.error(e.message); process.exit(1); }
}
