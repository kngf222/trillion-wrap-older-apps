// play-one-hand.mjs
//
// Plays one hand of local-poker with the app's own server, unchanged (server/index.mjs, copied byte for byte).
// Reads {"players": ["Ana", "Ben"], "starting_chips": 1000} on stdin (both optional). Starts the server on a free port,
// seats each player over the server's own /ws messages (join, configure, startGame, action), has every player
// check or call until the showdown, then stops the server and prints the result as JSON.
// The server binds 0.0.0.0 (its own HOST), so it is reachable on the local network for the few seconds it runs.

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// POKER_APP_DIR points a direct run at the app's own folder; in a Trillion run the server is the one laid beside this file.
const here = process.env.POKER_APP_DIR || dirname(fileURLToPath(import.meta.url));
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = raw.trim() ? JSON.parse(raw) : {};
const names = Array.isArray(input.players) && input.players.length >= 2 ? input.players.slice(0, 8).map(String) : ["Ana", "Ben"];
const startingChips = Number(input.starting_chips) || 1000;

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

const started = Date.now();
const port = await freePort();
// The server's own folder is the working folder: Vite reads vite.config.ts from it.
const server = spawn(process.execPath, [join(here, "server/index.mjs")], { cwd: here, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
let serverOut = "";
let serverErr = "";
server.stderr.on("data", (chunk) => { serverErr += chunk; });
const finish = (answer, code = 0) => {
  server.kill("SIGTERM");
  process.stdout.write(JSON.stringify(answer) + "\n");
  process.exit(code);
};
setTimeout(() => finish({ played: false, why: "no showdown within 30 s", server_output: serverOut.slice(-400), server_errors: serverErr.slice(-400) }, 1), 30000).unref();
server.on("exit", (code, signal) => finish({ played: false, why: `the server stopped (code ${code}, signal ${signal})`, server_output: serverOut.slice(-400), server_errors: serverErr.slice(-800) }, 1));

await new Promise((resolve) => server.stdout.on("data", (chunk) => { serverOut += chunk; if (serverOut.includes("Local Poker running:")) resolve(); }));
const ready = Date.now();

const seats = [];
const connect = (name) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const seat = { name, ws, playerId: null, holeCards: [], last: null };
  ws.addEventListener("open", () => { ws.send(JSON.stringify({ type: "join", name })); });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type !== "snapshot") return;
    seat.last = message.state;
    if (message.you) { seat.playerId = message.you.playerId; seat.holeCards = message.you.holeCards; seat.isHost = message.you.isHost; }
    if (seat.playerId) resolve(seat);
    onSnapshot(seat, message.state);
  });
  seats.push(seat);
});

let begun = false;
function onSnapshot(seat, state) {
  if (state.phase === "showdown" || state.phase === "finished") return done(state);
  if (state.phase === "playing" && state.players[state.activeIndex]?.id === seat.playerId) {
    seat.ws.send(JSON.stringify({ type: "action", action: "checkCall" }));
  }
}

let reported = false;
function done(state) {
  if (reported) return;
  reported = true;
  // Each player's own hole cards came only to their own connection, as the server intends.
  finish({
    played: true,
    port,
    seconds_to_ready: (ready - started) / 1000,
    seconds_total: (Date.now() - started) / 1000,
    community_cards: state.communityCards.map((card) => card.code),
    players: state.players.map((player) => ({ name: player.name, chips: player.chips, hole_cards: (seats.find((seat) => seat.playerId === player.id)?.holeCards ?? []).map((card) => card.code) })),
    result: state.result && { type: state.result.type, awards: state.result.awards.map((award) => ({ name: award.name, amount: award.amount, hand: award.handName })), hands: state.result.evaluatedHands?.map((hand) => ({ name: hand.name, hand: hand.handName })) },
    events: state.eventLog.map((event) => event.text),
  });
}

for (const name of names) await connect(name); // one at a time, so the first is the host
const host = seats[0];
host.ws.send(JSON.stringify({ type: "configure", config: { startingChips } }));
host.ws.send(JSON.stringify({ type: "startGame" }));
begun = true;
