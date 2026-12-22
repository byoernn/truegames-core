// Speicher eines GameRoom im SQLite des Durable Object (docs/architektur.md, Kapitel 8.4).
// Eine Zeile game, eine Zeile pro Sitz, eine Zeile pro Zug.
// Tabellen entstehen erst beim Anlegen: eine Abfrage nach einem unbekannten Code hinterlässt keinen Speicher.
export function sqliteStore(sql) {
  let ready = false;
  const ensure = () => {
    if (ready) return;
    sql.exec(`CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS seats (seat INTEGER PRIMARY KEY, data TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS moves (ply INTEGER PRIMARY KEY, seq INTEGER NOT NULL, entry TEXT NOT NULL, at INTEGER NOT NULL)`);
    ready = true;
  };
  const exists = () => ready || sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game'`).toArray().length > 0;
  return {
    async load() {
      if (!exists()) return null;
      ready = true;
      const g = sql.exec('SELECT data FROM game WHERE id = 1').toArray()[0];
      if (!g) return null;
      return {
        game: JSON.parse(g.data),
        seats: sql.exec('SELECT data FROM seats ORDER BY seat').toArray().map((r) => JSON.parse(r.data)),
        moves: sql.exec('SELECT ply, seq, entry, at FROM moves ORDER BY ply').toArray().map((r) => ({ ply: r.ply, seq: r.seq, entry: JSON.parse(r.entry), at: r.at })),
      };
    },
    async saveGame(game) {
      ensure();
      sql.exec('INSERT INTO game (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', JSON.stringify(game));
    },
    async saveSeats(seats) {
      ensure();
      for (const s of seats) sql.exec('INSERT INTO seats (seat, data) VALUES (?, ?) ON CONFLICT(seat) DO UPDATE SET data = excluded.data', s.seat, JSON.stringify(s));
    },
    async appendMove({ ply, seq, entry, at }) {
      ensure();
      sql.exec('INSERT OR REPLACE INTO moves (ply, seq, entry, at) VALUES (?, ?, ?, ?)', ply, seq, JSON.stringify(entry), at);
    },
    async dropMovesFrom(ply) {
      ensure();
      sql.exec('DELETE FROM moves WHERE ply >= ?', ply);
    },
    async clear() {
      if (!exists()) return;
      sql.exec('DROP TABLE IF EXISTS moves');
      sql.exec('DROP TABLE IF EXISTS seats');
      sql.exec('DROP TABLE IF EXISTS game');
      ready = false;
    },
  };
}
