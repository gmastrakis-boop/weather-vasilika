/* Υπολογισμός κινδύνου. Τρέχει και στον browser και στο Node. */
(function (root) {
  // Όρια βροχής σε mm ανά κυλιόμενο παράθυρο: [κίτρινο, κόκκινο].
  // Προσωρινά: με βάση το πόσο σπάνια είναι τέτοια βροχή στην περιοχή (2016–2026).
  // Να προσαρμοστούν όταν μάθουμε πότε μπήκε πραγματικά νερό.
  const CONFIG = {
    windows: [
      // Ξαφνική, δυνατή βροχή: το μεγαλύτερο πρόβλημα για αυτό το σπίτι.
      { hours: 1, yellow: 7, red: 12 },
      { hours: 3, yellow: 12, red: 20 },
      { hours: 6, yellow: 17, red: 27 },
      // Βροχή που μαζεύεται και ανεβάζει το νερό στο έδαφος.
      { hours: 24, yellow: 17, red: 27 },
      { hours: 72, yellow: 36, red: 55 },
      { hours: 168, yellow: 64, red: 92 }
    ],
    minModels: 3
  };

  // Άθροισμα των `hours` τιμών που τελειώνουν στη θέση i. null αν λείπει έστω μία.
  function windowSum(series, i, hours) {
    if (i - hours + 1 < 0) return null;
    let s = 0;
    for (let k = i - hours + 1; k <= i; k++) {
      if (series[k] === null || series[k] === undefined) return null;
      s += series[k];
    }
    return s;
  }

  // Χειρότερη κατάσταση ενός μοντέλου στις ώρες [from, to].
  function assess(series, from, to) {
    let level = 0, ratio = -1, worst = null;
    for (let i = from; i <= to; i++) {
      for (const w of CONFIG.windows) {
        const mm = windowSum(series, i, w.hours);
        if (mm === null) return null;
        const l = mm >= w.red ? 2 : mm >= w.yellow ? 1 : 0;
        level = Math.max(level, l);
        if (mm / w.yellow > ratio) { ratio = mm / w.yellow; worst = { hours: w.hours, mm, index: i }; }
      }
    }
    return { level, worst };
  }

  function median(values) {
    const a = [...values].sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)]; // σε ζυγό πλήθος: η υψηλότερη (πιο προσεκτική)
  }

  // models: { όνομα: [ωριαία βροχή] }. Επιστρέφει level 0/1/2, ή null = δεν ξέρουμε.
  function combine(models, from, to) {
    const results = Object.values(models).map(s => assess(s, from, to)).filter(Boolean);
    const n = results.length;
    if (!n) return { level: null, n: 0 };
    const levels = results.map(r => r.level);
    const mid = median(levels), top = Math.max(...levels);
    // Αν έστω ένα μοντέλο ανησυχεί, ποτέ πράσινο.
    let level = mid === 0 && top > 0 ? 1 : mid;
    if (n < CONFIG.minModels) level = top > 0 ? top : null;
    const typical = results.filter(r => r.level === mid).sort((a, b) => a.worst.mm - b.worst.mm);
    const pick = level > mid
      ? results.find(r => r.level === top)
      : typical[Math.floor(typical.length / 2)];
    return { level, n, disagree: top > mid, top, worst: pick.worst };
  }

  // Τυπική (διάμεση) βροχή όλων των μοντέλων στο διάστημα [from, to].
  function total(models, from, to) {
    const sums = Object.values(models)
      .map(s => windowSum(s, to, to - from + 1))
      .filter(v => v !== null);
    return sums.length ? median(sums) : null;
  }

  const api = { CONFIG, windowSum, assess, combine, total };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Risk = api;
})(this);
