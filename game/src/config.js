// Tuning values for Void Cartographer. Everything here is deterministic: no
// value depends on wall-clock time or an unseeded random number generator.

export const CONFIG = Object.freeze({
  seed: 20261204,
  systemCount: 18,
  beaconGoal: 12,

  fuelMax: 100,
  hullMax: 100,
  // Enough for a short route, not enough to burn through the map: a four-jump
  // run has to watch the tank and decide when to refine alloy.
  startFuel: 46,
  startAlloy: 14,
  startData: 6,
  startHull: 100,

  scanMs: 1200,
  jumpMs: 620,
  lyScale: 55,
  fuelPerLy: 0.42,
  minJumpCost: 2,

  refuelArrival: 9,
  refuelManual: 14,

  logLimit: 90,
  starfield: 620,
  jumpDamageChance: 0,

  // The star map leaves room for the HUD, the ship-log sidebar and the local
  // system panel in the lower-left quadrant.
  map: {
    left: 34,
    top: 108,
    rightInset: 390,
    bottomInset: 92,
  },
  reserved: {
    x: 0.47,
    y: 0.38,
  },
});

export const COLORS = Object.freeze({
  void: '#04060d',
  navy: '#07101f',
  cyan: '#7fe8ff',
  cyanDim: 'rgba(127, 232, 255, 0.42)',
  cyanFaint: 'rgba(127, 232, 255, 0.13)',
  amber: '#ffc46b',
  amberDim: 'rgba(255, 196, 107, 0.55)',
  text: '#e8f3ff',
  muted: '#8193ad',
  danger: '#ff7d84',
  violet: '#b68cff',
  green: '#8dffc4',
});

export const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const BODY_LETTERS = ['b', 'c', 'd', 'e', 'f'];

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
