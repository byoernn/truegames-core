// Einstieg des Workers truegames-diag (wrangler: main = diag/src/index.js).
import { createDiagWorker } from './worker.js';
export { DiagService } from './worker.js';
export { Limiter } from '../../id/src/objects.js';
export default createDiagWorker();
