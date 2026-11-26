// play-one-hand-in-process.mjs
//
// Plays one hand with local-poker's own game code (server/index.mjs, unchanged) inside this process, because the
// tool sandbox refuses every listen, so the server cannot open its port (measured Nov 26 2026: listen EPERM).
// Node module hooks (in-process/hooks.mjs) give server/index.mjs in-memory stand-ins for node:http, ws and vite;
// every rule of the game (deck, blinds, betting, showdown, pots) is the app's own code.
// Reads {"players": ["Ana", "Ben"], "starting_chips": 1000} on stdin (both optional). Every player checks or calls.

import { register } from "node:module";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = raw.trim() ? JSON.parse(raw) : {};
const names = Array.isArray(input.players) && input.players.length >= 2 ? input.players.slice(0, 8).map(String) : ["Ana", "Ben"];
const startingChips = Number(input.starting_chips) || 1000;

const started = Date.now();
// The server prints its ready lines with console.log; stdout carries only this tool's JSON answer.
console.log = (...parts) => process.stderr.write(parts.join(" ") + "\n");
register("./in-process/hooks.mjs", import.meta.url);
await import("./server/index.mjs");
const { connect } = await import("./in-process/ws.mjs");
const ready = Date.now();

const answer = (value, code = 0) => { process.stdout.write(JSON.stringify(value) + "\n"); process.exit(code); };
setTimeout(() => answer({ played: false, why: "no showdown within 20 s" }, 1), 20000).unref();

const seats = [];
const seat = (name) => new Promise((resolve) => {
  const client = connect();
  const me = { name, client, playerId: null, holeCards: [] };
  client.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type !== "snapshot") return;
    if (message.you) { me.playerId = message.you.playerId; me.holeCards = message.you.holeCards; }
    if (me.playerId) resolve(me);
    const state = message.state;
    if (state.phase === "showdown" || state.phase === "finished") return done(state);
    if (state.phase === "playing" && state.players[state.activeIndex]?.id === me.playerId) client.send(JSON.stringify({ type: "action", action: "checkCall" }));
  };
  client.send(JSON.stringify({ type: "join", name }));
  seats.push(me);
});

function done(state) {
  answer({
    played: true,
    seconds_to_ready: (ready - started) / 1000,
    seconds_total: (Date.now() - started) / 1000,
    community_cards: state.communityCards.map((card) => card.code),
    players: state.players.map((player) => ({ name: player.name, chips: player.chips, hole_cards: (seats.find((s) => s.playerId === player.id)?.holeCards ?? []).map((card) => card.code) })),
    result: state.result && { type: state.result.type, awards: state.result.awards.map((award) => ({ name: award.name, amount: award.amount, hand: award.handName })), hands: state.result.evaluatedHands?.map((hand) => ({ name: hand.name, hand: hand.handName })) },
    events: state.eventLog.map((event) => event.text),
  });
}

for (const name of names) await seat(name); // one at a time, so the first is the host
seats[0].client.send(JSON.stringify({ type: "configure", config: { startingChips } }));
seats[0].client.send(JSON.stringify({ type: "startGame" }));
