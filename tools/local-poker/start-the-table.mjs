// start-the-table.mjs
//
// Starts local-poker's own server (server/index.mjs, unchanged) as a process of its own and answers with where it is,
// then exits and leaves the server running: the "whole app as one tool" case. Reads {"port": 3007} on stdin (optional).
// Note: only the server is laid here. The app's screen (src/) was not copied (the Mac's UI guard refused the copy),
// so the address serves the WebSocket table at /ws and Vite answers the page without its screen code.

import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// POKER_APP_DIR points a direct run at the app's own folder; in a Trillion run the server is the one laid beside this file.
const here = process.env.POKER_APP_DIR || dirname(fileURLToPath(import.meta.url));
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = raw.trim() ? JSON.parse(raw) : {};
const port = Number(input.port) || 3007;

const started = Date.now();
const server = spawn(process.execPath, [join(here, "server/index.mjs")], { cwd: here, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"], detached: true });
let out = "";
let err = "";
server.stderr.on("data", (chunk) => { err += chunk; });
const answer = (value, code = 0) => { process.stdout.write(JSON.stringify(value) + "\n"); process.exit(code); };
server.on("exit", (code, signal) => answer({ started: false, why: `the server stopped (code ${code}, signal ${signal})`, server_errors: err.slice(-800) }, 1));
setTimeout(() => answer({ started: false, why: "no ready line within 20 s", server_output: out.slice(-400), server_errors: err.slice(-400) }, 1), 20000).unref();
server.stdout.on("data", (chunk) => {
  out += chunk;
  if (!out.includes("Open the network URL")) return;
  const urls = [...out.matchAll(/http:\/\/\S+/g)].map((match) => match[0]);
  server.stdout.destroy();
  server.stderr.destroy();
  server.removeAllListeners("exit");
  server.unref();
  answer({ started: true, pid: server.pid, address: `http://localhost:${port}`, table_socket: `ws://localhost:${port}/ws`, urls, seconds_to_ready: (Date.now() - started) / 1000 });
});
