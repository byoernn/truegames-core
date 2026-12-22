// Einstieg des Workers truegames-id (wrangler: main = id/src/index.js).
// Ein Worker-Modul darf nur Handler und Klassen exportieren.
import { createIdWorker } from './worker.js';
export { IdService } from './worker.js';
export { Account, LoginIndex, Ticket, Limiter } from './objects.js';
export default createIdWorker();
