// Test-Worker für Miniflare: Zahlenraten auf dem Online-Kern.
import plugin from '../../examples/zahlenraten/plugin.js';
import { createGameRoom, createGameWorker, Gate } from '../../src/server/index.js';
export class GameRoom extends createGameRoom(plugin, { limits: { aiDelayMs: 50 } }) {}
export { Gate };
export default createGameWorker({ plugin });
