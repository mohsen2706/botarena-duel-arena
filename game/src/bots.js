// Bot interface: a bot is a function bid(visibleState) -> integer bid | null (pass).
// visibleState = { orderIndex, ordersLeft, order:{size,ceiling}, cost, myCapacity,
//                  myScore, seat, history }  -- only what the brief lets a bot see.
// Bots must be deterministic: no Math.random, no Date, no network.
export const BOT_INTERFACE = 'bid(visibleState) -> integer bid | null (pass)';

function clampBid(state, wanted) {
  const { order, cost, myCapacity } = state;
  if (myCapacity < order.size) return null;
  const bid = Math.min(order.ceiling, Math.max(cost + 1, Math.round(wanted)));
  return bid > cost && bid <= order.ceiling ? bid : null;
}

// Sprint: bids cost+1 to win volume, spends capacity fast.
export function sprintBot(state) {
  return clampBid(state, state.cost + 1);
}

// Marge: only plays for real margin; passes thin orders.
export function margeBot(state) {
  const margin = state.order.ceiling - state.cost;
  if (margin < 5) return null;
  return clampBid(state, state.order.ceiling - 1);
}

// Taktik v1: adapts the markup to capacity left vs orders left.
export function taktikBotV1(state) {
  const { order, cost, myCapacity, ordersLeft } = state;
  const margin = order.ceiling - cost;
  if (margin < 2) return null;
  const pressure = myCapacity / Math.max(1, ordersLeft); // capacity per remaining order
  let markup;
  if (pressure > 1.6) markup = 1;        // plenty of capacity: win it cheap
  else if (pressure > 0.9) markup = 3;   // balanced
  else markup = Math.max(4, Math.floor(margin * 0.7)); // scarce: make it pay
  if (order.size >= 4 && pressure < 0.9 && margin < 6) return null; // save room
  return clampBid(state, cost + markup);
}

// Taktik v2: v1 with a patience markup (+2) so rivals burn capacity first,
// plus endgame spend-down (last 6 orders, margin >= 3) at ceiling-2.
export function taktikBotV2(state) {
  const { order, cost, myCapacity, ordersLeft } = state;
  if (myCapacity < order.size) return null;
  const margin = order.ceiling - cost;
  if (margin < 2) return null;
  if (ordersLeft <= 6 && margin >= 3) {
    return clampBid(state, order.ceiling - 2);
  }
  const v1 = taktikBotV1(state);
  if (v1 === null) return null;
  return clampBid(state, v1 + 2);
}

// Sprint v2 / Marge v2 exist so version comparison can pair any family.
export function sprintBotV2(state) {
  if (state.order.size >= 4 && state.order.ceiling - state.cost < 4) return null;
  return clampBid(state, state.cost + (state.ordersLeft <= 8 ? 1 : 2));
}
export function margeBotV2(state) {
  const margin = state.order.ceiling - state.cost;
  if (margin < 4) return null;
  return clampBid(state, state.order.ceiling - 2);
}

// Zufall-fix: seeded pseudo-random, a pure hash of the visible state.
export function zufallFixBot(state) {
  const { order, cost, myCapacity, orderIndex, seat } = state;
  const span = order.ceiling - cost;
  if (span < 1 || myCapacity < order.size) return null;
  let h = 2166136261 >>> 0;
  const text = `${orderIndex}|${order.size}|${order.ceiling}|${myCapacity}|${seat}`;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return cost + 1 + ((h >>> 0) % span);
}

export const builtInBots = [
  { id: 'sprint', name: 'Sprint', version: 'v1', style: 'Bids cost+1, wins volume', bid: sprintBot },
  { id: 'marge', name: 'Marge', version: 'v1', style: 'Passes thin orders, bids near ceiling', bid: margeBot },
  { id: 'taktik', name: 'Taktik', version: 'v2', style: 'Patience markup + endgame spend-down', bid: taktikBotV2 },
  { id: 'zufall-fix', name: 'Zufall-fix', version: 'v1', style: 'Seeded pseudo-random (state hash)', bid: zufallFixBot },
];

// Versioned variants for the version-comparison screen (X vs Y, same opponents/seeds).
export const botVersions = [
  { id: 'taktik-v1', name: 'Taktik', version: 'v1', style: 'Capacity-aware markup', bid: taktikBotV1 },
  { id: 'taktik-v2', name: 'Taktik', version: 'v2', style: '+2 patience markup, endgame spend-down', bid: taktikBotV2 },
  { id: 'sprint-v1', name: 'Sprint', version: 'v1', style: 'Always cost+1', bid: sprintBot },
  { id: 'sprint-v2', name: 'Sprint', version: 'v2', style: 'Skips big thin orders', bid: sprintBotV2 },
  { id: 'marge-v1', name: 'Marge', version: 'v1', style: 'Margin >= 5, ceiling-1', bid: margeBot },
  { id: 'marge-v2', name: 'Marge', version: 'v2', style: 'Margin >= 4, ceiling-2', bid: margeBotV2 },
];

export function botById(id) {
  return builtInBots.find((b) => b.id === id) || botVersions.find((b) => b.id === id) || builtInBots[0];
}
