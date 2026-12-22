// Mini-Plugin als Referenz: Zahlenraten. Eine geheime Zahl, reihum raten,
// jede Person erfährt „höher“ oder „tiefer“. Wer trifft, gewinnt.
// Zeigt: Optionen, Zufall über rng, verdeckte Information über view, KI-Stufen, Rückgängig.
const plugin = {
  id: 'zahlenraten',
  version: '1.0.0',
  api: 1,
  mode: 'turn',
  players: { min: 1, max: 8 },

  options(raw) {
    const max = Number.isInteger(raw.max) ? raw.max : 100;
    if (max < 10 || max > 1000) throw Object.assign(new Error('bad_max'), { code: 'bad_max' });
    return { max, undo: raw.undo === true };
  },

  setup({ options, seats, rng }) {
    return {
      max: options.max,
      undo: options.undo,
      secret: 1 + Math.floor(rng() * options.max),
      order: seats.map((s) => s.seat),
      turn: 0,
      out: [],
      guesses: [],
      winner: null,
    };
  },

  activeSeats(s) {
    return s.winner === null && s.out.length < s.order.length ? [s.order[s.turn]] : [];
  },

  move(s, seat, move) {
    if (s.order[s.turn] !== seat) return { error: 'not_your_turn' };
    const g = move?.guess;
    if (!Number.isInteger(g) || g < 1 || g > s.max) return { error: 'invalid_move' };
    const hint = g === s.secret ? 0 : g < s.secret ? 1 : -1;
    const next = { ...s, guesses: [...s.guesses, { seat, g, hint }] };
    if (hint === 0) next.winner = seat;
    else next.turn = nextTurn(next, s.turn);
    return { state: next, events: [{ guess: g, hint }] };
  },

  undo(s, history, { own, mode }) {
    if (!s.undo || history.length === 0) return 0;
    const last = history[history.length - 1];
    if (mode === 'online') return own.includes(last.seat) && !last.resign ? 1 : 0;
    for (let i = history.length - 1; i >= 0; i--) if (own.includes(history[i].seat)) return history.length - i;
    return 0;
  },

  removeSeat(s, seat) {
    if (s.out.includes(seat)) return s;
    const next = { ...s, out: [...s.out, seat] };
    if (s.order[s.turn] === seat) next.turn = nextTurn(next, s.turn);
    return next;
  },

  result(s) {
    const alive = s.order.filter((x) => !s.out.includes(x));
    if (s.winner === null && alive.length > (s.order.length === 1 ? 0 : 1)) return null;
    const winner = s.winner ?? alive[0];
    const rest = s.order.filter((x) => x !== winner);
    return {
      ranking: winner === undefined ? [s.order] : [[winner], ...(rest.length ? [rest] : [])],
      scores: Object.fromEntries(s.order.map((x) => [x, x === winner ? 1 : 0])),
      reason: s.winner !== null ? 'guessed' : 'lastStanding',
    };
  },

  // Die geheime Zahl sieht niemand, solange die Partie läuft.
  view(s) {
    return s.winner === null ? { ...s, secret: null } : s;
  },

  ai: {
    levels: 2,
    choose(s, seat, level, { rng }) {
      let lo = 1, hi = s.max;
      for (const { g, hint } of s.guesses) {
        if (hint === 1) lo = Math.max(lo, g + 1);
        if (hint === -1) hi = Math.min(hi, g - 1);
      }
      // Stufe 1 rät zufällig im erlaubten Bereich, Stufe 2 halbiert.
      const g = level === 1 ? lo + Math.floor(rng() * (hi - lo + 1)) : Math.floor((lo + hi) / 2);
      return { guess: g };
    },
  },
};

function nextTurn(s, from) {
  for (let i = 1; i <= s.order.length; i++) {
    const t = (from + i) % s.order.length;
    if (!s.out.includes(s.order[t])) return t;
  }
  return from;
}

export default plugin;
