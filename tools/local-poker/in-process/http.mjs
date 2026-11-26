// Stand-in for node:http as local-poker's server uses it: createServer(handler) and listen(port, host, ready).
// listen opens no socket (the tool sandbox refuses every listen); it only calls ready, so the server prints its ready line.
export function createServer(handler) {
  return {
    handler,
    listen(port, host, ready) { queueMicrotask(() => ready?.()); return this; },
    on() { return this; },
    close(done) { done?.(); },
  };
}
