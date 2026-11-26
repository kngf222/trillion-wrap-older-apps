// Stand-in for the ws package as local-poker's server uses it: new WebSocketServer({server, path}), its "connection"
// event, and each socket's readyState, send, "message" and "close". A connection is made in memory by connect(): the
// caller gets a client whose send() reaches the server as a message, and whose onmessage gets what the server sends.
import { EventEmitter } from "node:events";

let current = null;

export class WebSocketServer extends EventEmitter {
  constructor(options) { super(); this.options = options; current = this; }
}

export function connect() {
  if (!current) throw new Error("the server has made no WebSocketServer yet");
  const serverSide = new EventEmitter();
  const client = { onmessage: null, send(text) { queueMicrotask(() => serverSide.emit("message", Buffer.from(text))); }, close() { serverSide.emit("close"); } };
  serverSide.readyState = 1;
  serverSide.send = (text) => queueMicrotask(() => client.onmessage?.({ data: text }));
  current.emit("connection", serverSide);
  return client;
}
