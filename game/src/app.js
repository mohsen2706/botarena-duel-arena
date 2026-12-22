// BotArena UI: Arena, Replay, Leaderboard, Version comparison, Developer page.
// Every screen is driven by the real engine in engine.js — no hard-coded results.
import { runDuel, roundRobinLeaderboard, compareBotVersions, exportDuelLogJson, importDuelLogJson, RULES } from './engine.js';
import { builtInBots, botVersions, botById, BOT_INTERFACE } from './bots.js';

const app = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const params = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SCREENS = [
  ['arena', '⚔ Arena'],
  ['replay', '↺ Replay'],
  ['leaderboard', '🏆 Leaderboard'],
  ['version', '⇄ Version compare'],
  ['developer', '</> Developer'],
];
const VALID_SCREENS = new Set(SCREENS.map(([id]) => id));
const shotParam = params.get('shot');
const initialScreen = VALID_SCREENS.has(shotParam) ? shotParam : 'arena';
const initialSeed = params.get('seed')?.trim() || '4242';

const state = {
  screen: initialScreen,
  arena: { a: 'marge', b: 'taktik', seed: initialSeed, step: 0, timer: null },
  replay: { a: 'marge', b: 'taktik', seed: initialSeed, step: 0, log: null, note: '' },
  board: { seed: initialSeed },
  version: { x: 'taktik-v1', y: 'taktik-v2', seed: initialSeed },
  dev: { note: '', noteError: false, draft: null },
};
if (initialScreen === 'arena' && shotParam === 'arena') state.arena.step = 9;
if (initialScreen === 'replay' && shotParam === 'replay') state.replay.step = 39;
state.arena.log = runDuel(botById(state.arena.a), botById(state.arena.b), state.arena.seed);
state.replay.log = runDuel(botById(state.replay.a), botById(state.replay.b), state.replay.seed);

function renderTabs() {
  tabsEl.innerHTML = SCREENS.map(([id, label]) =>
    `<button type="button" class="tab ${state.screen === id ? 'active' : ''}" data-screen="${id}" ${state.screen === id ? 'aria-current="page"' : ''}>${esc(label)}</button>`).join('');
  tabsEl.querySelectorAll('[data-screen]').forEach((el) => el.addEventListener('click', () => {
    stopArena();
    state.screen = el.dataset.screen;
    render();
  }));
}

function findBot(id) {
  return builtInBots.find((b) => b.id === id) || botVersions.find((b) => b.id === id) || null;
}

function botInfoForLog(log, botId) {
  const known = findBot(botId);
  if (known) return known;
  const side = log.bots.A === botId ? 'A' : log.bots.B === botId ? 'B' : null;
  const name = side ? (log.botNames?.[side] || botId) : botId;
  return { id: botId, name, version: 'custom', style: 'Imported / custom bot' };
}

function bindEnter(inputId, triggerFn) {
  const el = document.getElementById(inputId);
  if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') triggerFn(); });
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
function botOptions(selected, list = builtInBots, log = null) {
  const opts = list.map((b) => `<option value="${esc(b.id)}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)} ${esc(b.version)}</option>`);
  if (log && !list.some((b) => b.id === selected)) {
    const info = botInfoForLog(log, selected);
    opts.unshift(`<option value="${esc(info.id)}" selected>${esc(info.name)} (${esc(info.version)})</option>`);
  }
  return opts.join('');
}
function duelCards(log, step) {
  const snap = snapshotAt(log, step);
  const cur = snap.current;
  const card = (botId, cls) => {
    const bot = botInfoForLog(log, botId);
    const seat = snap.seatOf[botId];
    const bid = cur ? cur.bids[seat] : null;
    const note = cur ? cur.bidNotes[seat] : 'waiting for first order';
    const won = cur && cur.winnerBot === botId;
    return `<section class="card ${cls} ${won ? 'winner' : ''}">
      <div class="bot-name">${esc(bot.name)}<span class="seat-badge">SEAT ${seat}${seat === 'A' ? ' · tie priority' : ''}</span></div>
      <div class="bot-style">${esc(bot.style)}</div>
      <div class="bid">${cur ? (bid === null ? 'PASS' : bid) : '—'} <small>${cur && bid !== null ? 'pts bid' : ''}</small></div>
      <div class="bid-note">${esc(note)}${won ? ` · <b class="good-text">won +${cur.earned} pts</b>` : ''}</div>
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
    return `<button type="button" class="cell ${cls} ${i === step - 1 ? 'now' : ''}" data-step="${i + 1}" title="Playing ${e.playing} order ${e.orderIndex + 1}" aria-label="Playing ${e.playing} order ${e.orderIndex + 1}">${e.orderIndex + 1}</button>`;
  }).join('');
  const finished = step >= 60;
  const winnerName = log.winner ? botInfoForLog(log, log.winner).name : null;
  const result = finished
    ? `<div class="result-banner">${winnerName ? `${esc(winnerName)} wins the duel` : 'Draw'} — ${esc(log.botNames.A)} ${log.totals[log.bots.A]} : ${log.totals[log.bots.B]} ${esc(log.botNames.B)} (both playings, seats swapped)</div>` : '';
  return { snap, html: `${result}<div class="duel-grid">${card(log.bots.A, 'botA')}${orderCard}${card(log.bots.B, 'botB')}</div>
    <div class="progress-line">Playing ${snap.playing} of 2 ${snap.playing === 2 ? '(seats swapped, capacity reset to 24)' : ''} · step ${step} / 60 · click any cell to jump</div>
    <div class="timeline">${cells}</div>` };
}
function stepControls(prefix, step) {
  return `<button type="button" class="btn" data-act="${prefix}-back" ${step <= 0 ? 'disabled' : ''}>◀ Step back</button>
    <button type="button" class="btn" data-act="${prefix}-fwd" ${step >= 60 ? 'disabled' : ''}>Step forward ▶</button>
    <button type="button" class="btn" data-act="${prefix}-end" ${step >= 60 ? 'disabled' : ''}>⏭ Finish</button>
    <button type="button" class="btn" data-act="${prefix}-reset" ${step <= 0 ? 'disabled' : ''}>↺ Restart</button>`;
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
    <button type="button" class="btn primary" id="arena-new">New duel</button>
    <button type="button" class="btn primary" id="arena-play">${s.timer ? '⏸ Pause' : '▶ Play'}</button>
    ${stepControls('arena', s.step)}
  </div>
  ${duelCards(s.log, s.step).html}`;
  const rebuild = () => {
    s.a = document.getElementById('arena-a').value;
    s.b = document.getElementById('arena-b').value;
    if (s.a === s.b) s.b = builtInBots.find((x) => x.id !== s.a).id;
    s.seed = document.getElementById('arena-seed').value.trim() || '4242';
    s.log = runDuel(botById(s.a), botById(s.b), s.seed);
    s.step = 0;
    state.dev.draft = null;
    stopArena();
    render();
  };
  document.getElementById('arena-new').addEventListener('click', rebuild);
  bindEnter('arena-seed', rebuild);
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
    <td class="nowrap">${e.playing}.${e.orderIndex + 1}</td><td class="nowrap">${e.size}u / ≤${e.ceiling}</td>
    <td class="nowrap">${e.bids.A ?? 'pass'} vs ${e.bids.B ?? 'pass'}</td>
    <td class="nowrap">${e.winnerName ? esc(e.winnerName) + ' +' + e.earned : 'nobody'}</td><td>${esc(e.reason)}</td></tr>`).join('');
  app.innerHTML = `${seedBanner(s.log)}
  <div class="controls">
    <label>Bot A<select id="replay-a">${botOptions(s.a, builtInBots, s.log)}</select></label>
    <label>Bot B<select id="replay-b">${botOptions(s.b, builtInBots, s.log)}</select></label>
    <label>Seed of finished duel<input id="replay-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button type="button" class="btn primary" id="replay-open">Open replay from seed</button>
    ${stepControls('replay', s.step)}
  </div>
  ${s.note ? `<div class="panel note-panel">${esc(s.note)}</div>` : ''}
  ${html}
  <div class="panel"><h3 id="replay-table-title">Why each order was won or lost — click a row to step there</h3>
  <div class="scroll" tabindex="0" role="region" aria-labelledby="replay-table-title"><table><thead><tr><th scope="col">Play.order</th><th scope="col">Size / ceiling</th><th scope="col">Seat A vs B bid</th><th scope="col">Winner</th><th scope="col">Why</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  const openFromSeed = () => {
    const aSel = document.getElementById('replay-a').value;
    const bSel = document.getElementById('replay-b').value;
    const botA = findBot(aSel) || builtInBots[0];
    let botB = findBot(bSel) || builtInBots[1];
    if (botA.id === botB.id) botB = builtInBots.find((x) => x.id !== botA.id);
    s.a = botA.id; s.b = botB.id;
    s.seed = document.getElementById('replay-seed').value.trim() || '4242';
    s.log = runDuel(botA, botB, s.seed);
    s.step = 0; s.note = `Rebuilt from seed ${s.seed} alone — log hash #${s.log.shortHash} proves it is the same duel.`;
    render();
  };
  document.getElementById('replay-open').addEventListener('click', openFromSeed);
  bindEnter('replay-seed', openFromSeed);
  wireSteps('replay', s);
  app.querySelectorAll('tr[data-step]').forEach((el) => el.addEventListener('click', () => { s.step = Number(el.dataset.step); render(); }));
}

function renderLeaderboard() {
  const s = state.board;
  const { rows, matches } = roundRobinLeaderboard(builtInBots, s.seed);
  app.innerHTML = `<div class="controls"><label>League seed<input id="board-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button type="button" class="btn primary" id="board-run">Run round-robin</button>
    <span class="progress-line">Every pair, both seat orders · ${matches.length} duels · 3 pts win / 1 draw · click any duel to replay</span></div>
  <div class="two-col"><div class="panel"><h2 id="board-title">🏆 Leaderboard</h2>
    <div class="table-wrap" tabindex="0" role="region" aria-labelledby="board-title"><table><thead><tr><th scope="col">#</th><th scope="col">Bot</th><th scope="col">P</th><th scope="col">W</th><th scope="col">D</th><th scope="col">L</th><th scope="col">League pts</th><th scope="col">Avg score</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td><b>${r.points}</b></td><td>${r.avgScore}</td></tr>`).join('')}
    </tbody></table></div></div>
  <div class="panel"><h2 id="duels-title">All duels</h2><div class="scroll scroll-tall" tabindex="0" role="region" aria-labelledby="duels-title"><table><thead><tr><th scope="col">Seed</th><th scope="col">Duel (Seat A first)</th><th scope="col">Score</th><th scope="col">Log</th></tr></thead><tbody>
    ${matches.map((m) => `<tr class="clickable-row" data-replay-a="${esc(m.a)}" data-replay-b="${esc(m.b)}" data-replay-seed="${esc(m.seed)}" title="Open this duel in Replay"><td class="nowrap">${esc(m.seed)}</td><td class="nowrap">${esc(m.aName)} vs ${esc(m.bName)}</td><td class="nowrap">${m.scoreA} : ${m.scoreB}</td><td class="nowrap"><code>#${esc(m.hash)}</code></td></tr>`).join('')}
    </tbody></table></div></div></div>`;
  const runBoard = () => {
    s.seed = document.getElementById('board-seed').value.trim() || '4242';
    render();
  };
  document.getElementById('board-run').addEventListener('click', runBoard);
  bindEnter('board-seed', runBoard);
  app.querySelectorAll('tr[data-replay-seed]').forEach((el) => el.addEventListener('click', () => {
    const { replayA, replayB, replaySeed } = el.dataset;
    state.replay.a = replayA;
    state.replay.b = replayB;
    state.replay.seed = replaySeed;
    state.replay.log = runDuel(botById(replayA), botById(replayB), replaySeed);
    state.replay.step = 60;
    state.replay.note = `Opened from Leaderboard — seed ${replaySeed}, log hash #${state.replay.log.shortHash}.`;
    state.screen = 'replay';
    render();
  }));
}

function renderVersion() {
  const s = state.version;
  const botX = botById(s.x), botY = botById(s.y);
  const opponents = builtInBots.filter((b) => b.name !== botX.name && b.name !== botY.name);
  const seeds = [s.seed, `${s.seed}-b`, `${s.seed}-c`];
  const cmp = compareBotVersions(botX, botY, opponents, seeds);
  const diffCls = cmp.diff > 0 ? 'diff-pos' : cmp.diff < 0 ? 'diff-neg' : '';
  const oppLabel = `${opponents.length} opponent${opponents.length === 1 ? '' : 's'} (${opponents.map((o) => esc(o.name)).join(', ')})`;
  app.innerHTML = `<div class="controls">
    <label>Version X<select id="ver-x">${botOptions(s.x, botVersions)}</select></label>
    <label>Version Y<select id="ver-y">${botOptions(s.y, botVersions)}</select></label>
    <label>Seed<input id="ver-seed" type="text" value="${esc(s.seed)}" size="10"></label>
    <button type="button" class="btn primary" id="ver-run">Compare versions</button>
    <span class="progress-line">Same ${oppLabel} · seeds ${seeds.map(esc).join(', ')} · ${cmp.duelsPerVersion} duels each</span></div>
  <div class="two-col"><div class="panel"><h2 id="ver-summary-title">${esc(botX.name)} ${esc(botX.version)} → ${esc(botY.name)} ${esc(botY.version)}</h2>
    <div class="big-diff ${diffCls}">${cmp.diff >= 0 ? '+' : ''}${cmp.diff} pts</div>
    <p class="ver-meta">Total score ${cmp.totalX} → ${cmp.totalY} · duel wins ${cmp.winsX} → ${cmp.winsY} · draws ${cmp.drawsX} → ${cmp.drawsY}</p>
    <div class="table-wrap" tabindex="0" role="region" aria-labelledby="ver-summary-title"><table><thead><tr><th scope="col">Opponent</th><th scope="col">X score</th><th scope="col">Y score</th><th scope="col">Difference</th></tr></thead><tbody>
    ${cmp.perOpponent.map((r) => `<tr><td><b>${esc(r.opponent)}</b></td><td>${r.scoreX}</td><td>${r.scoreY}</td><td class="${r.diff > 0 ? 'diff-pos' : r.diff < 0 ? 'diff-neg' : ''}">${r.diff >= 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
    </tbody></table></div></div>
  <div class="panel"><h2 id="ver-changed-title">Orders where the result changed (${cmp.changedOrders.length})</h2>
    <div class="scroll" tabindex="0" role="region" aria-labelledby="ver-changed-title"><table><thead><tr><th scope="col">Vs</th><th scope="col">Seed</th><th scope="col">Play.order</th><th scope="col">Order</th><th scope="col">X</th><th scope="col">Y</th></tr></thead><tbody>
    ${cmp.changedOrders.slice(0, 60).map((c) => `<tr><td class="nowrap">${esc(c.opponent)}</td><td class="nowrap">${esc(c.seed)}</td><td class="nowrap">${c.playing}.${c.orderIndex + 1}</td><td class="nowrap">${c.size}u / ≤${c.ceiling}</td><td class="nowrap">${esc(c.x)}</td><td class="nowrap">${esc(c.y)}</td></tr>`).join('') || '<tr><td colspan="6">No order changed.</td></tr>'}
    </tbody></table></div></div></div>
  <div class="dev-strip"><b>Developer:</b> a bot is <code>${esc(BOT_INTERFACE)}</code> — full interface, JSON export/import of the duel log on the Developer tab.</div>`;
  const runCompare = () => {
    s.x = document.getElementById('ver-x').value;
    s.y = document.getElementById('ver-y').value;
    s.seed = document.getElementById('ver-seed').value.trim() || '4242';
    render();
  };
  document.getElementById('ver-run').addEventListener('click', runCompare);
  bindEnter('ver-seed', runCompare);
}

function renderDeveloper() {
  const s = state.dev;
  const log = state.arena.log;
  const jsonText = s.draft !== null ? s.draft : exportDuelLogJson(log);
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
  <div class="table-wrap" tabindex="0" role="region" aria-label="visibleState fields"><table><thead><tr><th scope="col">visibleState field</th><th scope="col">Meaning</th></tr></thead><tbody>
  <tr><td><code>order {size, ceiling}</code></td><td>This order: 1–5 units, pays at most 8–28</td></tr>
  <tr><td><code>cost</code></td><td>3 × size; a valid bid is &gt; cost and ≤ ceiling</td></tr>
  <tr><td><code>myCapacity / myScore</code></td><td>Your remaining capacity (starts 24) and score</td></tr>
  <tr><td><code>orderIndex / ordersLeft / seat</code></td><td>Position in the 30, and Seat A (tie priority) or B</td></tr>
  <tr><td><code>history</code></td><td>Past orders with revealed bids and winners (isolated copy)</td></tr></tbody></table></div></div>
  <div class="panel"><h2>Duel log JSON — export / import</h2>
  <p>Current arena duel: seed <b>${esc(log.seed)}</b>, log hash <code>#${esc(log.shortHash)}</code>. Export it, or paste a log to import — hash, <code>shortHash</code>, seed-derived orders, and every event are verified on import.</p>
  <textarea id="dev-json" aria-label="Duel log JSON">${esc(jsonText)}</textarea>
  <div class="controls" style="margin-top:10px">
    <button type="button" class="btn primary" id="dev-download">⬇ Download duel-log.json</button>
    <button type="button" class="btn" id="dev-import">Import &amp; verify → open in Replay</button>
    <button type="button" class="btn" id="dev-reset">↺ Reset JSON</button>
  </div>
  ${s.note ? `<div class="why ${s.noteError ? 'bad-box' : 'good-box'}">${esc(s.note)}</div>` : ''}</div></div>`;
  const textarea = document.getElementById('dev-json');
  textarea.addEventListener('input', () => { s.draft = textarea.value; });
  document.getElementById('dev-download').addEventListener('click', () => {
    const content = textarea.value;
    let nameSeed = log.seed, nameHash = log.shortHash;
    try {
      const parsed = importDuelLogJson(content);
      nameSeed = parsed.seed; nameHash = parsed.shortHash || parsed.hash.slice(0, 12);
    } catch { /* fall back to current arena filename */ }
    const blob = new Blob([content], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `botarena-duel-${nameSeed}-${nameHash}.json`; a.click();
    URL.revokeObjectURL(a.href);
  });
  document.getElementById('dev-import').addEventListener('click', () => {
    s.draft = textarea.value;
    try {
      const imported = importDuelLogJson(s.draft);
      state.replay.log = imported; state.replay.seed = imported.seed;
      state.replay.a = imported.bots.A; state.replay.b = imported.bots.B; state.replay.step = 60;
      state.replay.note = `Imported log verified: seed ${imported.seed}, hash #${imported.shortHash || imported.hash.slice(0, 12)}.`;
      s.note = ''; s.noteError = false; state.screen = 'replay';
    } catch (err) {
      s.note = `Import rejected: ${err.message}`;
      s.noteError = true;
    }
    render();
  });
  document.getElementById('dev-reset').addEventListener('click', () => {
    s.draft = null; s.note = ''; s.noteError = false;
    render();
  });
}

function render() {
  renderTabs();
  const view = ({ arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, version: renderVersion, developer: renderDeveloper })[state.screen] || renderArena;
  view();
}
render();
