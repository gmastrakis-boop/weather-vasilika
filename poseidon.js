// Διαβάζει την πρόγνωση του Ποσειδώνα (ΕΛΚΕΘΕ, με άδεια) για το σπίτι και τυπώνει JSON. Χρειάζεται μόνο Node.
const URL_ = 'https://nodejs.hcmr.gr/forB/METEO/40.4800/23.1600';
const FIELDS = ['temp', 'wind', 'dir', 'cloud', 'snow', 'rain', 'hpa'];

// Απάντηση: [{ date, data: "8.7,1.50,-79,0,0.0,0.0,1015.6" }], μία γραμμή ανά 3 ώρες.
function parse(list) {
  if (!Array.isArray(list)) throw new Error('Άγνωστη μορφή απάντησης του Ποσειδώνα.');
  const hours = list.filter(x => x && x.data && Date.parse(x.date)).map(x => {
    const v = x.data.split(',').map(Number);
    return { t: x.date, ...Object.fromEntries(FIELDS.map((f, i) => [f, v[i]])) };
  }).filter(h => FIELDS.every(f => Number.isFinite(h[f])) && h.rain >= 0 && h.rain < 500);
  if (hours.length < 8) throw new Error('Πολύ λίγες τιμές από τον Ποσειδώνα.');
  return { hours };
}

// Η σύνδεση αποτυγχάνει πότε πότε: ως 3 προσπάθειες.
async function read(tries = 3) {
  try {
    const r = await fetch(URL_, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return parse(await r.json());
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise(ok => setTimeout(ok, 10000));
    return read(tries - 1);
  }
}

module.exports = { parse };
if (require.main === module) {
  read().then(x => console.log(JSON.stringify(x))).catch(e => {
    // Το "::error::" εμφανίζει την αιτία στη σελίδα της εργασίας στο GitHub.
    console.error(`::error::Poseidon: ${e.message} ${e.cause ? e.cause.code || e.cause.message : ''}`);
    process.exitCode = 1;
  });
}
