// Server-Teil des Kerns für Cloudflare Workers (docs/architektur.md, Kapitel 5).
export { createGameRoom } from './game-room.js';
export { Gate, GATE_LIMITS } from './gate.js';
export { createGameWorker, handleDiag } from './worker.js';
export { RoomLogic, LIMITS } from './room-logic.js';
