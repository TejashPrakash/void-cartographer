// Scanning, survey yields, beacon discovery and the win condition.
//
// The yields live here rather than in world.js because a scan is where they are
// paid out: one table, one place to read what a kind of body is worth. The
// flavour lines are written as cartographer's notes so a discovery reads like a
// recorded observation, not a reward pop-up.

import { CONFIG } from './config.js';
import { formatRewards, addLog } from './log.js';
import { revealBeacon, countProgress } from './world.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * What each kind of body yields and the note the survey array files with it.
 * Every kind pays at least a little data and alloy, so charting a body always
 * moves both readouts. `hull` is only negative for a ruin: the one hazard left
 * in the survey.
 */
export const SURVEY_TABLE = Object.freeze({
  star: {
    data: 14,
    alloy: 5,
    fuel: 12,
    hull: 0,
    note: 'A stable photosphere with a clean limb; the array can use it as a fixed point for the rest of the chart.',
  },
  rock: {
    data: 3,
    alloy: 5,
    fuel: 0,
    hull: 0,
    note: 'Dry bedrock with one clean fold line; the north shelf is worth a second pass before the light turns.',
  },
  ice: {
    data: 4,
    alloy: 2,
    fuel: 6,
    hull: 0,
    note: 'Volatiles under a brittle crust; the shelf is sound, so mark the safe landing and leave the rest to the next survey.',
  },
  gas: {
    data: 4,
    alloy: 2,
    fuel: 9,
    hull: 0,
    note: 'Banded cloud decks with no lightning on this face; a slow pass will fill a tank without waking the weather.',
  },
  ocean: {
    data: 7,
    alloy: 3,
    fuel: 2,
    hull: 0,
    note: 'Open water and a circular current; something under the shelf is returning our echo a half-second late.',
  },
  ruin: {
    data: 9,
    alloy: 4,
    fuel: 0,
    hull: -8,
    note: 'Right angles that do not belong to the local rock; chart the outline from a distance and keep the array clear.',
  },
  derelict: {
    data: 5,
    alloy: 8,
    fuel: 1,
    hull: 0,
    note: 'A hull with no transponder, cut clean along the spine; salvage what the dark has not already taken.',
  },
  beacon: {
    data: 20,
    alloy: 8,
    fuel: 9,
    hull: 0,
    note: 'Not a star at all: a marker still holding a fix on a map older than the colony that found it.',
  },
});

/** The kind a body presents to the survey array (rock, ice, gas, ocean, ruin...). */
export function bodyKind(body) {
  if (!body) return 'unknown';
  return body.kind ?? 'rock';
}

/** The yield table entry for a body. Exported so the system card can show it. */
export function surveyYield(body) {
  return SURVEY_TABLE[bodyKind(body)] ?? SURVEY_TABLE.rock;
}

export function bodyKnownLabel(body) {
  if (!body) return 'Unknown';
  return body.scanned ? body.label : 'Unresolved body';
}

export function bodyIsScanned(body) {
  return Boolean(body && body.scanned);
}

export function scanProgress(state, now = performance.now()) {
  if (!state?.scan) return 0;
  const elapsed = now - state.scan.start;
  return clamp(elapsed / state.scan.duration, 0, 1);
}

export function startScan(state, world, now = performance.now()) {
  if (!state || !world) return { ok: false, reason: 'Survey array unavailable' };
  if (state.ending) return { ok: false, reason: 'Mission ended' };
  if (state.phase !== 'idle') return { ok: false, reason: 'Cannot scan while the ship is busy' };
  if (state.scan) return { ok: false, reason: 'Survey already in progress' };
  const system = world.systems[state.current];
  const body = system?.bodies[state.selectedBody];
  if (!body) return { ok: false, reason: 'No body selected' };
  if (body.scanned) return { ok: false, reason: 'Body already charted' };
  state.scan = {
    systemIndex: state.current,
    bodyIndex: state.selectedBody,
    start: now,
    duration: CONFIG.scanMs,
    progress: 0,
  };
  return { ok: true, body, system };
}

export function cancelScan(state) {
  if (!state?.scan) return false;
  state.scan = null;
  return true;
}

/** Apply a finished scan to the selected body. Shared by live play and the debug API. */
function applyScan(state, world, system, body) {
  const kind = bodyKind(body);
  const yields = surveyYield(body);
  const rewards = {
    data: yields.data,
    alloy: yields.alloy,
    fuel: yields.fuel,
    hull: yields.hull ?? 0,
    relic: Boolean(body.relic),
  };
  body.scanned = true;
  body.scannedTurn = state.turn;
  state.stats.scans += 1;

  state.fuel = clamp(state.fuel + rewards.fuel, 0, CONFIG.fuelMax);
  state.alloy += rewards.alloy;
  state.data += rewards.data;
  if (rewards.relic) state.stats.relics += 1;
  if (rewards.hull) {
    state.hull = clamp(state.hull + rewards.hull, 0, CONFIG.hullMax);
    state.stats.hullLost += Math.abs(rewards.hull);
  }

  const rewardText = formatRewards(rewards);
  const suffix = rewardText ? ` ${rewardText}.` : '';
  addLog(
    state,
    `Survey note, ${body.designation}: ${yields.note}${suffix}`,
    rewards.hull ? 'danger' : 'scan',
  );
  if (rewards.relic) {
    addLog(state, `Recovered a pre-collapse relic from ${body.designation}.`, 'beacon');
  }

  let beaconRevealedNow = false;
  const progress = countProgress(world);
  if (!world.beaconRevealed && progress.bodies >= CONFIG.beaconGoal) {
    beaconRevealedNow = revealBeacon(world);
    if (beaconRevealedNow) {
      const beaconName = world.systems[world.beaconIndex].name;
      addLog(
        state,
        `Beacon signal triangulated: ${beaconName}. The fix is logged.`,
        'beacon',
      );
      if (state.current === world.beaconIndex) {
        state.selectedBody = world.beaconBody.index;
      }
    }
  }

  return {
    ok: true,
    body,
    system,
    kind,
    rewards,
    progress,
    beaconRevealed: beaconRevealedNow,
    beaconName: world.systems[world.beaconIndex].name,
    victory: body.archetype === 'beacon',
    hullBroken: state.hull <= 0,
  };
}

export function completeScan(state, world, now = performance.now()) {
  const scan = state.scan;
  if (!scan) return null;
  const system = world.systems[state.current];
  // A scan belongs to the system it began in; a jump cancels it in main.js,
  // but checking here keeps the API safe if that guard is ever bypassed.
  if (scan.systemIndex !== state.current) {
    state.scan = null;
    return { ok: false, reason: 'Survey target left behind' };
  }
  const body = system?.bodies[scan.bodyIndex];
  state.scan = null;
  if (!body || body.scanned) return { ok: false, reason: 'Nothing left to scan' };
  return applyScan(state, world, system, body);
}

/** Finish the selected body immediately (debug API / screenshot setup). */
export function completeSelectedScan(state, world, now = performance.now()) {
  if (!state || !world || state.ending) return { ok: false, reason: 'Mission ended' };
  if (state.phase !== 'idle') return { ok: false, reason: 'Cannot scan while the ship is busy' };
  const system = world.systems[state.current];
  const body = system?.bodies[state.selectedBody];
  if (!body) return { ok: false, reason: 'No body selected' };
  if (body.scanned) return { ok: false, reason: 'Body already charted' };
  state.scan = null;
  return applyScan(state, world, system, body);
}

/** Advance the active scan. Returns a result when it completes, otherwise null. */
export function updateScan(state, world, now = performance.now()) {
  if (!state?.scan) return null;
  const progress = scanProgress(state, now);
  state.scan.progress = progress;
  if (progress < 1) return null;
  return completeScan(state, world, now);
}
