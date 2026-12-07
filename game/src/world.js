// Galaxy generation for Void Cartographer. A fixed seed always produces the
// same eighteen systems, lanes, stars and bodies; scan.js owns their yields.

import { CONFIG, BODY_LETTERS } from './config.js';

/** Small, fast, deterministic PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAME_POOL = [
  'Vela Reach',
  'Kepler-9',
  'Cinderfall',
  'Orpheus',
  'Talos Drift',
  'Erebus',
  'Sable Hollow',
  'Icarus',
  'Lumen',
  'Carina',
  'Pale Harbor',
  'Meridian',
  'Ashfall',
  'Tethys',
  "Vera's Light",
  'Solace',
  'Kestrel',
];

export const STAR_TYPES = [
  { id: 'yellow', label: 'G-class', color: '#ffd9a0', glow: '#ffb45e', size: 5.4, weight: 4 },
  { id: 'orange', label: 'K-class', color: '#ffb877', glow: '#ff8c47', size: 4.9, weight: 3 },
  { id: 'red', label: 'M-dwarf', color: '#ff7d72', glow: '#ff4f58', size: 4.2, weight: 3 },
  { id: 'blue', label: 'B-class', color: '#a9dcff', glow: '#5bb9ff', size: 6.1, weight: 2 },
  { id: 'binary', label: 'Binary', color: '#ffe6b0', glow: '#ffc46b', size: 4.2, weight: 2 },
  { id: 'neutron', label: 'Neutron', color: '#d8f7ff', glow: '#8fe9ff', size: 3.2, weight: 1 },
];

// Body archetypes. `weight` is used while generating systems; the beacon is
// added separately once the player has charted enough bodies. `kind` is the
// survey classification (rock, ice, gas, ocean, ruin, derelict); scan.js owns
// what each kind yields.
export const BODY_TYPES = {
  rocky: {
    id: 'rocky',
    kind: 'rock',
    label: 'Rocky planet',
    short: 'ROCKY',
    color: '#c99b6c',
    rim: '#f3c792',
    weight: 3,
  },
  frozen: {
    id: 'frozen',
    kind: 'ice',
    label: 'Frozen moon',
    short: 'FROZEN',
    color: '#9cc8e8',
    rim: '#d9f0ff',
    weight: 3,
  },
  ocean: {
    id: 'ocean',
    kind: 'ocean',
    label: 'Ocean world',
    short: 'OCEAN',
    color: '#3fb8c0',
    rim: '#8ff4e8',
    weight: 2,
  },
  ice: {
    id: 'ice',
    kind: 'ice',
    label: 'Ice moon',
    short: 'ICE',
    color: '#c9f2ff',
    rim: '#f2ffff',
    weight: 2,
  },
  gas: {
    id: 'gas',
    kind: 'gas',
    label: 'Gas giant',
    short: 'GAS',
    color: '#e8ac62',
    rim: '#ffd9a0',
    weight: 2,
  },
  derelict: {
    id: 'derelict',
    kind: 'derelict',
    label: 'Derelict',
    short: 'DERELICT',
    color: '#97a5b6',
    rim: '#d6e1ef',
    weight: 2,
    relicChance: 0.35,
  },
  anomaly: {
    id: 'anomaly',
    kind: 'ruin',
    label: 'Unstable anomaly',
    short: 'ANOMALY',
    color: '#bd83ff',
    rim: '#efd2ff',
    weight: 2,
    hazard: true,
    relicChance: 0.18,
  },
  barren: {
    id: 'barren',
    kind: 'rock',
    label: 'Barren world',
    short: 'BARREN',
    color: '#8e8376',
    rim: '#c7b8a5',
    weight: 2,
  },
  beacon: {
    id: 'beacon',
    kind: 'beacon',
    label: 'Ancient beacon',
    short: 'BEACON',
    color: '#ffe08a',
    rim: '#ffffff',
    weight: 0,
  },
};

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function pickWeighted(rng) {
  const pool = ['rocky', 'frozen', 'ocean', 'ice', 'gas', 'derelict', 'anomaly', 'barren'];
  let total = 0;
  for (const id of pool) total += BODY_TYPES[id].weight;
  let roll = rng() * total;
  for (const id of pool) {
    roll -= BODY_TYPES[id].weight;
    if (roll <= 0) return id;
  }
  return 'rocky';
}

function pickStar(rng) {
  let total = 0;
  for (const star of STAR_TYPES) total += star.weight;
  let roll = rng() * total;
  for (const star of STAR_TYPES) {
    roll -= star.weight;
    if (roll <= 0) return star;
  }
  return STAR_TYPES[0];
}

function makeBody(systemName, index, archetype, rng) {
  const type = BODY_TYPES[archetype];
  const designation = `${systemName} ${BODY_LETTERS[index] ?? 'g'}`;
  return {
    index,
    designation,
    name: designation,
    archetype,
    kind: type.kind,
    label: type.label,
    short: type.short,
    color: type.color,
    rim: type.rim,
    // A relic is a fact about this body, decided once at generation time; the
    // scan only reveals it.
    relic: rng() < (type.relicChance ?? 0),
    scanned: false,
    scannedTurn: null,
    angle: rng() * Math.PI * 2,
    size: 0.9 + rng() * 0.35,
  };
}

function buildPositions(rng, count) {
  const positions = [{ x: 0.16, y: 0.2 }];
  let guard = 0;
  while (positions.length < count && guard < 12000) {
    guard += 1;
    const x = 0.05 + rng() * 0.9;
    const y = 0.06 + rng() * 0.88;
    if (x < CONFIG.reserved.x && y > CONFIG.reserved.y) continue;
    let clear = true;
    for (const p of positions) {
      const dx = p.x - x;
      const dy = (p.y - y) * 0.72;
      if (Math.hypot(dx, dy) < 0.118) {
        clear = false;
        break;
      }
    }
    if (clear) positions.push({ x, y });
  }
  // Deterministic fallback grid, outside the local-system panel.
  if (positions.length < count) {
    for (let row = 0; row < 6 && positions.length < count; row += 1) {
      for (let col = 0; col < 6 && positions.length < count; col += 1) {
        const x = 0.52 + col * 0.082;
        const y = 0.08 + row * 0.145;
        if (positions.some((p) => Math.hypot(p.x - x, (p.y - y) * 0.72) < 0.09)) continue;
        positions.push({ x: Math.min(0.95, x), y: Math.min(0.94, y) });
      }
    }
  }
  return positions.slice(0, count);
}

function buildEdges(systems, rng) {
  const edges = new Map();
  const addEdge = (a, b) => {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    edges.set(`${lo}-${hi}`, { a: lo, b: hi });
  };
  const dist = (a, b) => Math.hypot(systems[a].x - systems[b].x, (systems[a].y - systems[b].y) * 0.72);

  // A minimum spanning tree guarantees every system can be reached.
  const inTree = new Set([0]);
  while (inTree.size < systems.length) {
    let best = null;
    for (const a of inTree) {
      for (let b = 0; b < systems.length; b += 1) {
        if (inTree.has(b)) continue;
        const d = dist(a, b);
        if (!best || d < best.d) best = { a, b, d };
      }
    }
    if (!best) break;
    addEdge(best.a, best.b);
    inTree.add(best.b);
  }

  // Two nearest neighbours per system make loops and alternate routes.
  for (let i = 0; i < systems.length; i += 1) {
    const nearest = [];
    for (let j = 0; j < systems.length; j += 1) {
      if (i !== j) nearest.push({ j, d: dist(i, j) });
    }
    nearest.sort((a, b) => a.d - b.d);
    for (const n of nearest.slice(0, 2)) addEdge(i, n.j);
    // Never leave a dead end with only a single lane.
    if (nearest.length > 1) addEdge(i, nearest[1].j);
  }

  // A couple of long-range lanes keep the map from feeling like a tree.
  const extras = Math.floor(systems.length * 0.2);
  for (let k = 0; k < extras; k += 1) {
    const a = Math.floor(rng() * systems.length);
    let far = 0;
    let farD = -1;
    for (let b = 0; b < systems.length; b += 1) {
      if (a === b) continue;
      const d = dist(a, b);
      if (d > farD) {
        farD = d;
        far = b;
      }
    }
    addEdge(a, far);
  }

  return [...edges.values()];
}

function bfs(adjacency, start) {
  const hops = new Array(adjacency.length).fill(Infinity);
  hops[start] = 0;
  const queue = [start];
  while (queue.length) {
    const at = queue.shift();
    for (const next of adjacency[at]) {
      if (hops[next] === Infinity) {
        hops[next] = hops[at] + 1;
        queue.push(next);
      }
    }
  }
  return hops;
}

export function generateWorld(seed = CONFIG.seed) {
  const rng = createRng(seed);
  const positions = buildPositions(rng, CONFIG.systemCount);
  const names = ['Nyx Gate', ...shuffle(NAME_POOL.slice(), rng)];

  const systems = positions.map((pos, i) => ({
    id: i,
    name: names[i] ?? `System ${i + 1}`,
    x: pos.x,
    y: pos.y,
    star: i === 0 ? STAR_TYPES[0] : pickStar(rng),
    bodies: [],
    neighbors: [],
    fuelSource: false,
  }));

  const edges = buildEdges(systems, rng);
  for (const edge of edges) {
    systems[edge.a].neighbors.push(edge.b);
    systems[edge.b].neighbors.push(edge.a);
  }
  for (const system of systems) {
    system.neighbors.sort((a, b) => {
      const da = Math.hypot(systems[a].x - system.x, systems[a].y - system.y);
      const db = Math.hypot(systems[b].x - system.x, systems[b].y - system.y);
      return da - db;
    });
  }

  const hops = bfs(systems.map((s) => s.neighbors), 0);
  let beaconIndex = 1;
  let bestScore = -1;
  for (let i = 1; i < systems.length; i += 1) {
    const euclid = Math.hypot(systems[i].x - systems[0].x, systems[i].y - systems[0].y);
    const score = (Number.isFinite(hops[i]) ? hops[i] : 0) * 10 + euclid;
    if (score > bestScore) {
      bestScore = score;
      beaconIndex = i;
    }
  }

  for (let i = 0; i < systems.length; i += 1) {
    const system = systems[i];
    const isStart = i === 0;
    const isBeacon = i === beaconIndex;
    const count = isBeacon ? 2 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 3);
    const bodies = [];
    for (let j = 0; j < count; j += 1) {
      let archetype = pickWeighted(rng);
      if (isStart && j === 0) archetype = 'ice';
      bodies.push(makeBody(system.name, j, archetype, rng));
    }
    system.bodies = bodies;
    system.fuelSource = bodies.some((b) => b.archetype === 'ice' || b.archetype === 'gas');
  }

  // A reliable scatter of fuel sources keeps the map traversable without
  // making every system a petrol station.
  for (let i = 1; i < systems.length; i += 2) {
    const system = systems[i];
    if (system.fuelSource) continue;
    const slot = system.bodies.findIndex((b) => b.archetype !== 'beacon');
    if (slot === -1) continue;
    system.bodies[slot] = makeBody(system.name, slot, i % 4 === 1 ? 'gas' : 'ice', rng);
    system.fuelSource = true;
  }

  // Nothing is pre-charted: the opening view of a run is a blank survey, and
  // the mission counter honestly starts at zero.

  const beaconSystem = systems[beaconIndex];
  const beaconBody = makeBody(beaconSystem.name, beaconSystem.bodies.length, 'beacon', rng);
  beaconBody.designation = `${beaconSystem.name} \u03a9`;
  beaconBody.short = 'BEACON';
  beaconBody.label = 'Ancient beacon';

  return {
    seed,
    systems,
    edges,
    startIndex: 0,
    beaconIndex,
    beaconBody,
    beaconRevealed: false,
  };
}

/** The survey ring state: unknown, partially scanned, or fully charted. */
export function systemStatus(system) {
  if (!system || !system.bodies.length) return 'unknown';
  const scanned = system.bodies.reduce((n, body) => n + (body.scanned ? 1 : 0), 0);
  if (scanned === 0) return 'unknown';
  return scanned === system.bodies.length ? 'charted' : 'scanned';
}

/** Body/system counts used by the HUD, objective card and ship log. */
export function countProgress(world) {
  let bodies = 0;
  let systems = 0;
  let chartedSystems = 0;
  for (const system of world.systems) {
    const scanned = system.bodies.reduce((n, body) => n + (body.scanned ? 1 : 0), 0);
    bodies += scanned;
    if (scanned > 0) systems += 1;
    if (scanned > 0 && scanned === system.bodies.length) chartedSystems += 1;
  }
  return { bodies, systems, chartedSystems };
}

export function revealBeacon(world) {
  if (world.beaconRevealed) return false;
  world.beaconRevealed = true;
  const beaconSystem = world.systems[world.beaconIndex];
  world.beaconBody.index = beaconSystem.bodies.length;
  beaconSystem.bodies.push(world.beaconBody);
  return true;
}
