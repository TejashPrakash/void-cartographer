// Canvas rendering: the galaxy map, the ship, the selected-system card and the
// lower-left local survey panel. All drawing is plain Canvas 2D.

import { CONFIG, COLORS, FONT_STACK } from './config.js';
import { createRng, systemStatus } from './world.js';
import { distanceLy, fuelCost, isAdjacent } from './ship.js';
import { bodyKind, surveyYield } from './scan.js';

const TAU = Math.PI * 2;
const STATUS_COLOR = {
  unknown: 'rgba(132, 152, 180, 0.42)',
  scanned: COLORS.amber,
  charted: COLORS.cyan,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function makeStars(count, seed) {
  const rng = createRng(seed);
  const stars = [];
  for (let i = 0; i < count; i += 1) {
    stars.push({
      x: rng(),
      y: rng(),
      size: rng() < 0.86 ? 0.4 + rng() * 0.9 : 1.2 + rng() * 1.5,
      alpha: 0.18 + rng() * 0.7,
      phase: rng() * TAU,
      tint: rng(),
    });
  }
  return stars;
}

function starTint(tint) {
  if (tint > 0.93) return '255, 214, 160';
  if (tint > 0.82) return '168, 218, 255';
  return '226, 240, 255';
}

function fitCanvas(canvas, ctx) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width, height };
}

export function createRenderer(mapCanvas, systemCanvas) {
  const mapCtx = mapCanvas.getContext('2d');
  const sysCtx = systemCanvas.getContext('2d');
  if (!mapCtx || !sysCtx) throw new Error('Canvas 2D is not available in this browser.');
  const stars = makeStars(CONFIG.starfield, (CONFIG.seed ^ 0x9e3779b9) >>> 0);
  let mapW = 1;
  let mapH = 1;
  let sysW = 1;
  let sysH = 1;
  let mapNodes = [];
  let bodyLayout = [];

  function mapRect() {
    const right = Math.max(480, mapW - CONFIG.map.rightInset);
    const bottom = Math.max(340, mapH - CONFIG.map.bottomInset);
    return {
      left: CONFIG.map.left,
      top: CONFIG.map.top,
      right,
      bottom,
      width: Math.max(1, right - CONFIG.map.left),
      height: Math.max(1, bottom - CONFIG.map.top),
    };
  }

  function project(system, rect) {
    return {
      x: rect.left + system.x * rect.width,
      y: rect.top + system.y * rect.height,
    };
  }

  function drawBackdrop(ctx, width, height, time) {
    const sky = ctx.createLinearGradient(0, 0, width * 0.35, height);
    sky.addColorStop(0, '#04070f');
    sky.addColorStop(0.48, '#071021');
    sky.addColorStop(1, '#03050b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const blobs = [
      [width * 0.28, height * 0.28, width * 0.36, '39, 108, 168', 0.16],
      [width * 0.72, height * 0.55, width * 0.34, '86, 52, 150', 0.13],
      [width * 0.5, height * 0.94, width * 0.42, '154, 91, 38', 0.08],
      [width * 0.84, height * 0.12, width * 0.2, '48, 121, 153', 0.09],
    ];
    for (const [x, y, radius, rgb, alpha] of blobs) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, `rgba(${rgb}, ${alpha})`);
      glow.addColorStop(0.46, `rgba(${rgb}, ${alpha * 0.42})`);
      glow.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    for (const star of stars) {
      const twinkle = 0.72 + Math.sin(time * 0.0011 + star.phase) * 0.28;
      const alpha = star.alpha * twinkle;
      const x = star.x * width;
      const y = star.y * height;
      ctx.fillStyle = `rgba(${starTint(star.tint)}, ${alpha.toFixed(3)})`;
      if (star.size < 1.2) {
        ctx.fillRect(x, y, star.size, star.size);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, star.size * 0.55, 0, TAU);
        ctx.fill();
      }
    }
  }

  function laneActive(world, state, edge) {
    if (!state) return false;
    const a = edge.a === state.current;
    const b = edge.b === state.current;
    return a || b;
  }

  function laneSelected(state, edge) {
    if (!state) return false;
    return (
      (edge.a === state.current && edge.b === state.selected) ||
      (edge.b === state.current && edge.a === state.selected)
    );
  }

  function drawLanes(ctx, world, state, rect, time) {
    for (const edge of world.edges) {
      const a = world.systems[edge.a];
      const b = world.systems[edge.b];
      const p1 = project(a, rect);
      const p2 = project(b, rect);
      const active = laneActive(world, state, edge);
      const chosen = laneSelected(state, edge);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      if (chosen) {
        ctx.strokeStyle = 'rgba(255, 196, 107, 0.42)';
        ctx.lineWidth = 1.4;
        ctx.shadowColor = 'rgba(255, 180, 80, 0.5)';
        ctx.shadowBlur = 8;
      } else if (active) {
        ctx.strokeStyle = 'rgba(112, 220, 255, 0.26)';
        ctx.lineWidth = 1.2;
      } else {
        ctx.strokeStyle = 'rgba(92, 148, 210, 0.13)';
        ctx.lineWidth = 1;
      }
      ctx.stroke();
      ctx.restore();

      if (active) {
        const t = ((time * 0.00007 + edge.a * 0.17 + edge.b * 0.11) % 1);
        const x = p1.x + (p2.x - p1.x) * t;
        const y = p1.y + (p2.y - p1.y) * t;
        ctx.save();
        ctx.fillStyle = 'rgba(148, 235, 255, 0.7)';
        ctx.shadowColor = COLORS.cyan;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(x, y, 1.7, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawStarIcon(ctx, system, x, y, selected) {
    const star = system.star;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 24);
    glow.addColorStop(0, `${star.glow}55`);
    glow.addColorStop(0.5, `${star.glow}18`);
    glow.addColorStop(1, `${star.glow}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.shadowColor = star.glow;
    ctx.shadowBlur = selected ? 16 : 10;
    ctx.fillStyle = star.color;
    if (star.id === 'binary') {
      ctx.beginPath();
      ctx.arc(x - 3.1, y - 1.2, 3.1, 0, TAU);
      ctx.arc(x + 3.3, y + 1.4, 2.6, 0, TAU);
      ctx.fill();
    } else if (star.id === 'neutron') {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = star.color;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, star.size, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.beginPath();
      ctx.arc(x - star.size * 0.28, y - star.size * 0.28, star.size * 0.32, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStatusRing(ctx, x, y, status, time) {
    ctx.save();
    ctx.lineWidth = 1;
    if (status === 'unknown') {
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = STATUS_COLOR.unknown;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, TAU);
      ctx.stroke();
    } else if (status === 'scanned') {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(255, 196, 107, 0.6)';
      ctx.beginPath();
      ctx.arc(x, y, 16, -Math.PI / 2, Math.PI * 1.25);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(127, 232, 255, 0.72)';
      ctx.shadowColor = 'rgba(127, 232, 255, 0.65)';
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFuelBadge(ctx, x, y) {
    ctx.save();
    ctx.translate(x + 14, y - 13);
    ctx.fillStyle = 'rgba(255, 188, 90, 0.2)';
    ctx.strokeStyle = 'rgba(255, 196, 107, 0.75)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(3.2, 0);
    ctx.lineTo(0, 4);
    ctx.lineTo(-3.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawBeaconNode(ctx, x, y, time) {
    const pulse = 0.65 + Math.sin(time * 0.003) * 0.22;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = `rgba(255, 216, 118, ${pulse.toFixed(3)})`;
    ctx.fillStyle = 'rgba(255, 216, 118, 0.16)';
    ctx.shadowColor = 'rgba(255, 200, 90, 0.55)';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 11 + pulse * 2, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * TAU - Math.PI / 2;
      const radius = i % 2 === 0 ? 8 : 3.4;
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawReticle(ctx, x, y, time) {
    const pulse = 1 + Math.sin(time * 0.0034) * 0.06;
    const radius = 23 * pulse;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(time * 0.00035);
    ctx.strokeStyle = 'rgba(127, 232, 255, 0.78)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([5, 6]);
    ctx.shadowColor = 'rgba(127, 232, 255, 0.5)';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(-radius - 4, 0);
    ctx.lineTo(-radius - 9, 0);
    ctx.moveTo(radius + 4, 0);
    ctx.lineTo(radius + 9, 0);
    ctx.moveTo(0, -radius - 4);
    ctx.lineTo(0, -radius - 9);
    ctx.moveTo(0, radius + 4);
    ctx.lineTo(0, radius + 9);
    ctx.stroke();
    ctx.restore();
  }

  function drawShip(ctx, state, world, rect, time) {
    let x;
    let y;
    let angle = state.shipAngle;
    if (state.travel) {
      const from = project(world.systems[state.travel.from], rect);
      const to = project(world.systems[state.travel.to], rect);
      const t = clamp(state.travel.t, 0, 1);
      x = from.x + (to.x - from.x) * t;
      y = from.y + (to.y - from.y) * t;
      angle = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(x, y);
      ctx.strokeStyle = 'rgba(127, 232, 255, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.stroke();
      ctx.restore();
    } else {
      const at = project(world.systems[state.current], rect);
      x = at.x;
      y = at.y - 1 + Math.sin(time * 0.0022) * 1.1;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const flicker = 0.82 + Math.sin(time * 0.021) * 0.18;
    const glow = ctx.createRadialGradient(-10, 0, 0, -10, 0, 21);
    glow.addColorStop(0, `rgba(255, 208, 130, ${0.6 * flicker})`);
    glow.addColorStop(0.35, `rgba(255, 162, 64, ${0.28 * flicker})`);
    glow.addColorStop(1, 'rgba(255, 140, 40, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(-10, 0, 21, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-4, -2.7);
    ctx.lineTo(-13 - flicker * 3, 0);
    ctx.lineTo(-4, 2.7);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 185, 92, ${0.55 + flicker * 0.25})`;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-3.2, 0);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#eafcff';
    ctx.strokeStyle = 'rgba(127, 232, 255, 0.95)';
    ctx.lineWidth = 1;
    ctx.shadowColor = 'rgba(127, 232, 255, 0.9)';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawInfoCard(ctx, state, world, rect) {
    const selected = state.selected;
    const system = world.systems[selected];
    if (!system) return;
    const at = project(system, rect);
    const adjacent = selected === state.current || isAdjacent(world, state.current, selected);
    const noLane = selected !== state.current && !adjacent;
    const w = 216;
    const h = noLane ? 122 : 108;
    let x = at.x + 34;
    if (x + w > rect.right - 6) x = at.x - w - 34;
    let y = at.y - h / 2;
    y = clamp(y, rect.top + 6, rect.bottom - h - 6);

    // Keep the card clear of the local-survey panel in the lower-left.
    const panelTop = mapH - 76 - 348;
    if (x < 424 && y + h > panelTop - 8) {
      const above = panelTop - h - 18;
      if (above >= rect.top + 6) {
        y = above;
      } else {
        x = Math.max(x, 438);
        y = clamp(y, rect.top + 6, rect.bottom - h - 6);
      }
    }
    x = clamp(x, rect.left + 4, rect.right - w - 4);

    ctx.save();
    ctx.strokeStyle = 'rgba(127, 232, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(at.x, at.y);
    ctx.lineTo(x < at.x ? x + w : x, y + 18);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = 'rgba(6, 13, 27, 0.94)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(127, 200, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, w - 2, 2);
    ctx.fillStyle = 'rgba(127, 232, 255, 0.4)';
    ctx.fill();
    ctx.restore();

    const status = systemStatus(system);
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 7.5px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(148, 214, 240, 0.62)';
    ctx.fillText(selected === state.current ? 'CURRENT SYSTEM' : 'SELECTED SYSTEM', x + 12, y + 18);

    ctx.font = `650 14px ${FONT_STACK}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(system.name.toUpperCase(), x + 12, y + 37);

    ctx.font = `600 7px ${FONT_STACK}`;
    const statusText = status.toUpperCase();
    const statusColor = status === 'charted' ? COLORS.cyan : status === 'scanned' ? COLORS.amber : COLORS.muted;
    const statusWidth = ctx.measureText(statusText).width;
    ctx.fillStyle = statusColor;
    ctx.fillText(statusText, x + w - 12 - statusWidth, y + 18);

    ctx.strokeStyle = 'rgba(127, 200, 255, 0.13)';
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 46);
    ctx.lineTo(x + w - 12, y + 46);
    ctx.stroke();

    const metrics = [
      ['DISTANCE', selected === state.current ? '0.0 ly' : `${distanceLy(world, state.current, selected).toFixed(1)} ly`],
      ['JUMP FUEL', selected === state.current ? 'DOCKED' : adjacent ? String(fuelCost(world, state.current, selected)) : '\u2014'],
      ['BODIES SEEN', String(system.bodies.length)],
    ];
    const colWidth = (w - 24) / 3;
    metrics.forEach(([label, value], i) => {
      const cx = x + 12 + colWidth * i;
      ctx.font = `600 6.8px ${FONT_STACK}`;
      ctx.fillStyle = 'rgba(134, 154, 180, 0.78)';
      ctx.fillText(label, cx, y + 61);
      ctx.font = `650 12px ${FONT_STACK}`;
      ctx.fillStyle = i === 1 && adjacent ? COLORS.amber : COLORS.text;
      ctx.fillText(value, cx, y + 78);
    });

    if (noLane) {
      ctx.font = `600 7px ${FONT_STACK}`;
      ctx.fillStyle = 'rgba(255, 174, 108, 0.9)';
      ctx.fillText('NO DIRECT JUMP LANE \u00b7 SELECT A LINKED SYSTEM', x + 12, y + 100);
    }
  }

  function paintMap(state, world, time) {
    mapCtx.clearRect(0, 0, mapW, mapH);
    drawBackdrop(mapCtx, mapW, mapH, time);
    const rect = mapRect();
    drawLanes(mapCtx, world, state, rect, time);

    mapNodes = [];
    for (let i = 0; i < world.systems.length; i += 1) {
      const system = world.systems[i];
      const pos = project(system, rect);
      mapNodes.push(pos);
      const selected = i === state.selected;
      const status = systemStatus(system);
      if (i === world.beaconIndex && world.beaconRevealed) {
        drawBeaconNode(mapCtx, pos.x, pos.y, time);
      } else {
        drawStarIcon(mapCtx, system, pos.x, pos.y, selected);
      }
      drawStatusRing(mapCtx, pos.x, pos.y, status, time);
      if (system.fuelSource) drawFuelBadge(mapCtx, pos.x, pos.y);

      if (selected) drawReticle(mapCtx, pos.x, pos.y, time);

      const labelY = pos.y + 28;
      mapCtx.save();
      mapCtx.font = `600 9px ${FONT_STACK}`;
      mapCtx.textAlign = 'center';
      mapCtx.textBaseline = 'alphabetic';
      mapCtx.fillStyle = selected
        ? '#f2fdff'
        : status === 'charted'
          ? 'rgba(191, 239, 255, 0.9)'
          : 'rgba(145, 164, 190, 0.82)';
      if (selected) {
        mapCtx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        mapCtx.shadowBlur = 5;
      }
      mapCtx.fillText(system.name.toUpperCase(), pos.x, labelY);
      mapCtx.restore();
    }

    drawShip(mapCtx, state, world, rect, time);
    drawInfoCard(mapCtx, state, world, rect);
  }

  function bodyLayoutFor(world, state, width, height) {
    const system = world.systems[state.current];
    const bodies = system?.bodies ?? [];
    const cx = width / 2;
    const cy = height / 2 - 2;
    const maxRadius = Math.max(30, Math.min(width, height) / 2 - 17);
    const count = bodies.length;
    return bodies.map((body, i) => {
      const ratio = count <= 1 ? 0.68 : 0.42 + (i / (count - 1)) * 0.5;
      const orbit = maxRadius * ratio;
      const angle = body.angle;
      return {
        index: i,
        body,
        orbit,
        angle,
        x: cx + Math.cos(angle) * orbit,
        y: cy + Math.sin(angle) * orbit * 0.88,
        r: 9.5 + body.size * 3.5,
      };
    });
  }

  function drawUnresolved(ctx, item, selected) {
    const { x, y, r } = item;
    const fill = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    fill.addColorStop(0, 'rgba(39, 55, 78, 0.98)');
    fill.addColorStop(1, 'rgba(10, 17, 30, 0.98)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = selected ? 'rgba(127, 232, 255, 0.7)' : 'rgba(129, 153, 184, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(160, 188, 220, 0.5)';
    ctx.font = `650 ${Math.max(8, r * 0.8)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y + 0.5);
  }

  function drawBody(ctx, item, selected, time) {
    const { body, x, y, r } = item;
    if (!body.scanned) {
      drawUnresolved(ctx, item, selected);
      return;
    }
    ctx.save();
    if (body.archetype === 'beacon') {
      const pulse = 0.75 + Math.sin(time * 0.004) * 0.2;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 2.8);
      glow.addColorStop(0, `rgba(255, 218, 120, ${0.45 * pulse})`);
      glow.addColorStop(1, 'rgba(255, 200, 80, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.8, 0, TAU);
      ctx.fill();
    }
    const sphere = ctx.createRadialGradient(x - r * 0.38, y - r * 0.4, r * 0.12, x, y, r);
    sphere.addColorStop(0, body.rim);
    sphere.addColorStop(0.45, body.color);
    sphere.addColorStop(1, 'rgba(5, 9, 17, 0.98)');
    ctx.fillStyle = sphere;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(220, 248, 255, 0.22)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    if (body.archetype === 'gas') {
      ctx.strokeStyle = 'rgba(255, 234, 190, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.58, r * 0.42, -0.2, 0, TAU);
      ctx.stroke();
    } else if (body.archetype === 'derelict') {
      ctx.strokeStyle = 'rgba(214, 228, 244, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.7, y - r * 0.2);
      ctx.lineTo(x - r * 0.2, y - r * 0.55);
      ctx.lineTo(x + r * 0.35, y - r * 0.15);
      ctx.lineTo(x + r * 0.1, y + r * 0.45);
      ctx.stroke();
    } else if (body.archetype === 'anomaly') {
      ctx.strokeStyle = 'rgba(239, 210, 255, 0.6)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(x, y, r + 4 + Math.sin(time * 0.004 + body.angle) * 2, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (body.archetype === 'beacon') {
      ctx.strokeStyle = 'rgba(255, 245, 200, 0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - r - 6, y);
      ctx.lineTo(x + r + 6, y);
      ctx.moveTo(x, y - r - 6);
      ctx.lineTo(x, y + r + 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBodyCard(ctx, state, world, width, height) {
    const system = world.systems[state.current];
    const body = system?.bodies?.[state.selectedBody];
    if (!body) return;
    const scanning = Boolean(
      state.scan &&
      state.scan.systemIndex === state.current &&
      state.scan.bodyIndex === state.selectedBody,
    );
    const scanned = Boolean(body.scanned);
    const yields = surveyYield(body);
    const w = Math.min(210, Math.max(150, width - 20));
    const h = 62;
    const x = 10;
    const y = height - h - 10;

    ctx.save();
    roundRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = 'rgba(5, 12, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = scanning ? 'rgba(255, 196, 107, 0.42)' : 'rgba(127, 200, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `650 9px ${FONT_STACK}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(body.designation.toUpperCase(), x + 10, y + 17);

    ctx.font = `600 6.5px ${FONT_STACK}`;
    const kind = scanned ? bodyKind(body).toUpperCase() : 'UNRESOLVED';
    const kindWidth = ctx.measureText(kind).width;
    ctx.fillStyle = scanned ? COLORS.cyan : 'rgba(145, 170, 200, 0.8)';
    ctx.fillText(kind, x + w - 10 - kindWidth, y + 17);

    ctx.font = `600 7px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(134, 154, 180, 0.85)';
    if (scanning) {
      const pct = Math.round(clamp(state.scan.progress ?? 0, 0, 1) * 100);
      ctx.fillStyle = COLORS.amber;
      ctx.fillText(`SURVEY ${pct}%`, x + 10, y + 35);
      const track = w - 20;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(x + 10, y + 44, track, 3);
      ctx.fillStyle = COLORS.amber;
      ctx.fillRect(x + 10, y + 44, track * clamp(state.scan.progress ?? 0, 0, 1), 3);
    } else if (scanned) {
      ctx.fillText(
        `${body.label.toUpperCase()} \u00b7 DATA +${yields.data} \u00b7 ALLOY +${yields.alloy} \u00b7 FUEL +${yields.fuel}`,
        x + 10,
        y + 35,
      );
      ctx.fillStyle = 'rgba(127, 200, 255, 0.5)';
      ctx.fillText('SURVEY RECORD FILED', x + 10, y + 51);
    } else {
      ctx.fillText('SPACE TO SURVEY \u00b7 KIND UNKNOWN', x + 10, y + 35);
      ctx.fillStyle = 'rgba(127, 200, 255, 0.5)';
      ctx.fillText('NO SURVEY RECORD FILED', x + 10, y + 51);
    }
    ctx.restore();
  }

  function drawSystem(state, world, time) {
    const { width, height } = fitCanvas(systemCanvas, sysCtx);
    sysW = width;
    sysH = height;
    sysCtx.clearRect(0, 0, width, height);

    const system = world.systems[state.current];
    const cx = width / 2;
    const cy = height / 2 - 2;

    const halo = sysCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(width, height) * 0.62);
    halo.addColorStop(0, 'rgba(31, 82, 116, 0.3)');
    halo.addColorStop(0.55, 'rgba(16, 42, 70, 0.14)');
    halo.addColorStop(1, 'rgba(4, 8, 16, 0)');
    sysCtx.fillStyle = halo;
    sysCtx.fillRect(0, 0, width, height);

    bodyLayout = bodyLayoutFor(world, state, width, height);
    for (const item of bodyLayout) {
      sysCtx.save();
      sysCtx.strokeStyle = 'rgba(112, 168, 214, 0.16)';
      sysCtx.lineWidth = 0.8;
      sysCtx.setLineDash([2, 4]);
      sysCtx.beginPath();
      sysCtx.ellipse(cx, cy, item.orbit, item.orbit * 0.88, 0, 0, TAU);
      sysCtx.stroke();
      sysCtx.restore();
    }

    sysCtx.save();
    const starGlow = sysCtx.createRadialGradient(cx, cy, 0, cx, cy, 26);
    starGlow.addColorStop(0, 'rgba(255, 225, 160, 0.65)');
    starGlow.addColorStop(0.35, 'rgba(255, 194, 100, 0.25)');
    starGlow.addColorStop(1, 'rgba(255, 180, 80, 0)');
    sysCtx.fillStyle = starGlow;
    sysCtx.beginPath();
    sysCtx.arc(cx, cy, 26, 0, TAU);
    sysCtx.fill();
    sysCtx.fillStyle = system.star.color;
    sysCtx.shadowColor = system.star.glow;
    sysCtx.shadowBlur = 12;
    sysCtx.beginPath();
    sysCtx.arc(cx, cy, 3.6, 0, TAU);
    sysCtx.fill();
    sysCtx.restore();

    for (const item of bodyLayout) {
      drawBody(sysCtx, item, item.index === state.selectedBody, time);
      const selected = item.index === state.selectedBody;
      const scanning = Boolean(
        state.scan &&
        state.scan.systemIndex === state.current &&
        state.scan.bodyIndex === item.index,
      );
      if (scanning) {
        const progress = clamp(state.scan.progress ?? 0, 0, 1);
        sysCtx.save();
        sysCtx.strokeStyle = 'rgba(255, 196, 107, 0.2)';
        sysCtx.lineWidth = 2;
        sysCtx.beginPath();
        sysCtx.arc(item.x, item.y, item.r + 13, 0, TAU);
        sysCtx.stroke();
        sysCtx.strokeStyle = COLORS.amber;
        sysCtx.shadowColor = 'rgba(255, 196, 107, 0.7)';
        sysCtx.shadowBlur = 8;
        sysCtx.beginPath();
        sysCtx.arc(item.x, item.y, item.r + 13, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
        sysCtx.stroke();
        sysCtx.restore();
      }
      if (selected) {
        sysCtx.save();
        sysCtx.translate(item.x, item.y);
        sysCtx.rotate(time * 0.0007);
        sysCtx.strokeStyle = 'rgba(127, 232, 255, 0.85)';
        sysCtx.lineWidth = 1;
        sysCtx.setLineDash([4, 4]);
        sysCtx.beginPath();
        sysCtx.arc(0, 0, item.r + 7, 0, TAU);
        sysCtx.stroke();
        sysCtx.setLineDash([]);
        sysCtx.restore();
      }

      sysCtx.save();
      sysCtx.font = `650 8px ${FONT_STACK}`;
      sysCtx.textAlign = 'center';
      sysCtx.textBaseline = 'middle';
      sysCtx.fillStyle = selected ? COLORS.cyan : 'rgba(145, 170, 200, 0.6)';
      sysCtx.beginPath();
      sysCtx.arc(item.x - item.r - 5, item.y - item.r + 2, 6, 0, TAU);
      sysCtx.fillStyle = selected ? 'rgba(20, 55, 74, 0.95)' : 'rgba(12, 21, 36, 0.9)';
      sysCtx.fill();
      sysCtx.strokeStyle = selected ? 'rgba(127, 232, 255, 0.65)' : 'rgba(120, 146, 178, 0.35)';
      sysCtx.lineWidth = 0.8;
      sysCtx.stroke();
      sysCtx.fillStyle = selected ? COLORS.cyan : 'rgba(165, 187, 214, 0.7)';
      sysCtx.fillText(String(item.index + 1), item.x - item.r - 5, item.y - item.r + 2.5);
      sysCtx.restore();

      if (item.body.scanned) {
        sysCtx.save();
        sysCtx.font = `600 7px ${FONT_STACK}`;
        sysCtx.textAlign = 'center';
        sysCtx.fillStyle = item.body.archetype === 'beacon' ? COLORS.amber : 'rgba(185, 207, 232, 0.75)';
        sysCtx.fillText(item.body.short, item.x, item.y + item.r + 12);
        sysCtx.restore();
      }
    }

    if (!bodyLayout.length) {
      sysCtx.save();
      sysCtx.font = `600 9px ${FONT_STACK}`;
      sysCtx.textAlign = 'center';
      sysCtx.fillStyle = 'rgba(145, 170, 200, 0.55)';
      sysCtx.fillText('NO BODIES DETECTED', cx, cy + 42);
      sysCtx.restore();
    }

    drawBodyCard(sysCtx, state, world, width, height);
  }

  function hitSystem(x, y) {
    let best = -1;
    let bestDistance = 20;
    mapNodes.forEach((pos, i) => {
      const d = Math.hypot(pos.x - x, pos.y - y);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    });
    return best;
  }

  function hitBody(x, y) {
    let best = -1;
    let bestDistance = Infinity;
    for (const item of bodyLayout) {
      const d = Math.hypot(item.x - x, item.y - y);
      if (d <= item.r + 10 && d < bestDistance) {
        bestDistance = d;
        best = item.index;
      }
    }
    return best;
  }

  function getBodyLayout() {
    return bodyLayout;
  }

  function mapSize() {
    return { width: mapW, height: mapH };
  }

  return {
    drawMap(state, world, time) {
      const size = fitCanvas(mapCanvas, mapCtx);
      mapW = size.width;
      mapH = size.height;
      paintMap(state, world, time);
    },
    drawSystem,
    hitSystem,
    hitBody,
    getBodyLayout,
    mapSize,
  };
}

export { roundRect, clamp };
