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

module.exports = { parse };
if (require.main === module) {
  fetch(URL_, { signal: AbortSignal.timeout(30000) })
    .then(r => { if (!r.ok) throw new Error('Ποσειδών: ' + r.status); return r.json(); })
    .then(list => console.log(JSON.stringify(parse(list))))
    .catch(e => {
      // Το "::error::" εμφανίζει την αιτία στη σελίδα της εργασίας στο GitHub.
      console.error(`::error::Poseidon: ${e.message} ${e.cause ? e.cause.code || e.cause.message : ''}`);
      process.exitCode = 1;
    });
}
