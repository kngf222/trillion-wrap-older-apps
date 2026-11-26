import { createServer as createHttpServer } from "node:http";
import { networkInterfaces } from "node:os";
import { createServer as createViteServer } from "vite";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT || 3007);
const HOST = "0.0.0.0";
const RANKS = [
  ["2", 2],
  ["3", 3],
  ["4", 4],
  ["5", 5],
  ["6", 6],
  ["7", 7],
  ["8", 8],
  ["9", 9],
  ["T", 10],
  ["J", 11],
  ["Q", 12],
  ["K", 13],
  ["A", 14],
];
const SUITS = [
  ["S", "spades"],
  ["H", "hearts"],
  ["D", "diamonds"],
  ["C", "clubs"],
];
const STREET_ORDER = ["preflop", "flop", "turn", "river"];
const HAND_NAMES = [
  "High Card",
  "Pair",
  "Two Pair",
  "Three of a Kind",
  "Straight",
  "Flush",
  "Full House",
  "Four of a Kind",
  "Straight Flush",
];

function createId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function makeDeck() {
  return SUITS.flatMap(([suit, suitName]) =>
    RANKS.map(([rank, value]) => ({
      rank,
      suit,
      suitName,
      value,
      code: `${rank}${suit}`,
    })),
  );
}

function shuffle(cards) {
  const deck = [...cards];
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.getRandomValues(new Uint32Array(1))[0] % (index + 1);
    [deck[index], deck[swapIndex]] = [deck[swapIndex], deck[index]];
  }
  return deck;
}

function clampNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeConfig(input = {}) {
  const startingChips = Math.max(100, Math.round(clampNumber(input.startingChips, 1000)));
  const smallBlind = Math.max(1, Math.round(clampNumber(input.smallBlind, 10)));
  const bigBlind = Math.max(smallBlind, Math.round(clampNumber(input.bigBlind, smallBlind * 2)));
  const blindIncrease = Math.max(0, clampNumber(input.blindIncrease, 0));
  const blindMode = input.blindMode === "multiplier" ? "multiplier" : "fixed";

  return {
    startingChips,
    smallBlind,
    bigBlind,
    blindMode,
    blindIncrease,
  };
}

function nextBlinds(config, smallBlind, bigBlind) {
  if (config.blindMode === "multiplier") {
    const multiplier = Math.max(1, clampNumber(config.blindIncrease, 1));
    return {
      smallBlind: Math.max(1, Math.round(smallBlind * multiplier)),
      bigBlind: Math.max(1, Math.round(bigBlind * multiplier)),
    };
  }

  const increase = Math.max(0, Math.round(clampNumber(config.blindIncrease, 0)));
  return {
    smallBlind: smallBlind + increase,
    bigBlind: bigBlind + increase * 2,
  };
}

function createInitialGame() {
  const config = normalizeConfig();
  return {
    phase: "lobby",
    config,
    players: [],
    hostId: null,
    deck: [],
    holeCards: {},
    revealedCards: {},
    communityCards: [],
    dealerIndex: -1,
    smallBlindIndex: -1,
    bigBlindIndex: -1,
    activeIndex: -1,
    pot: 0,
    pots: [],
    currentBet: 0,
    minRaise: config.bigBlind,
    street: "preflop",
    handNumber: 0,
    smallBlind: config.smallBlind,
    bigBlind: config.bigBlind,
    result: null,
    eventLog: [],
  };
}

const game = createInitialGame();
const sockets = new Map();

function publicPlayer(player) {
  const holeCards = game.holeCards[player.id] || [];
  const cardsRevealed = Boolean(game.revealedCards[player.id] && holeCards.length);

  return {
    id: player.id,
    name: player.name,
    chips: player.chips,
    currentBet: player.currentBet,
    totalCommitted: player.totalCommitted,
    folded: player.folded,
    allIn: player.allIn,
    eliminated: player.eliminated,
    connected: player.connected,
    avatar: player.name.slice(0, 2).toUpperCase(),
    hasCards: Boolean(holeCards.length),
    cardsRevealed,
    publicHoleCards: cardsRevealed ? holeCards : [],
  };
}

function publicState() {
  return {
    phase: game.phase,
    config: game.config,
    players: game.players.map(publicPlayer),
    hostId: game.hostId,
    communityCards: game.communityCards,
    dealerIndex: game.dealerIndex,
    smallBlindIndex: game.smallBlindIndex,
    bigBlindIndex: game.bigBlindIndex,
    activeIndex: game.activeIndex,
    pot: game.pot,
    pots: game.pots,
    currentBet: game.currentBet,
    minRaise: game.minRaise,
    street: game.street,
    handNumber: game.handNumber,
    smallBlind: game.smallBlind,
    bigBlind: game.bigBlind,
    result: game.result,
    eventLog: game.eventLog.slice(-8),
  };
}

function snapshotFor(playerId) {
  return {
    type: "snapshot",
    state: publicState(),
    you: playerId
      ? {
          playerId,
          isHost: playerId === game.hostId,
          holeCards: game.holeCards[playerId] || [],
          cardsRevealed: Boolean(game.revealedCards[playerId]),
        }
      : null,
  };
}

function kickedMessage(playerName) {
  return {
    type: "kicked",
    message: `${playerName} was removed from the table by the host.`,
  };
}

function send(ws, message) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(message));
  }
}

function broadcast() {
  for (const [ws, playerId] of sockets) {
    send(ws, snapshotFor(playerId));
  }
}

function notifyKickedPlayer(playerId, playerName) {
  for (const [ws, connectedPlayerId] of sockets) {
    if (connectedPlayerId !== playerId) continue;
    sockets.set(ws, null);
    send(ws, kickedMessage(playerName));
    send(ws, snapshotFor(null));
  }
}

function addEvent(text, kind = "info", actorId = null) {
  game.eventLog.push({
    id: createId("event"),
    kind,
    actorId,
    text,
    at: new Date().toISOString(),
  });
}

function assignHost() {
  const connected = game.players.find((player) => player.connected);
  game.hostId = game.hostId && game.players.some((player) => player.id === game.hostId && player.connected)
    ? game.hostId
    : connected?.id || game.players[0]?.id || null;
}

function activePlayerCount(players = game.players) {
  return players.filter((player) => !player.eliminated && player.chips > 0).length;
}

function nextActiveIndex(players, fromIndex, predicate = (player) => !player.eliminated && player.chips > 0) {
  if (!players.some(predicate)) return -1;

  for (let step = 1; step <= players.length; step += 1) {
    const candidate = (((fromIndex + step) % players.length) + players.length) % players.length;
    if (predicate(players[candidate])) return candidate;
  }

  return -1;
}

function actionEligible(player) {
  return !player.eliminated && !player.folded && !player.allIn && player.chips > 0;
}

function contender(player) {
  return !player.eliminated && !player.folded && Boolean(game.holeCards[player.id]?.length);
}

function postBlind(index, amount) {
  const player = game.players[index];
  const payment = Math.min(player.chips, amount);
  player.chips -= payment;
  player.currentBet += payment;
  player.totalCommitted += payment;
  player.allIn = player.chips === 0;
  game.pot += payment;
}

function resetPlayerForHand(player) {
  player.currentBet = 0;
  player.totalCommitted = 0;
  player.folded = false;
  player.allIn = false;
  player.hasActed = false;
  player.eliminated = player.chips <= 0;
}

function startHand({ advanceBlinds = false } = {}) {
  if (activePlayerCount() < 2) {
    game.phase = "finished";
    game.activeIndex = -1;
    game.result = {
      type: "game-over",
      winners: game.players.filter((player) => player.chips > 0).map((player) => ({ playerId: player.id, name: player.name })),
    };
    addEvent("Game over.", "win");
    return;
  }

  if (advanceBlinds && game.handNumber > 0) {
    const blinds = nextBlinds(game.config, game.smallBlind, game.bigBlind);
    game.smallBlind = blinds.smallBlind;
    game.bigBlind = blinds.bigBlind;
  }

  game.players.forEach(resetPlayerForHand);
  game.deck = shuffle(makeDeck());
  game.holeCards = {};
  game.revealedCards = {};
  game.communityCards = [];
  game.currentBet = game.bigBlind;
  game.minRaise = game.bigBlind;
  game.pot = 0;
  game.pots = [];
  game.result = null;
  game.street = "preflop";
  game.phase = "playing";
  game.handNumber += 1;

  game.dealerIndex = nextActiveIndex(game.players, game.dealerIndex);
  const aliveCount = activePlayerCount();
  game.smallBlindIndex = aliveCount === 2 ? game.dealerIndex : nextActiveIndex(game.players, game.dealerIndex);
  game.bigBlindIndex = nextActiveIndex(game.players, game.smallBlindIndex);

  for (const player of game.players) {
    if (!player.eliminated && player.chips > 0) {
      game.holeCards[player.id] = [game.deck.pop(), game.deck.pop()];
    }
  }

  postBlind(game.smallBlindIndex, game.smallBlind);
  postBlind(game.bigBlindIndex, game.bigBlind);

  game.activeIndex = aliveCount === 2
    ? game.smallBlindIndex
    : nextActiveIndex(game.players, game.bigBlindIndex, actionEligible);
  addEvent(`Hand ${game.handNumber} started. Blinds ${game.smallBlind}/${game.bigBlind}.`, "deal");
}

function configureTable(config) {
  if (game.phase !== "lobby") return;
  game.config = normalizeConfig(config);
  game.smallBlind = game.config.smallBlind;
  game.bigBlind = game.config.bigBlind;
  game.minRaise = game.config.bigBlind;
  addEvent("Table settings updated.", "settings");
}

function joinPlayer({ playerId, name }) {
  const cleanName = String(name || "").trim().slice(0, 24) || "Player";
  let player = playerId ? game.players.find((candidate) => candidate.id === playerId) : null;

  if (player) {
    player.name = cleanName;
    player.connected = true;
  } else {
    const sittingOutCurrentHand = game.phase !== "lobby" && game.phase !== "finished";
    player = {
      id: createId("player"),
      name: cleanName,
      chips: game.config.startingChips,
      currentBet: 0,
      totalCommitted: 0,
      folded: sittingOutCurrentHand,
      allIn: false,
      eliminated: sittingOutCurrentHand,
      connected: true,
      hasActed: false,
    };
    game.players.push(player);
    addEvent(`${player.name} joined.`, "join", player.id);
  }

  if (!game.hostId) game.hostId = player.id;
  assignHost();
  return player.id;
}

function removeDisconnectedPlayer(playerId) {
  const stillConnected = [...sockets.values()].includes(playerId);
  if (stillConnected) return;

  const player = game.players.find((candidate) => candidate.id === playerId);
  if (player) {
    player.connected = false;
    addEvent(`${player.name} disconnected.`, "disconnect", player.id);
  }
  assignHost();
}

function requireHost(playerId) {
  return playerId && playerId === game.hostId;
}

function rebaseIndexAfterRemoval(currentIndex, removedIndex) {
  if (currentIndex < 0) return -1;
  if (currentIndex === removedIndex) return -1;
  return currentIndex > removedIndex ? currentIndex - 1 : currentIndex;
}

function kickPlayer(hostId, targetPlayerId) {
  if (!requireHost(hostId) || hostId === targetPlayerId) return;

  const removedIndex = game.players.findIndex((player) => player.id === targetPlayerId);
  if (removedIndex < 0) return;

  const [removedPlayer] = game.players.splice(removedIndex, 1);
  const removedWasActive = game.activeIndex === removedIndex;
  const previousActionIndex = game.players.length === 0 ? -1 : (removedIndex - 1 + game.players.length) % game.players.length;

  delete game.holeCards[targetPlayerId];
  delete game.revealedCards[targetPlayerId];
  notifyKickedPlayer(targetPlayerId, removedPlayer.name);

  game.dealerIndex = rebaseIndexAfterRemoval(game.dealerIndex, removedIndex);
  game.smallBlindIndex = rebaseIndexAfterRemoval(game.smallBlindIndex, removedIndex);
  game.bigBlindIndex = rebaseIndexAfterRemoval(game.bigBlindIndex, removedIndex);
  game.activeIndex = removedWasActive
    ? previousActionIndex
    : rebaseIndexAfterRemoval(game.activeIndex, removedIndex);

  addEvent(`${removedPlayer.name} was removed by the host.`, "kick", removedPlayer.id);
  assignHost();

  if (game.phase === "playing") {
    const contenders = game.players.filter(contender);
    if (contenders.length <= 1 || removedWasActive || bettingRoundComplete()) {
      settleOrAdvance();
    }
  }

  if (game.players.length < 2 && (game.phase === "lobby" || game.phase === "showdown")) {
    game.activeIndex = -1;
  }
}

function toggleReveal(playerId) {
  const player = game.players.find((candidate) => candidate.id === playerId);
  const hasCards = Boolean(game.holeCards[playerId]?.length);
  if (!player || !hasCards) return;

  const canRevealAfterHand = game.phase === "showdown" || game.phase === "finished";
  if (!canRevealAfterHand) return;

  game.revealedCards[playerId] = !game.revealedCards[playerId];
  addEvent(`${player.name} ${game.revealedCards[playerId] ? "showed" : "hid"} their cards.`, "reveal", player.id);
}

function resetGame() {
  const next = createInitialGame();
  Object.assign(game, next, {
    players: game.players.map((player) => ({
      ...player,
      chips: next.config.startingChips,
      currentBet: 0,
      totalCommitted: 0,
      folded: false,
      allIn: false,
      eliminated: false,
      hasActed: false,
    })),
    hostId: game.hostId,
  });
  addEvent("Table reset.", "reset");
}

function startGame() {
  if (game.players.filter((player) => player.connected).length < 2) {
    addEvent("Need at least two connected players to start.", "warning");
    return;
  }

  game.players = game.players.map((player) => ({
    ...player,
    chips: game.config.startingChips,
    currentBet: 0,
    totalCommitted: 0,
    folded: false,
    allIn: false,
    eliminated: false,
    hasActed: false,
  }));
  game.smallBlind = game.config.smallBlind;
  game.bigBlind = game.config.bigBlind;
  game.dealerIndex = -1;
  game.handNumber = 0;
  startHand();
}

function resetActedAfterAggression(actorId) {
  for (const player of game.players) {
    if (actionEligible(player)) {
      player.hasActed = player.id === actorId;
    }
  }
}

function commitChips(player, amount) {
  const payment = Math.min(player.chips, Math.max(0, Math.round(amount)));
  player.chips -= payment;
  player.currentBet += payment;
  player.totalCommitted += payment;
  player.allIn = player.chips === 0;
  game.pot += payment;
  return payment;
}

function applyPlayerAction(playerId, action, amount = 0) {
  if (game.phase !== "playing") return;
  const player = game.players[game.activeIndex];
  if (!player || player.id !== playerId || !actionEligible(player)) return;

  const previousBet = game.currentBet;

  if (action === "fold") {
    player.folded = true;
    player.hasActed = true;
    addEvent(`${player.name} folded.`, "fold", player.id);
  }

  if (action === "checkCall") {
    const needed = Math.max(0, game.currentBet - player.currentBet);
    const paid = commitChips(player, needed);
    player.hasActed = true;
    addEvent(needed === 0 ? `${player.name} checked.` : `${player.name} called ${paid}.`, needed === 0 ? "check" : "call", player.id);
  }

  if (action === "raise") {
    const raiseBy = Math.max(game.minRaise, Math.round(clampNumber(amount, game.minRaise)));
    const targetBet = game.currentBet + raiseBy;
    const needed = Math.max(0, targetBet - player.currentBet);
    const paid = commitChips(player, needed);

    if (player.currentBet > previousBet) {
      game.minRaise = Math.max(game.minRaise, player.currentBet - previousBet);
      game.currentBet = player.currentBet;
      resetActedAfterAggression(player.id);
      addEvent(`${player.name} raised ${paid}.`, "raise", player.id);
    } else {
      player.hasActed = true;
      addEvent(`${player.name} went all-in for ${paid}.`, "allIn", player.id);
    }
  }

  if (action === "allIn") {
    const paid = commitChips(player, player.chips);
    if (player.currentBet > previousBet) {
      game.minRaise = Math.max(game.minRaise, player.currentBet - previousBet);
      game.currentBet = player.currentBet;
      resetActedAfterAggression(player.id);
    } else {
      player.hasActed = true;
    }
    addEvent(`${player.name} moved all-in for ${paid}.`, "allIn", player.id);
  }

  settleOrAdvance();
}

function bettingRoundComplete() {
  const actors = game.players.filter(actionEligible);
  if (actors.length === 0) return true;
  return actors.every((player) => player.hasActed && player.currentBet === game.currentBet);
}

function resetStreetBets() {
  for (const player of game.players) {
    player.currentBet = 0;
    player.hasActed = false;
  }
  game.currentBet = 0;
  game.minRaise = game.bigBlind;
}

function dealCommunity(count) {
  for (let index = 0; index < count; index += 1) {
    game.communityCards.push(game.deck.pop());
  }
}

function beginStreet(street) {
  game.street = street;
  resetStreetBets();
  if (street === "flop") dealCommunity(3);
  if (street === "turn" || street === "river") dealCommunity(1);
  game.activeIndex = nextActiveIndex(game.players, game.dealerIndex, actionEligible);
  addEvent(`${street[0].toUpperCase()}${street.slice(1)} dealt.`, "deal");
}

function advanceStreetOrShowdown() {
  const activeActors = game.players.filter(actionEligible);
  if (activeActors.length <= 1 && game.players.filter(contender).length > 1) {
    while (game.communityCards.length < 5) {
      dealCommunity(game.communityCards.length === 0 ? 3 : 1);
    }
    settleShowdown();
    return;
  }

  const streetIndex = STREET_ORDER.indexOf(game.street);
  if (streetIndex >= 0 && streetIndex < STREET_ORDER.length - 1) {
    beginStreet(STREET_ORDER[streetIndex + 1]);
    return;
  }

  settleShowdown();
}

function settleOrAdvance() {
  const contenders = game.players.filter(contender);
  if (contenders.length === 0) {
    game.phase = "finished";
    game.activeIndex = -1;
    game.result = { type: "game-over", winners: [] };
    addEvent("No active players remain.", "warning");
    return;
  }

  if (contenders.length === 1) {
    settleFoldWin(contenders[0]);
    return;
  }

  if (bettingRoundComplete()) {
    advanceStreetOrShowdown();
    return;
  }

  game.activeIndex = nextActiveIndex(game.players, game.activeIndex, actionEligible);
}

function buildPots() {
  const levels = [...new Set(game.players.map((player) => player.totalCommitted).filter((amount) => amount > 0))].sort((a, b) => a - b);
  const pots = [];
  let previous = 0;

  for (const level of levels) {
    const contributors = game.players.filter((player) => player.totalCommitted >= level);
    const eligible = contributors.filter((player) => !player.folded && game.holeCards[player.id]?.length);
    const amount = (level - previous) * contributors.length;
    if (amount > 0 && eligible.length > 0) {
      pots.push({
        amount,
        eligibleIds: eligible.map((player) => player.id),
      });
    }
    previous = level;
  }

  const allocated = pots.reduce((sum, pot) => sum + pot.amount, 0);
  const deadMoney = game.pot - allocated;
  if (deadMoney > 0) {
    const eligibleIds = game.players.filter((player) => !player.folded && game.holeCards[player.id]?.length).map((player) => player.id);
    if (eligibleIds.length > 0) {
      if (pots.length > 0) {
        pots[0].amount += deadMoney;
      } else {
        pots.push({ amount: deadMoney, eligibleIds });
      }
    }
  }

  return pots;
}

function settleFoldWin(winner) {
  const amount = game.pot;
  winner.chips += amount;
  game.pot = 0;
  game.phase = "showdown";
  game.activeIndex = -1;
  game.pots = [{ amount, eligibleIds: [winner.id] }];
  game.result = {
    type: "fold",
    awards: [{ playerId: winner.id, name: winner.name, amount, handName: "Last Player Standing" }],
    evaluatedHands: [],
  };
  addEvent(`${winner.name} wins ${amount}.`, "win", winner.id);
  markEliminated();
}

function settleShowdown() {
  const pots = buildPots();
  const evaluatedHands = game.players
    .filter((player) => !player.folded && game.holeCards[player.id]?.length)
    .map((player) => ({
      playerId: player.id,
      name: player.name,
      hand: bestHand([...(game.holeCards[player.id] || []), ...game.communityCards]),
    }));

  for (const entry of evaluatedHands) {
    game.revealedCards[entry.playerId] = true;
  }

  const awards = [];
  for (const pot of pots) {
    const eligibleHands = evaluatedHands.filter((entry) => pot.eligibleIds.includes(entry.playerId));
    const winners = bestEntries(eligibleHands);
    const share = Math.floor(pot.amount / winners.length);
    let remainder = pot.amount % winners.length;

    for (const winner of winners) {
      const player = game.players.find((candidate) => candidate.id === winner.playerId);
      if (!player) continue;
      const amount = share + (remainder > 0 ? 1 : 0);
      remainder -= 1;
      player.chips += amount;
      awards.push({
        playerId: player.id,
        name: player.name,
        amount,
        handName: HAND_NAMES[winner.hand.score[0]],
        cards: winner.hand.cards,
      });
    }
  }

  game.pot = 0;
  game.phase = "showdown";
  game.activeIndex = -1;
  game.pots = pots;
  game.result = {
    type: "showdown",
    awards,
    evaluatedHands: evaluatedHands.map((entry) => ({
      playerId: entry.playerId,
      name: entry.name,
      handName: HAND_NAMES[entry.hand.score[0]],
    })),
  };
  addEvent(`Showdown: ${awards.map((award) => `${award.name} wins ${award.amount}`).join(", ")}.`, "win", awards[0]?.playerId || null);
  markEliminated();
}

function markEliminated() {
  for (const player of game.players) {
    player.currentBet = 0;
    player.totalCommitted = 0;
    player.folded = false;
    player.allIn = false;
    player.hasActed = false;
    player.eliminated = player.chips <= 0;
  }
}

function compareScore(a, b) {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (a[index] || 0) - (b[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function bestEntries(entries) {
  if (entries.length === 0) return [];
  const best = entries.reduce((current, entry) => (compareScore(entry.hand.score, current.hand.score) > 0 ? entry : current), entries[0]);
  return entries.filter((entry) => compareScore(entry.hand.score, best.hand.score) === 0);
}

function combinations(cards, choose) {
  const results = [];
  const build = (start, combo) => {
    if (combo.length === choose) {
      results.push(combo);
      return;
    }
    for (let index = start; index < cards.length; index += 1) {
      build(index + 1, [...combo, cards[index]]);
    }
  };
  build(0, []);
  return results;
}

function bestHand(cards) {
  return combinations(cards, 5).map(rankFiveCards).reduce((best, candidate) => (
    compareScore(candidate.score, best.score) > 0 ? candidate : best
  ));
}

function rankFiveCards(cards) {
  const values = cards.map((card) => card.value).sort((a, b) => b - a);
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);

  const grouped = [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || b.value - a.value);
  const flush = cards.every((card) => card.suit === cards[0].suit);
  const straightHigh = getStraightHigh(values);

  if (flush && straightHigh) return { score: [8, straightHigh], cards };

  if (grouped[0].count === 4) {
    const kicker = grouped.find((group) => group.count === 1).value;
    return { score: [7, grouped[0].value, kicker], cards };
  }

  if (grouped[0].count === 3 && grouped[1].count === 2) {
    return { score: [6, grouped[0].value, grouped[1].value], cards };
  }

  if (flush) return { score: [5, ...values], cards };
  if (straightHigh) return { score: [4, straightHigh], cards };

  if (grouped[0].count === 3) {
    const kickers = grouped.filter((group) => group.count === 1).map((group) => group.value).sort((a, b) => b - a);
    return { score: [3, grouped[0].value, ...kickers], cards };
  }

  if (grouped[0].count === 2 && grouped[1].count === 2) {
    const pairs = grouped.filter((group) => group.count === 2).map((group) => group.value).sort((a, b) => b - a);
    const kicker = grouped.find((group) => group.count === 1).value;
    return { score: [2, ...pairs, kicker], cards };
  }

  if (grouped[0].count === 2) {
    const kickers = grouped.filter((group) => group.count === 1).map((group) => group.value).sort((a, b) => b - a);
    return { score: [1, grouped[0].value, ...kickers], cards };
  }

  return { score: [0, ...values], cards };
}

function getStraightHigh(values) {
  const unique = [...new Set(values)].sort((a, b) => b - a);
  if (unique.join(",") === "14,5,4,3,2") return 5;
  if (unique.length !== 5) return 0;
  return unique[0] - unique[4] === 4 ? unique[0] : 0;
}

function localUrls() {
  const urls = [`http://localhost:${PORT}`];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) {
        urls.push(`http://${entry.address}:${PORT}`);
      }
    }
  }
  return urls;
}

const vite = await createViteServer({
  server: { middlewareMode: true, host: HOST },
  appType: "spa",
});

const httpServer = createHttpServer((request, response) => {
  vite.middlewares(request, response, () => {
    response.statusCode = 404;
    response.end("Not found");
  });
});

const wsServer = new WebSocketServer({ server: httpServer, path: "/ws" });

wsServer.on("connection", (ws) => {
  sockets.set(ws, null);
  send(ws, snapshotFor(null));

  ws.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const currentPlayerId = sockets.get(ws);

    if (message.type === "join") {
      const playerId = joinPlayer(message);
      sockets.set(ws, playerId);
      broadcast();
      return;
    }

    if (!currentPlayerId) return;

    if (message.type === "configure" && requireHost(currentPlayerId)) {
      configureTable(message.config);
    }

    if (message.type === "startGame" && requireHost(currentPlayerId)) {
      startGame();
    }

    if (message.type === "nextHand" && requireHost(currentPlayerId) && game.phase === "showdown") {
      startHand({ advanceBlinds: true });
    }

    if (message.type === "reset" && requireHost(currentPlayerId)) {
      resetGame();
    }

    if (message.type === "kickPlayer" && requireHost(currentPlayerId)) {
      kickPlayer(currentPlayerId, message.playerId);
    }

    if (message.type === "toggleReveal") {
      toggleReveal(currentPlayerId);
    }

    if (message.type === "action") {
      applyPlayerAction(currentPlayerId, message.action, message.amount);
    }

    broadcast();
  });

  ws.on("close", () => {
    const playerId = sockets.get(ws);
    sockets.delete(ws);
    if (playerId) removeDisconnectedPlayer(playerId);
    broadcast();
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log("Local Poker running:");
  for (const url of localUrls()) {
    console.log(`  ${url}`);
  }
  console.log("Open the network URL on each phone while connected to the same Wi-Fi.");
});
