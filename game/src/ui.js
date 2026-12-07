// DOM-side UI: HUD readouts, the objective card, the discovery log, the local
// system footer, small transient notices and the ending panel. Everything here
// reads state; nothing mutates the run.

import { CONFIG } from './config.js';
import { systemStatus, countProgress } from './world.js';
import { bodyKnownLabel } from './scan.js';
import { turnLabel } from './log.js';

const refs = {};
let lastLogKey = '';
let lastEndingKey = '';

export function initUI() {
  const ids = [
    'hud-fuel', 'hud-fuel-bar', 'hud-alloy', 'hud-data', 'hud-hull', 'hud-turn', 'hud-system',
    'hud-hull-bar', 'charted-count', 'obj-count', 'obj-bar', 'obj-pct', 'obj-state', 'obj-text',
    'system-title', 'system-tag', 'body-pick', 'system-detail', 'system-hint', 'log-list', 'log-signal',
    'toast', 'ending', 'ending-title', 'ending-sub', 'ending-stats', 'ending-kicker',
  ];
  for (const id of ids) refs[id] = document.getElementById(id);
}

function setText(id, text) {
  const el = refs[id];
  if (el && el.textContent !== String(text)) el.textContent = String(text);
}

export function updateHUD(state, world, progress) {
  setText('hud-fuel', Math.round(state.fuel));
  setText('hud-alloy', Math.round(state.alloy));
  setText('hud-data', Math.round(state.data));
  setText('hud-hull', Math.round(state.hull));
  setText('hud-turn', String(state.turn).padStart(2, '0'));
  setText('hud-system', world.systems[state.current]?.name?.toUpperCase() ?? 'UNKNOWN');
  setText('charted-count', `${progress?.systems ?? 0} / ${world.systems.length}`);
  if (refs['hud-fuel-bar']) {
    const pct = Math.max(0, Math.min(100, (state.fuel / CONFIG.fuelMax) * 100));
    refs['hud-fuel-bar'].style.width = `${pct}%`;
    refs['hud-fuel-bar'].classList.toggle('low', state.fuel <= 20);
  }
  if (refs['hud-hull-bar']) {
    const pct = Math.max(0, Math.min(100, (state.hull / CONFIG.hullMax) * 100));
    refs['hud-hull-bar'].style.width = `${pct}%`;
    refs['hud-hull-bar'].classList.toggle('low', state.hull <= 30);
  }
  if (refs['log-signal']) {
    let signal = 'NOMINAL';
    if (state.ending) signal = state.ending.type === 'win' ? 'BEACON LOCKED' : 'SIGNAL LOST';
    else if (state.scan) signal = 'SCANNING';
    else if (state.refine) signal = 'REFINING';
    else if (state.hull <= 30) signal = 'HULL CRITICAL';
    else if (state.fuel <= 20) signal = 'LOW FUEL';
    refs['log-signal'].textContent = signal;
  }
}

export function updateSystem(state, world) {
  const system = world.systems[state.current];
  if (!system) return;
  setText('system-title', system.name.toUpperCase());
  const status = systemStatus(system);
  setText('system-tag', status.toUpperCase());
  if (refs['system-tag']) refs['system-tag'].className = `tag ${status}`;
  const body = system.bodies[state.selectedBody];
  const scan = state.scan;
  const refine = state.refine;
  const scanning = scan && scan.bodyIndex !== undefined;
  setText('body-pick', `BODY ${Math.min(state.selectedBody + 1, system.bodies.length)} / ${system.bodies.length}`);
  if (refs['system-detail']) {
    if (refine) {
      const pct = Math.round((refine.progress ?? 0) * 100);
      refs['system-detail'].textContent = `REFINING ALLOY AT STAR \u00b7 ${pct}%`;
    } else if (scan) {
      const pct = Math.round((scan.progress ?? 0) * 100);
      refs['system-detail'].textContent = `SCANNING ${body?.designation?.toUpperCase() ?? 'BODY'} \u00b7 ${pct}%`;
    } else if (body) {
      refs['system-detail'].textContent = `${body.designation.toUpperCase()} \u00b7 ${bodyKnownLabel(body).toUpperCase()}`;
    } else {
      refs['system-detail'].textContent = 'NO BODY SELECTED';
    }
  }
  if (refs['system-hint']) {
    const volatiles = system.fuelSource ? 'VOLATILES DETECTED \u00b7 ' : '';
    refs['system-hint'].textContent = `${volatiles}1\u20134 SELECT \u00b7 SPACE SCAN \u00b7 F REFUEL (3 ALLOY \u2192 12 FUEL)`;
  }
}

export function updateObjective(state, world) {
  const el = refs['obj-count'];
  if (!el) return;
  const progress = countProgress(world);
  const goal = CONFIG.beaconGoal;
  const pct = Math.max(0, Math.min(100, Math.round((progress.bodies / goal) * 100)));
  setText('obj-count', `${progress.bodies} / ${goal} BODIES`);
  setText('obj-pct', `${pct}%`);
  if (refs['obj-bar']) {
    refs['obj-bar'].style.width = `${pct}%`;
    refs['obj-bar'].classList.toggle('beacon', progress.bodies >= goal);
  }
  const stateEl = refs['obj-state'];
  if (stateEl) {
    if (state.ending?.type === 'win' || progress.bodies >= goal) {
      stateEl.textContent = 'COMPLETE';
      stateEl.className = 'obj-state complete';
    } else if (world.beaconRevealed) {
      stateEl.textContent = 'BEACON LOCK';
      stateEl.className = 'obj-state revealed';
    } else {
      stateEl.textContent = 'ACTIVE';
      stateEl.className = 'obj-state';
    }
  }
  setText('obj-text', `${goal - Math.min(goal, progress.bodies)} bodies left to triangulate the beacon signal.`);
}

export function updateLog(state) {
  const list = refs['log-list'];
  if (!list) return;
  const key = `${state.runId ?? 1}:${state.logVersion ?? 0}:${state.log?.length ?? 0}`;
  if (key === lastLogKey) return;
  lastLogKey = key;
  const entries = state.log ?? [];
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = `log-entry kind-${entry.kind ?? 'info'}`;
    const stamp = document.createElement('div');
    stamp.className = 'log-stamp';
    const turn = document.createElement('b');
    turn.textContent = turnLabel(entry.turn);
    stamp.append(turn, document.createTextNode(entry.stamp ?? ''));
    const text = document.createElement('div');
    text.className = 'log-text';
    text.textContent = entry.text;
    row.append(stamp, text);
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}

export function updateToast(state, now) {
  const el = refs.toast;
  if (!el) return;
  if (state.toast && now < state.toast.until) {
    el.textContent = state.toast.text;
    el.className = `toast show ${state.toast.kind ?? ''}`;
  } else if (el.classList.contains('show')) {
    el.className = 'toast';
  }
}

function makeStat(label, value) {
  const cell = document.createElement('div');
  cell.className = 'ending-stat';
  const b = document.createElement('b');
  b.textContent = String(value);
  const span = document.createElement('span');
  span.textContent = label;
  cell.append(b, span);
  return cell;
}

/**
 * The full-screen expedition ending. The counts come from the snapshot taken
 * when the ending was set, so a stray frame cannot change them after the fact.
 */
export function renderEnding(state, world) {
  const el = refs.ending;
  if (!el) return;
  const ending = state.ending;
  const key = ending
    ? `${state.runId ?? 1}:${ending.type}:${ending.bodies}:${ending.systems}:${ending.turns}:${ending.fuel}`
    : `none:${state.runId ?? 1}`;
  if (key === lastEndingKey) return;
  lastEndingKey = key;

  if (!ending) {
    el.className = 'ending';
    el.setAttribute('aria-hidden', 'true');
    return;
  }

  const win = ending.type !== 'lose';
  el.className = `ending show${win ? '' : ' lose'}`;
  el.setAttribute('aria-hidden', 'false');

  const beacon = world.systems[world.beaconIndex];
  const beaconName = beacon?.name ?? 'the beacon';
  const starLabel = beacon?.star?.label ?? 'dead';
  const chartWord = ending.bodies === CONFIG.beaconGoal ? 'Twelve' : String(ending.bodies);

  if (win) {
    setText('ending-kicker', 'EXPEDITION COMPLETE \u00b7 SECTOR 7');
    setText('ending-title', 'THE BEACON ANSWERS');
    setText(
      'ending-sub',
      `${chartWord} charts converged on ${beaconName}: the signal was never a distress call but a lighthouse, a ${starLabel} star left burning as a door for whoever finished the map. The survey array logs the fix, then goes quiet.`,
    );
  } else {
    setText('ending-kicker', 'EXPEDITION LOST \u00b7 SECTOR 7');
    setText('ending-title', 'SIGNAL LOST');
    setText(
      'ending-sub',
      ending.reason === 'hull'
        ? 'The hull gave out between one chart and the next. The array kept recording until the power failed.'
        : `The last tank ran dry at ${world.systems[state.current]?.name ?? 'the edge of the chart'}, with no alloy left to refine and no volatiles in reach. The beacon stays unresolved.`,
    );
  }

  const stats = refs['ending-stats'];
  if (stats) {
    stats.replaceChildren(
      makeStat('BODIES CHARTED', ending.bodies),
      makeStat('SYSTEMS VISITED', ending.systems),
      makeStat('TURNS TAKEN', ending.turns),
      makeStat('FUEL LEFT', ending.fuel),
    );
  }
}
