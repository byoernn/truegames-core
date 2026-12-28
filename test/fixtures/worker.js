// Test-Worker für Miniflare: Zahlenraten auf dem Online-Kern.
import zahlenraten from '../../examples/zahlenraten/plugin.js';
import { createGameRoom, createGameWorker, Gate } from '../../src/server/index.js';
// Option crash: Programmierfehler im Plugin beim Anlegen
const plugin = { ...zahlenraten, options: (o, c) => (o.crash ? undefined.geheim : zahlenraten.options(o, c)) };
export class GameRoom extends createGameRoom(plugin, { limits: { aiDelayMs: 50 } }) {}
export { Gate };
export default createGameWorker({ plugin });
