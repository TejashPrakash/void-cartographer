// The discovery log. Entries are prepended so the newest is always first,
// and each one carries a deterministic mission-clock timestamp.

import { CONFIG } from './config.js';

export function clockLabel(minutes) {
  const total = Math.max(0, Math.floor(minutes));
  const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function turnLabel(turn) {
  return `T${String(Math.max(0, Math.floor(turn))).padStart(2, '0')}`;
}

export function addLog(state, text, kind = 'info') {
  if (!state || typeof text !== 'string') return null;
  const message = text.trim();
  if (!message) return null;
  if (!Array.isArray(state.log)) state.log = [];
  const entry = {
    id: (state.log[0]?.id ?? 0) + 1,
    text: message,
    kind,
    turn: state.turn,
    stamp: clockLabel(state.clock),
  };
  state.log.unshift(entry);
  if (state.log.length > CONFIG.logLimit) state.log.length = CONFIG.logLimit;
  state.clock += 1;
  state.logVersion = (state.logVersion ?? 0) + 1;
  return entry;
}

export function formatRewards(rewards) {
  if (!rewards) return '';
  const parts = [];
  if (rewards.data) parts.push(`+${rewards.data} data`);
  if (rewards.alloy) parts.push(`+${rewards.alloy} alloy`);
  if (rewards.fuel) parts.push(`+${rewards.fuel} fuel`);
  if (rewards.relic) parts.push('relic recovered');
  if (rewards.hull) parts.push(`hull ${rewards.hull}`);
  return parts.join(' \u00b7 ');
}

export function seedOpeningLog(state, world) {
  const start = world.systems[state.current];
  addLog(state, 'Ship log online. Navigator interface linked to survey array.', 'system');
  addLog(state, 'Beacon protocol: chart 12 bodies to triangulate the signal.', 'beacon');
  addLog(state, 'Departure survey cleared: no bodies charted in this sector yet.', 'system');
  addLog(state, `Docked at ${start?.name ?? 'Nyx Gate'}. ${start?.bodies.length ?? 0} bodies in local space.`, 'jump');
}
