/* Υπολογισμός κινδύνου. Τρέχει και στον browser και στο Node. */
(function (root) {
  // Μετράει μόνο η πολλή βροχή σε λίγη ώρα: άθροισμα 3 ωρών, σε mm.
  // Βροχή μίας ώρας περιλαμβάνεται, αφού μπαίνει στο ίδιο τρίωρο.
  const CONFIG = {
    windows: [{ hours: 3, yellow: 12, red: 16 }],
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
    return Math.round(s * 10) / 10; // ώστε το 11,999999 να μετράει ως 12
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

  // Η πιο βροχερή 3ωρη περίοδος που τελειώνει στο [from, to], για ένα μοντέλο. null αν λείπουν τιμές.
  function strongest(series, from, to) {
    let best = 0;
    for (let i = from; i <= to; i++) {
      const mm = windowSum(series, i, CONFIG.windows[0].hours);
      if (mm === null) return null;
      best = Math.max(best, mm);
    }
    return best;
  }

  // Η τυπική (διάμεση) τιμή της, σε όλα τα μοντέλα.
  function typical(models, from, to) {
    const values = Object.values(models).map(s => strongest(s, from, to)).filter(v => v !== null);
    return values.length ? median(values) : null;
  }

  const api = { CONFIG, windowSum, assess, combine, strongest, typical };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Risk = api;
})(this);
