// Ship state, lane navigation, fuel rules and the alloy refinery.

import { CONFIG } from './config.js';
import { addLog } from './log.js';

/** Refining is deliberately a poor exchange rate in fuel terms but a real one. */
export const REFINE_ALLOY_COST = 3;
export const REFINE_FUEL_GAIN = 12;
export const REFINE_MS = 900;

export function distanceLy(world, a, b) {
  const from = world.systems[a];
  const to = world.systems[b];
  if (!from || !to) return 0;
  const raw = Math.hypot(from.x - to.x, (from.y - to.y) * 0.72) * CONFIG.lyScale;
  return Math.round(raw * 10) / 10;
}

export function fuelCost(world, a, b) {
  if (a === b) return 0;
  return Math.max(CONFIG.minJumpCost, Math.round(distanceLy(world, a, b) * CONFIG.fuelPerLy));
}

export function isAdjacent(world, a, b) {
  const from = world.systems[a];
  if (!from) return false;
  return from.neighbors.includes(b);
}

export function neighboursOf(world, index) {
  return world.systems[index]?.neighbors ?? [];
}

/**
 * Pick the neighbouring system that lies closest to a keyboard direction.
 * The fallback always returns a lane, so every arrow key produces visible
 * movement even when the local lanes are not axis-aligned.
 */
export function pickNeighbour(world, current, dx, dy) {
  const system = world.systems[current];
  if (!system || !system.neighbors.length) return current;
  let best = system.neighbors[0];
  let bestScore = -Infinity;
  for (const index of system.neighbors) {
    const other = world.systems[index];
    const vx = other.x - system.x;
    const vy = other.y - system.y;
    const length = Math.hypot(vx, vy) || 1;
    const score = (vx / length) * dx + (vy / length) * dy;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

export function canJump(world, state, target) {
  if (!world.systems[target]) return { ok: false, reason: 'No such system', cost: 0 };
  if (target === state.current) return { ok: false, reason: 'Already in this system', cost: 0 };
  if (!isAdjacent(world, state.current, target)) {
    return { ok: false, reason: 'No direct jump lane', cost: fuelCost(world, state.current, target) };
  }
  const cost = fuelCost(world, state.current, target);
  if (state.fuel < cost) return { ok: false, reason: 'Insufficient fuel', cost };
  return { ok: true, reason: '', cost };
}

/**
 * Empty string while the run is still viable, otherwise the reason the ship
 * cannot move or refuel. A local ice/gas body always counts as a way out.
 */
export function strandedReason(world, state) {
  const system = world.systems[state.current];
  if (!system || state.ending) return '';
  if (system.fuelSource) return '';
  const canMove = system.neighbors.some((index) => {
    const other = world.systems[index];
    return other && fuelCost(world, state.current, index) <= state.fuel;
  });
  if (state.fuel <= 0) {
    return `Out of fuel at ${system.name}; no ice or gas is in reach.`;
  }
  if (!canMove) {
    return `Stranded at ${system.name}: no lane has enough fuel and no volatiles are reachable.`;
  }
  return '';
}

/**
 * Refining is only possible at a star and only while the ship is parked:
 * 3 alloy for 12 fuel. Every system has a star, so the scarce thing is alloy,
 * not the refinery.
 */
export function canRefine(world, state) {
  if (!state || !world) return { ok: false, reason: 'Refinery unavailable' };
  if (state.ending) return { ok: false, reason: 'Mission ended' };
  if (state.phase !== 'idle') return { ok: false, reason: 'Refinery needs the ship idle' };
  if (state.scan) return { ok: false, reason: 'Survey in progress' };
  if (state.refine) return { ok: false, reason: 'Refinery already running' };
  const system = world.systems[state.current];
  if (!system) return { ok: false, reason: 'No star in range' };
  if (!system.star) return { ok: false, reason: 'No star in this system' };
  if (state.alloy < REFINE_ALLOY_COST) {
    return { ok: false, reason: `Needs ${REFINE_ALLOY_COST} alloy` };
  }
  if (state.fuel >= CONFIG.fuelMax) return { ok: false, reason: 'Tanks already full' };
  return { ok: true, reason: '', system, alloyCost: REFINE_ALLOY_COST, fuelGain: REFINE_FUEL_GAIN };
}

export function startRefine(state, world, now = performance.now()) {
  const check = canRefine(world, state);
  if (!check.ok) return check;
  state.phase = 'refining';
  state.refine = {
    start: now,
    duration: REFINE_MS,
    progress: 0,
    systemIndex: state.current,
    alloyCost: REFINE_ALLOY_COST,
    fuelGain: REFINE_FUEL_GAIN,
  };
  return { ok: true, system: check.system };
}

export function refineProgress(state, now = performance.now()) {
  if (!state?.refine) return 0;
  const elapsed = now - state.refine.start;
  return Math.max(0, Math.min(1, elapsed / state.refine.duration));
}

export function completeRefine(state, world) {
  const refine = state.refine;
  if (!refine) return null;
  state.refine = null;
  state.phase = 'idle';
  const system = world.systems[refine.systemIndex];
  if (!system || refine.systemIndex !== state.current) {
    return { ok: false, reason: 'Refinery left behind' };
  }
  const gain = Math.max(0, Math.min(refine.fuelGain, CONFIG.fuelMax - state.fuel));
  state.alloy = Math.max(0, state.alloy - refine.alloyCost);
  state.fuel = Math.min(CONFIG.fuelMax, state.fuel + refine.fuelGain);
  addLog(
    state,
    `Refined ${refine.alloyCost} alloy at ${system.name}'s star: +${gain} fuel.`,
    'fuel',
  );
  return { ok: true, system, alloyCost: refine.alloyCost, fuelGain: gain };
}

/** Advance the refinery. Returns a result on completion, otherwise null. */
export function updateRefine(state, world, now = performance.now()) {
  if (!state?.refine) return null;
  const progress = refineProgress(state, now);
  state.refine.progress = progress;
  if (progress < 1) return null;
  return completeRefine(state, world);
}

export function createInitialState(world) {
  const start = world.startIndex;
  const lanes = neighboursOf(world, start);
  let selected = start;
  if (lanes.length) {
    selected = lanes.reduce((best, index) => {
      if (!world.systems[best]) return index;
      const here = world.systems[start];
      const a = world.systems[best];
      const b = world.systems[index];
      const da = Math.hypot(a.x - here.x, a.y - here.y);
      const db = Math.hypot(b.x - here.x, b.y - here.y);
      return db < da ? index : best;
    }, lanes[0]);
  }
  return {
    current: start,
    selected,
    selectedBody: 0,
    fuel: CONFIG.startFuel,
    hull: CONFIG.startHull,
    alloy: CONFIG.startAlloy,
    data: CONFIG.startData,
    turn: 0,
    phase: 'idle',
    travel: null,
    scan: null,
    refine: null,
    ending: null,
    visitedSystems: [start],
    runId: 1,
    shipAngle: -0.35,
    log: [],
    logVersion: 0,
    uiVersion: 0,
    clock: 12 * 60 + 7,
    stats: { jumps: 0, scans: 0, relics: 0, hullLost: 0 },
    toast: null,
    hoverSystem: null,
    hoverBody: null,
  };
}
