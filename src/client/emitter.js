// Kleiner Ereignis-Verteiler.
export function emitter() {
  const handlers = new Map();
  return {
    on(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
      return () => handlers.get(type)?.delete(fn);
    },
    emit(type, data) {
      for (const fn of handlers.get(type) || []) {
        try { fn(data); } catch (e) { console.error(e); }
      }
    },
  };
}
