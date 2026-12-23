/* Μένει νερό πάνω στο χώμα; Ισοζύγιο νερού ανά ώρα. Τρέχει και στον browser και στο Node.
   Βροχή που δεν χωράει στο χώμα, ή πέφτει πιο γρήγορα απ' όσο ρουφάει, μένει στην επιφάνεια
   ώσπου να στραγγίξει ή να εξατμιστεί. Όλα σε mm (1 mm = 1 λίτρο ανά τετραγωνικό). */
(function (root) {
  const CONFIG = {
    soak: 5,             // mm/ώρα που ρουφάει βρεγμένο αργιλοπηλώδες χώμα (FAO: 5-10, εδώ το χαμηλό άκρο)
    drain: [48, 96, 144], // ώρες στράγγισης: γρήγορη, τυπική, αργή (από την πορεία της υγρασίας του ECMWF)
    pool: 10,            // mm που κρατάει μια λακκούβα· τα παραπάνω φεύγουν αλλού
    wet: 1,              // από τόσα mm και πάνω λέμε ότι «στέκεται νερό»
    tight: 3,            // λιγότερος χώρος από τόσα mm: οριακά
    lasting: 6,          // ώρες με νερό για να πούμε ότι «μένει»
    horizon: 48          // ώρες που αφορά το συμπέρασμα
  };
  // Το χώμα όπως το ορίζει κάθε μοντέλο: στρώσεις [μεταβλητή, πάχος mm], κορεσμός, στραγγισμένο, ξερό.
  // ECMWF: HTESSEL, medium-fine (Tech. Memo 541). ICON: TERRA, loam (COSMO Physics, πίνακας 11.1).
  const SOILS = {
    ecmwf: { layers: [['soil_moisture_0_to_7cm', 70], ['soil_moisture_7_to_28cm', 210]], sat: .430, field: .383, dry: .133 },
    icon: { layers: [['soil_moisture_3_to_9cm', 90], ['soil_moisture_9_to_27cm', 180]], sat: .455, field: .340, dry: .110 }
  };
  const missing = v => v === null || v === undefined || !Number.isFinite(v);
  const depth = soil => soil.layers.reduce((a, l) => a + l[1], 0);
  const sum = a => a.reduce((x, y) => x + y, 0);

  // Πόσα mm χωράει ακόμη το χώμα ως τον κορεσμό. values: υγρασία κάθε στρώσης (m³/m³).
  function room(soil, values) {
    if (values.some(missing)) return null;
    return Math.max(0, soil.layers.reduce((a, l, k) => a + (soil.sat - values[k]) * l[1], 0));
  }

  // Προχωράει ώρα με την ώρα, ως την πρώτη ώρα που λείπει τιμή. -> [{ room, water }]
  function simulate({ rain, et, soil, room: space, water = 0, drain = CONFIG.drain[1] }) {
    const free = (soil.sat - soil.field) * depth(soil), driest = (soil.sat - soil.dry) * depth(soil), out = [];
    for (let i = 0; i < rain.length; i++) {
      if (missing(rain[i]) || missing(et[i])) break;
      water += rain[i];
      const dried = Math.min(water, et[i]);
      water -= dried;
      space += Math.max(0, free - space) / drain;                              // στράγγιση προς τα κάτω
      space += (et[i] - dried) * Math.max(0, 1 - space / driest);              // εξάτμιση από το χώμα
      const soaked = Math.min(water, CONFIG.soak, space);
      water = Math.min(water - soaked, CONFIG.pool);
      space -= soaked;
      out.push({ room: space, water });
    }
    return out;
  }

  // 0: χωράει, 1: οριακά ή για λίγες ώρες, 2: μένει. null: δεν ξέρουμε.
  function level(steps) {
    if (!steps.length) return null;
    const hours = steps.filter(s => s.water >= CONFIG.wet).length;
    if (hours >= CONFIG.lasting) return 2;
    return hours || Math.min(...steps.map(s => s.room)) < CONFIG.tight ? 1 : 0;
  }

  // Μία πηγή. rain/et: ωριαίες σειρές, now: θέση της τωρινής ώρας, start/current: χώρος στο χώμα
  // στην αρχή της σειράς και τώρα, extra: mm που μέτρησε ο σταθμός παραπάνω από την πηγή.
  // Το παρελθόν δίνει μόνο το νερό που ίσως στέκεται ήδη· ο χώρος τώρα έρχεται από το ίδιο το μοντέλο.
  function outlook({ rain, et, soil, now, start, current, extra = 0 }) {
    if (missing(current)) return null;
    const runs = CONFIG.drain.map(drain => {
      const before = missing(start) ? [] : simulate({ rain: rain.slice(0, now + 1), et: et.slice(0, now + 1), soil, room: start, drain });
      const last = before.length === now + 1 ? before[now] : null;
      // Αν στέκεται ήδη νερό, το χώμα από κάτω είναι γεμάτο, ό,τι κι αν λέει το μοντέλο.
      const space = last && last.water > 0 ? Math.min(current, last.room) : current;
      // Όση βροχή του σταθμού δεν χωράει στο χώμα μένει από πάνω.
      const water = Math.min(CONFIG.pool, (last ? last.water : 0) + Math.max(0, extra - space));
      const left = Math.max(0, space - extra);
      return { before, water, room: left, after: simulate({ rain: rain.slice(now + 1), et: et.slice(now + 1), soil, room: left, water, drain }) };
    });
    const [fast, mid, slow] = runs;
    const near = mid.after.slice(0, CONFIG.horizon);
    if (near.length < CONFIG.horizon) return null;
    const ahead = rain.slice(now + 1, now + 1 + CONFIG.horizon);
    // Διάρκεια της πρώτης περιόδου με νερό που αρχίζει μέσα στον ορίζοντα.
    const first = near.findIndex(s => s.water >= CONFIG.wet);
    const lasts = steps => {
      const from = steps.findIndex(s => s.water >= CONFIG.wet);
      if (from < 0 || from >= CONFIG.horizon) return 0;
      let n = 0;
      while (from + n < steps.length && steps[from + n].water >= CONFIG.wet) n++;
      return n;
    };
    return {
      level: level(near),
      room: mid.room,
      extra:Math.min(extra, current),
      standing: mid.water,
      rain: sum(ahead),
      peak: Math.max(...ahead),                                   // mm στην πιο δυνατή ώρα
      water: Math.max(...near.map(s => s.water)),
      least: Math.min(...near.map(s => s.room)),
      from: first < 0 ? null : now + 1 + first,                   // θέση ώρας που αρχίζει να στέκεται
      hours: [lasts(fast.after), lasts(mid.after), lasts(slow.after)],
      before: mid.before,
      after: mid.after
    };
  }

  // Όλες οι πηγές μαζί: «μένει» μόνο αν το λένε τουλάχιστον δύο· αν ανησυχεί έστω μία, ποτέ πράσινο.
  function conclude(levels) {
    const known = levels.filter(l => l !== null && l !== undefined);
    if (known.length < 2) return known.some(l => l > 0) ? 1 : null;
    if (known.filter(l => l === 2).length >= 2) return 2;
    return known.some(l => l > 0) ? 1 : 0;
  }

  // mm του σταθμού παραπάνω από το μοντέλο. Μόνο προς το πιο βρεγμένο.
  const excess = (measured, modelled) => missing(measured) || missing(modelled) ? 0 : Math.max(0, measured - modelled);

  const api = { CONFIG, SOILS, room, simulate, level, outlook, conclude, excess };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Water = api;
})(this);
