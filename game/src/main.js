// Boot, game loop, the run state transitions and the screenshot/debug API.

import { CONFIG } from './config.js';
import { generateWorld, countProgress, systemStatus, revealBeacon } from './world.js';
import {
  createInitialState,
  pickNeighbour,
  canJump,
  fuelCost,
  canRefine,
  startRefine,
  updateRefine,
} from './ship.js';
import { addLog, seedOpeningLog, formatRewards } from './log.js';
import { startScan, updateScan, completeSelectedScan } from './scan.js';
import { createRenderer } from './render.js';
import { attachInput } from './input.js';
import * as UI from './ui.js';

const query = new URLSearchParams(window.location.search);
const seedParam = Number(query.get('seed'));
const seed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : CONFIG.seed;
const requestedShot = query.get('shot');
const shotMode = requestedShot === 'start' || requestedShot === 'play' || requestedShot === 'end' ? requestedShot : null;
window.__shotReady = false;

let world = generateWorld(seed);
let state = createInitialState(world);
let currentSeed = seed;

const mapCanvas = document.getElementById('map-canvas');
const systemCanvas = document.getElementById('system-canvas');
const renderer = createRenderer(mapCanvas, systemCanvas);
UI.initUI();
seedOpeningLog(state, world);
state.selectedBody = firstUnscannedBody();

function firstUnscannedBody() {
  const bodies = world.systems[state.current]?.bodies ?? [];
  const index = bodies.findIndex((body) => !body.scanned);
  return index === -1 ? 0 : index;
}

function noteVisit(index) {
  if (!state.visitedSystems.includes(index)) state.visitedSystems.push(index);
}

function setToast(text, kind = '', ms = 2200) {
  state.toast = { text, kind, until: performance.now() + ms };
}

function refresh() {
  state.uiVersion = (state.uiVersion ?? 0) + 1;
}

function finishTravel(travel) {
  const to = travel.to;
  const angle = travel.angle;
  state.current = to;
  state.selected = to;
  state.phase = 'idle';
  state.travel = null;
  state.shipAngle = angle;
  noteVisit(to);
  state.selectedBody = firstUnscannedBody();
  state.stats.jumps += 1;
  const system = world.systems[to];
  addLog(state, `Arrived at ${system.name}. ${system.bodies.length} bodies in local space.`, 'jump');
  refresh();
}

function beginJump(target) {
  if (state.ending) return false;
  if (state.phase !== 'idle') {
    setToast(state.phase === 'refining' ? 'Refinery is running; hold position.' : 'Ship is already in transit.', 'fuel');
    return false;
  }
  if (state.scan) {
    setToast('Survey in progress; finish the scan before jumping.', 'fuel');
    return false;
  }
  const check = canJump(world, state, target);
  if (!check.ok) {
    setToast(check.reason, 'danger');
    return false;
  }
  const from = state.current;
  const to = target;
  const a = world.systems[from];
  const b = world.systems[to];
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  state.fuel = Math.max(0, state.fuel - check.cost);
  state.turn += 1;
  state.phase = 'travel';
  state.travel = {
    from,
    to,
    t: 0,
    duration: CONFIG.jumpMs,
    cost: check.cost,
    angle,
  };
  state.selected = to;
  state.shipAngle = angle;
  addLog(state, `Jump burn: ${a.name} \u2192 ${b.name}, \u2212${check.cost} fuel.`, 'jump');
  refresh();
  return true;
}

function debugJump(target) {
  if (state.phase === 'travel' || state.ending) return false;
  if (state.scan || state.refine) return false;
  if (!Number.isInteger(target) || !world.systems[target] || target === state.current) return false;
  const cost = Math.max(CONFIG.minJumpCost, fuelCost(world, state.current, target));
  if (state.fuel < cost) return false;
  const from = state.current;
  const a = world.systems[from];
  const b = world.systems[target];
  state.fuel = Math.max(0, state.fuel - cost);
  state.turn += 1;
  state.shipAngle = Math.atan2(b.y - a.y, b.x - a.x);
  state.current = target;
  state.selected = target;
  noteVisit(target);
  state.selectedBody = firstUnscannedBody();
  state.stats.jumps += 1;
  addLog(state, `Jump burn: ${a.name} \u2192 ${b.name}, \u2212${cost} fuel.`, 'jump');
  refresh();
  return true;
}

function stepSelection(dx, dy) {
  if (state.phase !== 'idle' || state.ending) return;
  const next = pickNeighbour(world, state.current, dx, dy);
  if (next !== state.selected) {
    state.selected = next;
    refresh();
  }
}

function selectBody(index) {
  if (state.phase !== 'idle' || state.ending) return false;
  const bodies = world.systems[state.current]?.bodies ?? [];
  if (!Number.isInteger(index) || index < 0 || index >= bodies.length) return false;
  state.selectedBody = index;
  refresh();
  return true;
}

function handleDirection(dx, dy) {
  stepSelection(dx, dy);
}

function handleEnter() {
  if (state.ending) return false;
  if (state.phase !== 'idle') return false;
  beginJump(state.selected);
  return true;
}

function handleScan() {
  if (state.ending) return false;
  if (state.phase !== 'idle') {
    setToast('Survey array needs a stationary ship.', 'fuel');
    return true;
  }
  const result = startScan(state, world, performance.now());
  if (!result.ok) {
    setToast(result.reason, 'danger');
    return true;
  }
  addLog(state, `Survey array engaged on ${result.body.designation}.`, 'system');
  setToast(`Surveying ${result.body.designation}\u2026`, '', 1400);
  refresh();
  return true;
}

function handleNumber(index) {
  return selectBody(index);
}

function handleRefuel() {
  if (state.ending) return false;
  const result = startRefine(state, world, performance.now());
  if (!result.ok) {
    setToast(result.reason, 'danger');
    return true;
  }
  setToast(`Refining 3 alloy at ${result.system.name}'s star\u2026`, 'fuel', 1400);
  refresh();
  return true;
}

function handleRestart() {
  if (!state.ending) return false;
  resetGame();
  return true;
}

function handleEscape() {
  return false;
}

function handleMapClick(x, y) {
  if (state.ending) return;
  const hit = renderer.hitSystem(x, y);
  if (hit >= 0) {
    state.selected = hit;
    refresh();
  }
}

function handleMapHover(x, y) {
  const hit = renderer.hitSystem(x, y);
  state.hoverSystem = hit >= 0 ? hit : null;
}

function handleBodyClick(x, y) {
  if (state.ending) return;
  const hit = renderer.hitBody(x, y);
  if (hit >= 0) selectBody(hit);
}

function handleBodyHover(x, y) {
  const hit = renderer.hitBody(x, y);
  state.hoverBody = hit >= 0 ? hit : null;
}

const controller = {
  handleDirection,
  handleEnter,
  handleScan,
  handleNumber,
  handleRefuel,
  handleRestart,
  handleEscape,
  handleMapClick,
  handleMapHover,
  handleBodyClick,
  handleBodyHover,
};

function triggerVictory() {
  if (state.ending) return false;
  if (!world.beaconRevealed) revealBeacon(world);
  const progress = countProgress(world);
  state.ending = {
    type: 'win',
    bodies: progress.bodies,
    systems: state.visitedSystems.length,
    turns: state.turn,
    fuel: Math.round(state.fuel),
  };
  const beacon = world.systems[world.beaconIndex];
  addLog(
    state,
    `Beacon triangulated at ${beacon.name}. The charts align; the signal resolves into a door.`,
    'victory',
  );
  refresh();
  return true;
}

function triggerDefeat(reason) {
  if (state.ending) return false;
  const progress = countProgress(world);
  state.ending = {
    type: 'lose',
    reason,
    bodies: progress.bodies,
    systems: state.visitedSystems.length,
    turns: state.turn,
    fuel: Math.round(state.fuel),
  };
  addLog(
    state,
    reason === 'hull' ? 'Hull integrity lost. The expedition is over.' : 'Out of fuel with no way to refine. The expedition is over.',
    'danger',
  );
  refresh();
  return true;
}

function isStranded() {
  if (state.phase !== 'idle' || state.scan || state.refine) return false;
  const system = world.systems[state.current];
  if (!system) return false;
  const canMove = system.neighbors.some((index) => fuelCost(world, state.current, index) <= state.fuel);
  if (canMove) return false;
  if (canRefine(world, state).ok) return false;
  // A remaining body might still yield alloy or fuel, so the run is not over
  // while the local survey has anything left to classify.
  return !system.bodies.some((body) => !body.scanned);
}

function evaluateEnding() {
  if (state.ending) return true;
  const progress = countProgress(world);
  if (progress.bodies >= CONFIG.beaconGoal) return triggerVictory();
  if (state.hull <= 0) return triggerDefeat('hull');
  if (isStranded()) return triggerDefeat('fuel');
  return false;
}

function onScanComplete(result) {
  if (!result?.ok) {
    if (result?.reason) setToast(result.reason, 'danger');
    return;
  }
  const rewardText = formatRewards(result.rewards);
  setToast(`Charted ${result.body.designation}. ${rewardText}`, result.rewards.hull ? 'danger' : 'fuel', 3400);
  refresh();
  evaluateEnding();
}

function onRefineComplete(result) {
  if (!result?.ok) {
    if (result?.reason) setToast(result.reason, 'danger');
    refresh();
    return;
  }
  setToast(`Refined 3 alloy at ${result.system.name}'s star: +${result.fuelGain} fuel.`, 'fuel', 3200);
  refresh();
  evaluateEnding();
}

function update(dt, now) {
  if (state.ending) return;
  if (state.phase === 'travel' && state.travel) {
    state.travel.t += dt / state.travel.duration;
    if (state.travel.t >= 1) finishTravel(state.travel);
  }
  if (state.scan) {
    const result = updateScan(state, world, now);
    if (result) onScanComplete(result);
  }
  if (state.refine) {
    const result = updateRefine(state, world, now);
    if (result) onRefineComplete(result);
  }
  evaluateEnding();
}

function summary() {
  const progress = countProgress(world);
  const system = world.systems[state.current];
  return {
    seed: currentSeed,
    turn: state.turn,
    fuel: Math.round(state.fuel),
    alloy: Math.round(state.alloy),
    data: Math.round(state.data),
    hull: Math.round(state.hull),
    current: state.current,
    currentName: system?.name ?? '',
    currentStatus: system ? systemStatus(system) : 'unknown',
    selected: state.selected,
    selectedName: world.systems[state.selected]?.name ?? '',
    selectedBody: state.selectedBody,
    bodiesCharted: progress.bodies,
    systemsCharted: progress.systems,
    systemsVisited: state.visitedSystems.length,
    scanning: Boolean(state.scan),
    scanProgress: state.scan?.progress ?? 0,
    refining: Boolean(state.refine),
    refineProgress: state.refine?.progress ?? 0,
    beaconRevealed: world.beaconRevealed,
    beaconIndex: world.beaconIndex,
    phase: state.phase,
    ending: state.ending,
    logEntries: state.log.length,
  };
}

function resetGame() {
  const nextRun = (state.runId ?? 1) + 1;
  world = generateWorld(currentSeed);
  state = createInitialState(world);
  state.runId = nextRun;
  seedOpeningLog(state, world);
  state.selectedBody = firstUnscannedBody();
  refresh();
}

// ---- screenshot scenes -----------------------------------------------------
// The external screenshot script opens ?shot=start|play|end and waits for
// window.__shotReady. Normal play never touches this block.

function surveyRoute(bodyGoal, systemGoal) {
  const route = [state.current];
  const seen = new Set(route);
  let bodies = world.systems[route[0]].bodies.length;
  let guard = 0;
  while ((bodies < bodyGoal || route.length < systemGoal) && route.length < 6 && guard < 20) {
    guard += 1;
    const last = route[route.length - 1];
    const options = world.systems[last].neighbors.filter((index) => !seen.has(index));
    if (!options.length) break;
    options.sort((a, b) => {
      const byBodies = world.systems[b].bodies.length - world.systems[a].bodies.length;
      return byBodies !== 0 ? byBodies : a - b;
    });
    const next = options[0];
    route.push(next);
    seen.add(next);
    bodies += world.systems[next].bodies.length;
  }
  return route;
}

function stageSurvey(bodyGoal, systemGoal) {
  state.fuel = CONFIG.fuelMax;
  const route = surveyRoute(bodyGoal, systemGoal);
  let scanned = 0;
  let remaining = bodyGoal;
  for (let r = 0; r < route.length && remaining > 0; r += 1) {
    const index = route[r];
    if (index !== state.current && !debugJump(index)) break;
    const bodies = world.systems[state.current].bodies;
    const systemsLeft = route.length - r;
    const quota = Math.ceil(remaining / systemsLeft);
    let taken = 0;
    for (let i = 0; i < bodies.length && taken < quota && remaining > 0; i += 1) {
      if (bodies[i].scanned || bodies[i].archetype === 'beacon') continue;
      state.selectedBody = i;
      const result = completeSelectedScan(state, world);
      if (result?.ok) {
        taken += 1;
        scanned += 1;
        remaining -= 1;
      }
    }
  }
  state.selected = state.current;
  const bodies = world.systems[state.current].bodies;
  const scannedIndex = bodies.findIndex((body) => body.scanned);
  state.selectedBody = scannedIndex === -1 ? 0 : scannedIndex;
  state.scan = null;
  state.refine = null;
  state.phase = 'idle';
  refresh();
  return scanned;
}

function stageShot(kind) {
  if (!kind) return;
  document.documentElement.classList.add('shot-mode');
  if (kind === 'play') {
    stageSurvey(7, 3);
    // A mid-run tank reads better than a full one and still leaves a choice.
    state.fuel = 41;
    refresh();
  } else if (kind === 'end') {
    stageSurvey(12, 4);
    state.fuel = 33;
    triggerVictory();
    refresh();
  }
  // ?shot=start is the untouched opening: first system, nothing charted, the
  // opening log lines already seeded above.
}

// Screenshot/debug API. It is not advertised anywhere in the interface.
window.game = {
  state: summary,
  focus(index) {
    if (!Number.isInteger(index) || !world.systems[index] || state.ending) return false;
    state.selected = index;
    refresh();
    return true;
  },
  jump() {
    if (state.ending) return false;
    if (state.phase === 'travel') return false;
    return debugJump(state.selected);
  },
  scan() {
    if (state.ending) return false;
    if (state.phase !== 'idle') {
      setToast('Survey array needs a stationary ship.', 'fuel');
      return false;
    }
    const result = completeSelectedScan(state, world);
    if (!result?.ok) {
      if (result?.reason) setToast(result.reason, 'danger');
      return false;
    }
    onScanComplete(result);
    return true;
  },
  addLog(text) {
    const entry = addLog(state, String(text ?? ''), 'info');
    if (entry) refresh();
    return Boolean(entry);
  },
  win() {
    if (state.ending) return false;
    return triggerVictory();
  },
};

attachInput(controller);
stageShot(shotMode);

let lastTime = performance.now();
let shotPaints = 0;
function frame(now) {
  const dt = Math.min(64, Math.max(0, now - lastTime));
  lastTime = now;
  update(dt, now);
  renderer.drawMap(state, world, now);
  renderer.drawSystem(state, world, now);
  const progress = countProgress(world);
  UI.updateHUD(state, world, progress);
  UI.updateSystem(state, world);
  UI.updateObjective(state, world);
  UI.updateLog(state);
  UI.updateToast(state, now);
  UI.renderEnding(state, world);
  if (shotMode && !window.__shotReady) {
    shotPaints += 1;
    if (shotPaints >= 2) window.__shotReady = true;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
