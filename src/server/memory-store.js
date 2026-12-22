// Speicher im Arbeitsspeicher, gleiche Schnittstelle wie der SQLite-Speicher des GameRoom. Für Tests.
export function memoryStore() {
  let game = null, seats = [], moves = [];
  const copy = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  return {
    writes: 0,
    async load() { return game ? { game: copy(game), seats: copy(seats), moves: copy(moves) } : null; },
    async saveGame(g) { game = copy(g); this.writes++; },
    async saveSeats(s) { seats = copy(s); this.writes += s.length; },
    async appendMove(row) { moves.push(copy(row)); this.writes++; },
    async dropMovesFrom(ply) { const n = moves.length - ply; moves = moves.filter((m) => m.ply < ply); this.writes += Math.max(0, n); },
    async clear() { game = null; seats = []; moves = []; },
  };
}
