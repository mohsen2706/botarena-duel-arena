// BotArena UI: Arena, Replay, Leaderboard, Version comparison, Developer page.
// Every screen is driven by the real engine in engine.js — no hard-coded results.
import { runDuel, roundRobinLeaderboard, compareBotVersions, exportDuelLogJson, importDuelLogJson, RULES } from './engine.js';
import { builtInBots, botVersions, botById, BOT_INTERFACE } from './bots.js';

const app = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const params = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  screen: params.get('shot') || 'arena',
  arena: { a: 'marge', b: 'taktik', seed: params.get('seed') || '4242', step: 0, timer: null },
  replay: { a: 'marge', b: 'taktik', seed: params.get('seed') || '4242', step: 0, log: null, note: '' },
  board: { seed: params.get('seed') || '4242' },
  version: { x: 'taktik-v1', y: 'taktik-v2', seed: params.get('seed') || '4242' },
  dev: { note: '' },
};
if (params.get('shot') === 'arena') state.arena.step = 9;
if (params.get('shot') === 'replay') state.replay.step = 39;
state.arena.log = runDuel(botById(state.arena.a), botById(state.arena.b), state.arena.seed);
state.replay.log = runDuel(botById(state.replay.a), botById(state.replay.b), state.replay.seed);

const SCREENS = [['arena', '⚔ Arena'], ['replay', '↺ Replay'], ['leaderboard', '🏆 Leaderboard'], ['version', '⇄ Version compare'], ['developer', '</> Developer']];
function renderTabs() {
  tabsEl.innerHTML = SCREENS.map(([id, label]) =>
    `<button class="tab ${state.screen === id ? 'active' : ''}" data-screen="${id}">${label}</button>`).join('');
  tabsEl.querySelectorAll('[data-screen]').forEach((el) => el.addEventListener('click', () => { stopArena(); state.screen = el.dataset.screen; render(); }));
}

// Flatten the two playings into 60 steps; step = events revealed so far.
function flatEvents(log) {
  return log.playings.flatMap((p, pi) => p.events.map((e) => ({ ...e, playing: pi + 1, seats: p.seats, seatNames: p.seatNames })));
}
function snapshotAt(log, step) {
  const events = flatEvents(log);
  const shown = events.slice(0, step);
  const current = shown[shown.length - 1] || null;
  const playing = current ? current.playing : 1;
  const seatOf = {}; // botId -> seat in current playing
  const seats = log.playings[playing - 1].seats;
  seatOf[seats.A] = 'A'; seatOf[seats.B] = 'B';
  const capacity = {}, score = {};
  for (const id of [log.bots.A, log.bots.B]) { capacity[id] = RULES.startCapacity; score[id] = 0; }
  // Capacity resets each playing; score accumulates across both.
  for (const e of shown) {
    if (e.orderIndex === 0) { capacity[e.seats.A] = RULES.startCapacity; capacity[e.seats.B] = RULES.startCapacity; }
    capacity[e.seats.A] = e.capacityAfter.A; capacity[e.seats.B] = e.capacityAfter.B;
    if (e.winnerBot) score[e.winnerBot] += e.earned;
  }
  return { events, current, playing, seatOf, capacity, score };
}

function seedBanner(log) {
  return `<div class="seed-banner"><span class="label">SEED</span><span class="big">${esc(log.seed)}</span>
    <span class="label">LOG HASH</span><span class="big hash">#${esc(log.shortHash)}</span>
    <span class="label">TIE → SEAT A</span></div>`;
}
function botOptions(selected, list = builtInBots) {
  return list.map((b) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)} ${esc(b.version)}</option>`).join('');
}
function duelCards(log, step) {
  const snap = snapshotAt(log, step);
  const cur = snap.current;
  const card = (botId, cls) => {
    const bot = botById(botId);
    const seat = snap.seatOf[botId];
    const bid = cur ? cur.bids[seat] : null;
    const note = cur ? cur.bidNotes[seat] : 'waiting for first order';
    const won = cur && cur.winnerBot === botId;
    return `<section class="card ${cls} ${won ? 'winner' : ''}">
      <div class="bot-name">${esc(bot.name)}<span class="seat-badge">SEAT ${seat}${seat === 'A' ? ' · tie priority' : ''}</span></div>
      <div class="bot-style">${esc(bot.style)}</div>
      <div class="bid">${cur ? (bid === null ? 'PASS' : bid) : '—'} <small>${cur && bid !== null ? 'pts bid' : ''}</small></div>
      <div class="bid-note">${esc(note)}${won ? ` · <b style="color:var(--good)">won +${cur.earned} pts</b>` : ''}</div>
      <div class="meter"><i style="width:${(snap.capacity[botId] / RULES.startCapacity) * 100}%"></i></div>
      <div class="stats"><div><span>CAPACITY LEFT</span>${snap.capacity[botId]} / ${RULES.startCapacity}</div>
      <div><span>RUNNING SCORE</span>${snap.score[botId]} pts</div></div></section>`;
  };
  const orderCard = cur
    ? `<section class="card order-card"><div class="order-title">PLAYING ${snap.playing} OF 2 · ORDER ${cur.orderIndex + 1} / 30</div>
       <div class="order-size">${cur.size} unit${cur.size > 1 ? 's' : ''}</div>
       <div class="order-meta">ceiling ${cur.ceiling} pts · cost ${cur.cost} pts (3/unit)</div>
       <div class="why">${cur.winnerName ? `<span class="won">${esc(cur.winnerName)} wins</span> — ` : ''}${esc(cur.reason)}</div></section>`
    : `<section class="card order-card"><div class="order-title">READY</div><div class="order-size">30 orders</div>
       <div class="order-meta">Press Play or Step — both bots bid hidden, lowest valid bid wins.</div></section>`;
  const cells = snap.events.map((e, i) => {
    const cls = i >= step ? '' : e.winnerBot === log.bots.A ? 'a' : e.winnerBot === log.bots.B ? 'b' : 'none';
    return `<div class="cell ${cls} ${i === step - 1 ? 'now' : ''}" data-step="${i + 1}" title="Playing ${e.playing} order ${e.orderIndex + 1}">${e.orderIndex + 1}</div>`;
  }).join('');
  const finished = step >= 60;
  const result = finished
    ? `<div class="result-banner">${log.winner ? `${esc(botById(log.winner).name)} wins the duel` : 'Draw'} — ${esc(log.botNames.A)} ${log.totals[log.bots.A]} : ${log.totals[log.bots.B]} ${esc(log.botNames.B)} (both playings, seats swapped)</div>` : '';
  return { snap, html: `${result}<div class="duel-grid">${card(log.bots.A, 'botA')}${orderCard}${card(log.bots.B, 'botB')}</div>
    <div class="progress-line">Playing ${snap.playing} of 2 ${snap.playing === 2 ? '(seats swapped, capacity reset to 24)' : ''} · step ${step} / 60 · click any cell to jump</div>
    <div class="timeline">${cells}</div>` };
}
function stepControls(prefix, step) {
  return `<button class="btn" data-act="${prefix}-back" ${step <= 0 ? 'disabled' : ''}>◀ Step back</button>
    <button class="btn" data-act="${prefix}-fwd" ${step >= 60 ? 'disabled' : ''}>Step forward ▶</button>
    <button class="btn" data-act="${prefix}-end">⏭ Finish</button>
    <button class="btn" data-act="${prefix}-reset">↺ Restart</button>`;
}
function wireSteps(prefix, obj) {
  app.querySelectorAll(`[data-act^="${prefix}-"]`).forEach((el) => el.addEventListener('click', () => {
    const act = el.dataset.act;
    if (act.endsWith('-back')) obj.step = Math.max(0, obj.step - 1);
    if (act.endsWith('-fwd')) obj.step = Math.min(60, obj.step + 1);
    if (act.endsWith('-end')) obj.step = 60;
    if (act.endsWith('-reset')) obj.step = 0;
    render();
  }));
  app.querySelectorAll('.cell[data-step]').forEach((el) => el.addEventListener('click', () => { obj.step = Number(el.dataset.step); render(); }));
}

function renderArena() {
  const s = state.arena;
  app.innerHTML = `${seedBanner(s.log)}
  <div class="controls">
    <label>Bot A (Seat A first)<select id="arena-a">${botOptions(s.a)}</select></label>
    <label>Bot B<select id="arena-b">${botOptions(s.b)}</select></label>
    <label>Seed<input id="arena-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button class="btn primary" id="arena-new">New duel</button>
    <button class="btn primary" id="arena-play">${s.timer ? '⏸ Pause' : '▶ Play'}</button>
    ${stepControls('arena', s.step)}
  </div>
  ${duelCards(s.log, s.step).html}`;
  const rebuild = () => {
    s.a = document.getElementById('arena-a').value;
    s.b = document.getElementById('arena-b').value;
    if (s.a === s.b) s.b = builtInBots.find((x) => x.id !== s.a).id;
    s.seed = document.getElementById('arena-seed').value.trim() || '4242';
    s.log = runDuel(botById(s.a), botById(s.b), s.seed);
    s.step = 0; stopArena(); render();
  };
  document.getElementById('arena-new').addEventListener('click', rebuild);
  document.getElementById('arena-play').addEventListener('click', () => {
    if (s.timer) { stopArena(); render(); return; }
    if (s.step >= 60) s.step = 0;
    s.timer = setInterval(() => { s.step++; if (s.step >= 60) stopArena(); render(); }, 650);
    render();
  });
  wireSteps('arena', s);
}
function stopArena() { if (state.arena.timer) { clearInterval(state.arena.timer); state.arena.timer = null; } }

function renderReplay() {
  const s = state.replay;
  const { snap, html } = duelCards(s.log, s.step);
  const rows = snap.events.map((e, i) => `<tr class="${i === s.step - 1 ? 'now' : ''}" data-step="${i + 1}">
    <td>${e.playing}.${e.orderIndex + 1}</td><td>${e.size}u / ≤${e.ceiling}</td>
    <td>${e.bids.A ?? 'pass'} vs ${e.bids.B ?? 'pass'}</td>
    <td>${e.winnerName ? esc(e.winnerName) + ' +' + e.earned : 'nobody'}</td><td>${esc(e.reason)}</td></tr>`).join('');
  app.innerHTML = `${seedBanner(s.log)}
  <div class="controls">
    <label>Bot A<select id="replay-a">${botOptions(s.a)}</select></label>
    <label>Bot B<select id="replay-b">${botOptions(s.b)}</select></label>
    <label>Seed of finished duel<input id="replay-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button class="btn primary" id="replay-open">Open replay from seed</button>
    ${stepControls('replay', s.step)}
  </div>
  ${s.note ? `<div class="panel">${esc(s.note)}</div>` : ''}
  ${html}
  <div class="panel"><h3>Why each order was won or lost — click a row to step there</h3>
  <div class="scroll"><table><tr><th>Play.order</th><th>Size / ceiling</th><th>Seat A bid vs Seat B bid</th><th>Winner</th><th>Why</th></tr>${rows}</table></div></div>`;
  document.getElementById('replay-open').addEventListener('click', () => {
    s.a = document.getElementById('replay-a').value;
    s.b = document.getElementById('replay-b').value;
    if (s.a === s.b) s.b = builtInBots.find((x) => x.id !== s.a).id;
    s.seed = document.getElementById('replay-seed').value.trim() || '4242';
    s.log = runDuel(botById(s.a), botById(s.b), s.seed);
    s.step = 0; s.note = `Rebuilt from seed ${s.seed} alone — log hash #${s.log.shortHash} proves it is the same duel.`;
    render();
  });
  wireSteps('replay', s);
  app.querySelectorAll('tr[data-step]').forEach((el) => el.addEventListener('click', () => { s.step = Number(el.dataset.step); render(); }));
}

function renderLeaderboard() {
  const s = state.board;
  const { rows, matches } = roundRobinLeaderboard(builtInBots, s.seed);
  app.innerHTML = `<div class="controls"><label>League seed<input id="board-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button class="btn primary" id="board-run">Run round-robin</button>
    <span class="progress-line">Every pair, both seat orders · ${matches.length} duels · 3 pts win / 1 draw</span></div>
  <div class="two-col"><div class="panel"><h2>🏆 Leaderboard</h2>
    <table><tr><th>#</th><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th></tr>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.avgScore}</td></tr>`).join('')}
    </table></div>
  <div class="panel"><h2>All duels</h2><div class="scroll"><table><tr><th>Seed</th><th>Duel (Seat A first)</th><th>Score</th><th>Log</th></tr>
    ${matches.map((m) => `<tr><td>${esc(m.seed)}</td><td>${esc(m.aName)} vs ${esc(m.bName)}</td><td>${m.scoreA} : ${m.scoreB}</td><td><code>#${m.hash}</code></td></tr>`).join('')}
    </table></div></div></div>`;
  document.getElementById('board-run').addEventListener('click', () => {
    s.seed = document.getElementById('board-seed').value.trim() || '4242'; render();
  });
}

function renderVersion() {
  const s = state.version;
  const botX = botById(s.x), botY = botById(s.y);
  const opponents = builtInBots.filter((b) => b.name !== botX.name).slice(0, 3);
  const seeds = [s.seed, `${s.seed}-b`, `${s.seed}-c`];
  const cmp = compareBotVersions(botX, botY, opponents, seeds);
  const diffCls = cmp.diff > 0 ? 'diff-pos' : cmp.diff < 0 ? 'diff-neg' : '';
  app.innerHTML = `<div class="controls">
    <label>Version X<select id="ver-x">${botOptions(s.x, botVersions)}</select></label>
    <label>Version Y<select id="ver-y">${botOptions(s.y, botVersions)}</select></label>
    <label>Seed<input id="ver-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button class="btn primary" id="ver-run">Compare versions</button>
    <span class="progress-line">Same 3 opponents (${opponents.map((o) => esc(o.name)).join(', ')}) · same seeds ${seeds.map(esc).join(', ')} · ${cmp.duelsPerVersion} duels each</span></div>
  <div class="two-col"><div class="panel"><h2>${esc(botX.name)} ${esc(botX.version)} → ${esc(botY.name)} ${esc(botY.version)}</h2>
    <div class="big-diff ${diffCls}">${cmp.diff >= 0 ? '+' : ''}${cmp.diff} pts</div>
    <p>Total score ${cmp.totalX} → ${cmp.totalY} · duel wins ${cmp.winsX} → ${cmp.winsY} · draws ${cmp.drawsX} → ${cmp.drawsY}</p>
    <table><tr><th>Opponent</th><th>X score</th><th>Y score</th><th>Difference</th></tr>
    ${cmp.perOpponent.map((r) => `<tr><td><b>${esc(r.opponent)}</b></td><td>${r.scoreX}</td><td>${r.scoreY}</td><td class="${r.diff > 0 ? 'diff-pos' : r.diff < 0 ? 'diff-neg' : ''}">${r.diff >= 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
    </table></div>
  <div class="panel"><h2>Orders where the result changed (${cmp.changedOrders.length})</h2>
    <div class="scroll"><table><tr><th>Vs</th><th>Seed</th><th>Play.order</th><th>Order</th><th>X</th><th>Y</th></tr>
    ${cmp.changedOrders.slice(0, 60).map((c) => `<tr><td>${esc(c.opponent)}</td><td>${esc(c.seed)}</td><td>${c.playing}.${c.orderIndex + 1}</td><td>${c.size}u / ≤${c.ceiling}</td><td>${esc(c.x)}</td><td>${esc(c.y)}</td></tr>`).join('') || '<tr><td colspan="6">No order changed.</td></tr>'}
    </table></div></div></div>
  <div class="dev-strip"><b>Developer:</b> a bot is <code>${esc(BOT_INTERFACE)}</code> — full interface, JSON export/import of the duel log on the Developer tab.</div>`;
  document.getElementById('ver-run').addEventListener('click', () => {
    s.x = document.getElementById('ver-x').value;
    s.y = document.getElementById('ver-y').value;
    s.seed = document.getElementById('ver-seed').value.trim() || '4242';
    render();
  });
}

function renderDeveloper() {
  const s = state.dev;
  const log = state.arena.log;
  app.innerHTML = `<div class="two-col"><div class="panel"><h2>&lt;/&gt; Bot interface</h2>
  <p>A bot is a JavaScript function (or module exporting one). It receives only the visible state and returns an integer bid, or <code>null</code> to pass. It must be deterministic.</p>
  <pre>// my-bot.js
export function myBot(visibleState) {
  const { order, cost, myCapacity, ordersLeft } = visibleState;
  if (myCapacity &lt; order.size) return null;      // pass
  if (order.ceiling - cost &lt; 3) return null;     // too thin
  return cost + 2;                               // integer bid
}
// Register it in game/src/bots.js builtInBots and it
// appears in Arena, Replay, Leaderboard and comparison.</pre>
  <table><tr><th>visibleState field</th><th>Meaning</th></tr>
  <tr><td><code>order {size, ceiling}</code></td><td>This order: 1–5 units, pays at most 8–28</td></tr>
  <tr><td><code>cost</code></td><td>3 × size; a valid bid is &gt; cost and ≤ ceiling</td></tr>
  <tr><td><code>myCapacity / myScore</code></td><td>Your remaining capacity (starts 24) and score</td></tr>
  <tr><td><code>orderIndex / ordersLeft / seat</code></td><td>Position in the 30, and Seat A (tie priority) or B</td></tr>
  <tr><td><code>history</code></td><td>Past orders with revealed bids and winners</td></tr></table></div>
  <div class="panel"><h2>Duel log JSON — export / import</h2>
  <p>Current arena duel: seed <b>${esc(log.seed)}</b>, log hash <code>#${esc(log.shortHash)}</code>. Export it, or paste a log to import — the hash is verified on import, a tampered log is rejected.</p>
  <textarea id="dev-json" aria-label="Duel log JSON">${esc(exportDuelLogJson(log))}</textarea>
  <div class="controls" style="margin-top:10px">
    <button class="btn primary" id="dev-download">⬇ Download duel-log.json</button>
    <button class="btn" id="dev-import">Import &amp; verify → open in Replay</button>
  </div>
  ${s.note ? `<div class="why">${esc(s.note)}</div>` : ''}</div></div>`;
  document.getElementById('dev-download').addEventListener('click', () => {
    const blob = new Blob([document.getElementById('dev-json').value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `botarena-duel-${log.seed}-${log.shortHash}.json`; a.click();
    URL.revokeObjectURL(a.href);
  });
  document.getElementById('dev-import').addEventListener('click', () => {
    try {
      const imported = importDuelLogJson(document.getElementById('dev-json').value);
      state.replay.log = imported; state.replay.seed = imported.seed;
      state.replay.a = imported.bots.A; state.replay.b = imported.bots.B; state.replay.step = 60;
      state.replay.note = `Imported log verified: seed ${imported.seed}, hash #${imported.shortHash}.`;
      s.note = ''; state.screen = 'replay';
    } catch (err) { s.note = `Import rejected: ${err.message}`; }
    render();
  });
}

function render() {
  renderTabs();
  ({ arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, version: renderVersion, developer: renderDeveloper })[state.screen]();
}
render();
