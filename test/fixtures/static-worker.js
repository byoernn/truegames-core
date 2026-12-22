// Test-Worker eines Spiels ohne Online-Teil (kein GameRoom, kein Gate): nur die Diagnose-Route.
import { handleDiag } from '../../src/server/index.js';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/diag') return handleDiag(request, env, { service: 'bildpuzzelei' });
    return new Response('not_found', { status: 404 });
  },
};
