// Duel engine: sealed-bid delivery orders, deterministic from the seed.
// Rules: 30 orders, size 1-5, ceiling 8-28, cost 3/unit, start capacity 24 per
// playing, lowest valid bid wins, tie -> Seat A, sequence played twice seats swapped.
export const RULES = { orders: 30, minSize: 1, maxSize: 5, minCeiling: 8, maxCeiling: 28, costPerUnit: 3, startCapacity: 24, tiePrioritySeat: 'A' };

export function seedToInt(seed) {
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mulberry32(a) {
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rand = mulberry32(seedToInt(seed));
  const orders = [];
  for (let i = 0; i < RULES.orders; i++) {
    orders.push({
      index: i,
      size: RULES.minSize + Math.floor(rand() * (RULES.maxSize - RULES.minSize + 1)),
      ceiling: RULES.minCeiling + Math.floor(rand() * (RULES.maxCeiling - RULES.minCeiling + 1)),
    });
  }
  return orders;
}

// Why a bid counts or not. Returns { valid, reason }.
export function validateBid(bid, order, capacity) {
  const cost = order.size * RULES.costPerUnit;
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer' };
  if (capacity < order.size) return { valid: false, reason: `capacity ${capacity} < size ${order.size}` };
  if (bid <= cost) return { valid: false, reason: `bid ${bid} not above cost ${cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} above ceiling ${order.ceiling}` };
  return { valid: true, reason: 'valid' };
}

function playSequence(orders, seatBots) {
  // seatBots: { A: bot, B: bot }; each starts this playing with 24 capacity.
  const capacity = { A: RULES.startCapacity, B: RULES.startCapacity };
  const score = { A: 0, B: 0 };
  const history = [];
  const events = orders.map((order) => {
    const cost = order.size * RULES.costPerUnit;
    const bids = {};
    const checks = {};
    for (const seat of ['A', 'B']) {
      const visibleState = {
        orderIndex: order.index, ordersLeft: RULES.orders - order.index,
        order: { size: order.size, ceiling: order.ceiling }, cost,
        myCapacity: capacity[seat], myScore: score[seat], seat,
        history: history.map((h) => ({ ...h, bids: { ...h.bids } })),
      };
      let bid = null;
      let botError = null;
      try { bid = seatBots[seat].bid(visibleState); } catch (err) { bid = null; botError = err?.message ? String(err.message).slice(0, 60) : 'bot threw error'; }
      bids[seat] = bid === undefined ? null : bid;
      checks[seat] = botError ? { valid: false, reason: `error: ${botError}` } : validateBid(bids[seat], order, capacity[seat]);
    }
    let winnerSeat = null;
    let reason;
    const validSeats = ['A', 'B'].filter((s) => checks[s].valid);
    if (validSeats.length === 0) {
      reason = 'No valid bid — order goes to nobody';
    } else if (validSeats.length === 1) {
      winnerSeat = validSeats[0];
      reason = `Only valid bid (${seatBots[winnerSeat].name}); other: ${checks[winnerSeat === 'A' ? 'B' : 'A'].reason}`;
    } else if (bids.A === bids.B) {
      winnerSeat = RULES.tiePrioritySeat;
      reason = `Equal bids ${bids.A} — Seat ${RULES.tiePrioritySeat} priority decides`;
    } else {
      winnerSeat = bids.A < bids.B ? 'A' : 'B';
      reason = `Lowest valid bid wins: ${bids[winnerSeat]} beats ${bids[winnerSeat === 'A' ? 'B' : 'A']}`;
    }
    let earned = 0;
    if (winnerSeat) {
      earned = bids[winnerSeat] - cost;
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += earned;
    }
    const event = {
      orderIndex: order.index, size: order.size, ceiling: order.ceiling, cost,
      bids: { A: bids.A, B: bids.B },
      bidNotes: { A: checks.A.reason, B: checks.B.reason },
      winnerSeat, winnerBot: winnerSeat ? seatBots[winnerSeat].id : null,
      winnerName: winnerSeat ? seatBots[winnerSeat].name : null,
      earned, reason,
      capacityAfter: { A: capacity.A, B: capacity.B },
      scoreAfter: { A: score.A, B: score.B },
    };
    history.push({ orderIndex: order.index, size: order.size, ceiling: order.ceiling, bids: { ...bids }, winnerSeat });
    return event;
  });
  return { seats: { A: seatBots.A.id, B: seatBots.B.id }, seatNames: { A: seatBots.A.name, B: seatBots.B.name }, events, totals: { A: score.A, B: score.B } };
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export function hashLog(logWithoutHash) {
  const text = canonicalJson(logWithoutHash);
  let h1 = 0xdeadbeef ^ text.length, h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

// Full duel: same 30 orders twice, seats swapped in playing 2. Higher total wins.
export function runDuel(botA, botB, seed) {
  if (!botA || !botB || botA.id === botB.id) {
    throw new Error(`botA and botB must have distinct ids (got "${botA?.id}" vs "${botB?.id}")`);
  }
  const orders = generateOrders(seed);
  const playing1 = playSequence(orders, { A: botA, B: botB });
  const playing2 = playSequence(orders, { A: botB, B: botA });
  const totals = {
    [botA.id]: playing1.totals.A + playing2.totals.B,
    [botB.id]: playing1.totals.B + playing2.totals.A,
  };
  const winner = totals[botA.id] === totals[botB.id] ? null : (totals[botA.id] > totals[botB.id] ? botA.id : botB.id);
  const log = {
    format: 'botarena-duel-log/v1', seed: String(seed),
    bots: { A: botA.id, B: botB.id }, botNames: { A: botA.name, B: botB.name },
    tiePrioritySeat: RULES.tiePrioritySeat, rules: { ...RULES },
    orders, playings: [playing1, playing2], totals, winner,
    result: winner === null ? 'draw' : `winner:${winner}`,
  };
  log.hash = hashLog(log);
  log.shortHash = log.hash.slice(0, 12);
  return log;
}

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

// Import + verify: checks hash, shortHash, schema, seed-derived orders, and replayed event invariants.
export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (!log || typeof log !== 'object' || log.format !== 'botarena-duel-log/v1') throw new Error('not a botarena-duel-log/v1 file');
  const { hash, shortHash, ...rest } = log;
  if (typeof hash !== 'string' || hashLog(rest) !== hash) throw new Error('hash mismatch — log was altered');
  if (shortHash !== undefined && shortHash !== hash.slice(0, 12)) throw new Error('shortHash mismatch — log was altered');
  if (typeof log.seed !== 'string' || !log.seed) throw new Error('missing seed');
  if (!log.bots || typeof log.bots.A !== 'string' || typeof log.bots.B !== 'string' || log.bots.A === log.bots.B) throw new Error('invalid bot ids');
  if (canonicalJson(log.rules) !== canonicalJson(RULES)) throw new Error('rules do not match arena RULES');
  const expectedOrders = generateOrders(log.seed);
  if (canonicalJson(log.orders) !== canonicalJson(expectedOrders)) throw new Error('orders do not match seed');
  if (!Array.isArray(log.playings) || log.playings.length !== 2) throw new Error('log must hold 2 playings');
  const expectedSeats = [
    { A: log.bots.A, B: log.bots.B },
    { A: log.bots.B, B: log.bots.A },
  ];
  for (let p = 0; p < 2; p++) {
    const pl = log.playings[p];
    if (!pl || !pl.seats || pl.seats.A !== expectedSeats[p].A || pl.seats.B !== expectedSeats[p].B) throw new Error(`playing ${p + 1} seats mismatch`);
    if (!Array.isArray(pl.events) || pl.events.length !== RULES.orders) throw new Error(`playing ${p + 1} must hold ${RULES.orders} events`);
    const cap = { A: RULES.startCapacity, B: RULES.startCapacity };
    const score = { A: 0, B: 0 };
    for (let i = 0; i < RULES.orders; i++) {
      const ord = expectedOrders[i];
      const ev = pl.events[i];
      if (!ev || ev.orderIndex !== i || ev.size !== ord.size || ev.ceiling !== ord.ceiling) throw new Error(`playing ${p + 1} order ${i + 1} mismatch`);
      if (!ev.bids || !('A' in ev.bids) || !('B' in ev.bids)) throw new Error(`playing ${p + 1} order ${i + 1} missing bids`);
      const cost = ord.size * RULES.costPerUnit;
      const cA = validateBid(ev.bids.A, ord, cap.A);
      const cB = validateBid(ev.bids.B, ord, cap.B);
      let wSeat = null;
      if (cA.valid && !cB.valid) wSeat = 'A';
      else if (!cA.valid && cB.valid) wSeat = 'B';
      else if (cA.valid && cB.valid) wSeat = ev.bids.A === ev.bids.B ? RULES.tiePrioritySeat : (ev.bids.A < ev.bids.B ? 'A' : 'B');
      const earned = wSeat ? ev.bids[wSeat] - cost : 0;
      if (wSeat) { cap[wSeat] -= ord.size; score[wSeat] += earned; }
      if (ev.winnerSeat !== wSeat || ev.earned !== earned) throw new Error(`playing ${p + 1} order ${i + 1} outcome tampered`);
      if (!ev.capacityAfter || ev.capacityAfter.A !== cap.A || ev.capacityAfter.B !== cap.B) throw new Error(`playing ${p + 1} order ${i + 1} capacity mismatch`);
      if (!ev.scoreAfter || ev.scoreAfter.A !== score.A || ev.scoreAfter.B !== score.B) throw new Error(`playing ${p + 1} order ${i + 1} score mismatch`);
    }
    if (!pl.totals || pl.totals.A !== score.A || pl.totals.B !== score.B) throw new Error(`playing ${p + 1} totals mismatch`);
  }
  const expA = log.playings[0].totals.A + log.playings[1].totals.B;
  const expB = log.playings[0].totals.B + log.playings[1].totals.A;
  if (!log.totals || log.totals[log.bots.A] !== expA || log.totals[log.bots.B] !== expB) throw new Error('duel totals mismatch');
  const expWinner = expA === expB ? null : (expA > expB ? log.bots.A : log.bots.B);
  const expResult = expWinner === null ? 'draw' : `winner:${expWinner}`;
  if (log.winner !== expWinner || log.result !== expResult) throw new Error('duel winner mismatch');
  return log;
}

// Round-robin: every pair, both seat orders, league points 3/1/0, average score.
export function roundRobinLeaderboard(bots, baseSeed) {
  const table = new Map(bots.map((b) => [b.id, { id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0 }]));
  const matches = [];
  let pairIndex = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        const seed = `${baseSeed}-${pairIndex}${first === bots[i] ? 'a' : 'b'}`;
        const log = runDuel(first, second, seed);
        matches.push({ seed, a: first.id, b: second.id, aName: first.name, bName: second.name, scoreA: log.totals[first.id], scoreB: log.totals[second.id], winner: log.winner, hash: log.shortHash });
        const rowA = table.get(first.id), rowB = table.get(second.id);
        rowA.played++; rowB.played++;
        rowA.scoreFor += log.totals[first.id]; rowA.scoreAgainst += log.totals[second.id];
        rowB.scoreFor += log.totals[second.id]; rowB.scoreAgainst += log.totals[first.id];
        if (log.winner === null) { rowA.draws++; rowB.draws++; rowA.points++; rowB.points++; }
        else if (log.winner === first.id) { rowA.wins++; rowB.losses++; rowA.points += 3; }
        else { rowB.wins++; rowA.losses++; rowB.points += 3; }
      }
      pairIndex++;
    }
  }
  const rows = [...table.values()].map((r) => ({ ...r, avgScore: r.played ? +(r.scoreFor / r.played).toFixed(1) : 0 }));
  rows.sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { rows, matches };
}

// Version X vs Y against the same opponents on the same seeds; list changed orders.
export function compareBotVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;
  for (const opponent of opponents) {
    let scoreX = 0, scoreY = 0, oppVsX = 0, oppVsY = 0;
    for (const seed of seeds) {
      const logX = runDuel(botX, opponent, seed);
      const logY = runDuel(botY, opponent, seed);
      scoreX += logX.totals[botX.id]; oppVsX += logX.totals[opponent.id];
      scoreY += logY.totals[botY.id]; oppVsY += logY.totals[opponent.id];
      if (logX.winner === botX.id) winsX++; else if (logX.winner === null) drawsX++;
      if (logY.winner === botY.id) winsY++; else if (logY.winner === null) drawsY++;
      for (let p = 0; p < 2; p++) {
        for (let e = 0; e < RULES.orders; e++) {
          const ex = logX.playings[p].events[e], ey = logY.playings[p].events[e];
          const outcomeX = ex.winnerBot === botX.id ? 'won' : ex.winnerBot === opponent.id ? 'lost' : 'nobody';
          const outcomeY = ey.winnerBot === botY.id ? 'won' : ey.winnerBot === opponent.id ? 'lost' : 'nobody';
          if (outcomeX !== outcomeY) {
            changedOrders.push({
              opponent: opponent.name, seed: String(seed), playing: p + 1, orderIndex: e,
              size: ex.size, ceiling: ex.ceiling,
              x: `${outcomeX}${outcomeX === 'won' ? ' +' + ex.earned : ''}`,
              y: `${outcomeY}${outcomeY === 'won' ? ' +' + ey.earned : ''}`,
            });
          }
        }
      }
    }
    totalX += scoreX; totalY += scoreY;
    perOpponent.push({ opponent: opponent.name, scoreX, scoreY, diff: scoreY - scoreX, oppVsX, oppVsY });
  }
  return { perOpponent, changedOrders, totalX, totalY, diff: totalY - totalX, winsX, winsY, drawsX, drawsY, duelsPerVersion: opponents.length * seeds.length };
}
