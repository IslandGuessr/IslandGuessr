(() => {
  'use strict';

  // Web Mercator in kilometres, relative to 73 deg E. Positive y points south.
  const RAD = Math.PI / 180;
  const EARTH_RADIUS_KM = 6371;
  const MAX_ZOOM = 32000;
  const LABEL_FONT = 'bold 12px Nunito, sans-serif';
  const COLORS = {
    ink: '#11354a',
    sun: '#ffce51',
    coral: '#ff9477',
    grid: '#ffffff45',
    equator: '#16698888',
    leader: '#145a716e',
    halo: '#c1f7f4',
    dot: '#0a6560',
    sand: '#fff3bd',
    land: '#0b8865',
    landStroke: '#065456',
    target: '#ffbc30',
    selected: '#ff8662'
  };

  const east = lon => EARTH_RADIUS_KM * (lon - 73) * RAD;
  const south = lat => -EARTH_RADIUS_KM * Math.asinh(Math.tan(lat * RAD));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  const PAN_BOUNDS = {
    minX: east(72.5),
    maxX: east(73.85),
    minY: south(7.2),
    maxY: south(-0.8)
  };

  let geometryCache = null;

  function getGeometry() {
    if (geometryCache) return geometryCache;

    const byId = new Map();
    const byAtoll = new Map();

    for (const island of window.ISLANDS) {
      const rings = window.COASTS[island.id];
      if (!rings) continue;

      const path = new Path2D();
      let l = Infinity;
      let r = -Infinity;
      let t = Infinity;
      let b = -Infinity;

      for (const ring of rings) {
        let lng = 0;
        let lat = 0;
        for (let j = 0; j < ring.length; j += 2) {
          lng += ring[j];
          lat += ring[j + 1];
          const x = east(lng / 1e6);
          const y = south(lat / 1e6);
          if (x < l) l = x;
          if (x > r) r = x;
          if (y < t) t = y;
          if (y > b) b = y;
          if (j) path.lineTo(x, y);
          else path.moveTo(x, y);
        }
        path.closePath();
      }

      const shape = { island, path, l, r, t, b, x: (l + r) / 2, y: (t + b) / 2 };
      byId.set(island.id, shape);

      let group = byAtoll.get(island.atoll);
      if (!group) {
        group = [];
        byAtoll.set(island.atoll, group);
      }
      group.push(shape);
    }

    // Pre-sort once by label priority (capitals first, then largest area)
    // so per-frame label rendering does zero sorting.
    const all = [...byId.values()].sort(
      (a, b) => Number(b.island.capital) - Number(a.island.capital) || b.island.area - a.island.area
    );

    geometryCache = { byId, all, byAtoll };
    return geometryCache;
  }

  window.mountIslandMap = function mountIslandMap(host, { answer, guesses = [], focus, animate = false, region }) {
    if (!host || !window.ISLANDS || !window.COASTS) {
      return { destroy() {} };
    }

    const { byId, all, byAtoll } = getGeometry();
    const target = answer ? byId.get(answer.id) : null;
    const misses = guesses
      .filter(i => i && i.id !== answer?.id)
      .map(i => byId.get(i.id))
      .filter(Boolean);
    const trip = target ? [...misses, target] : [];
    let selected = focus ? byId.get(focus.id) : target;

    host.innerHTML = `<div class="map-tabs">
      ${target ? '<button type="button" data-view="trip">Your guesses</button>' : ''}
      <button type="button" data-view="country">Maldives</button>
      <button type="button" data-view="island">Island</button>
    </div><div class="map-stage">
      <canvas tabindex="0" aria-label="Maldives island map, north up. Arrow keys pan, plus and minus zoom."></canvas>
      <div class="map-zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">-</button></div>
      <span class="map-north">N</span>
    </div><div class="map-info" aria-live="polite"></div>
    <div class="map-stops"></div>`;

    const canvas = host.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return { destroy() { host.replaceChildren(); } };

    const info = host.querySelector('.map-info');
    const stops = host.querySelector('.map-stops');
    const tabs = [...host.querySelectorAll('[data-view]')];

    let w = 0;
    let h = 0;
    let cam = null;
    let view = null;
    let frame = 0;
    let markers = [];
    let visible = [];
    let minZoom = 1;
    let area = [];
    let drag = null;

    const toScreenX = x => w / 2 + (x - cam.x) * cam.z;
    const toScreenY = y => h / 2 + (y - cam.y) * cam.z;
    const title = s => s.island.name || 'Name unlisted';

    function fit(items, minimum) {
      if (!items.length) return { x: 0, y: 0, z: 1 };
      let l = Infinity;
      let r = -Infinity;
      let t = Infinity;
      let b = -Infinity;
      for (const s of items) {
        if (s.l < l) l = s.l;
        if (s.r > r) r = s.r;
        if (s.t < t) t = s.t;
        if (s.b > b) b = s.b;
      }
      const availW = Math.max(40, w - 110);
      const availH = Math.max(40, h - 112);
      return {
        x: (l + r) / 2,
        y: (t + b) / 2,
        z: Math.min(MAX_ZOOM, availW / Math.max(minimum, r - l), availH / Math.max(minimum, b - t))
      };
    }

    function updateUi() {
      for (const tab of tabs) {
        tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
        tab.disabled = tab.dataset.view === 'island' && !selected;
      }

      if (view === 'region' && area.length) {
        info.textContent = `${region(area[0].island)} · ${area.length} ${area.length === 1 ? 'island' : 'islands'}`;
      } else if (selected) {
        info.textContent = `${title(selected)} · ${region(selected.island)}`;
      } else {
        info.textContent = 'Choose an island to zoom in';
      }

      for (const btn of stops.children) {
        btn.setAttribute('aria-pressed', String(btn.dataset.id === selected?.island.id));
      }
    }

    function go(mode, motion = true) {
      cancelAnimationFrame(frame);
      view = mode;
      const end =
        mode === 'island' && selected ? fit([selected], 0.04)
          : mode === 'country' ? fit(all, 0)
            : mode === 'region' && area.length ? fit(area, 2)
              : fit(trip, 12);

      updateUi();

      if (!cam || !motion || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        cam = end;
        draw();
        return;
      }

      const start = cam;
      const startTime = performance.now();

      function step(now) {
        const p = clamp((now - startTime) / 850, 0, 1);
        const eased = p * p * (3 - 2 * p);
        // Interpolate screen offsets so the original island stays in view.
        const z = start.z * Math.pow(end.z / start.z, eased);
        cam = {
          z,
          x: start.x + ((end.x - start.x) * eased * end.z) / z,
          y: start.y + ((end.y - start.y) * eased * end.z) / z
        };
        draw();
        if (p < 1) frame = requestAnimationFrame(step);
      }

      frame = requestAnimationFrame(step);
    }

    function choose(shape) {
      selected = shape;
      go('island', false);
    }

    function showRegion(shape) {
      area = byAtoll.get(shape.island.atoll) || [];
      if (area.length) go('region', false);
    }

    tabs.forEach(btn => {
      btn.addEventListener('click', () => go(btn.dataset.view, false));
    });

    trip.forEach((shape, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.id = shape.island.id;
      const badge = document.createElement('b');
      badge.textContent = shape === target ? '★' : String(i + 1);
      btn.append(badge, document.createTextNode(title(shape)));
      btn.setAttribute(
        'aria-label',
        `${shape === target ? 'Answer' : `Guess ${i + 1}`} · ${title(shape)} · ${region(shape.island)}`
      );
      btn.addEventListener('click', () => choose(shape));
      stops.append(btn);
    });

    function drawLine(x1, y1, x2, y2, color = COLORS.ink, width = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    function drawDot(x, y, radius, color) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }

    function drawLabel(text, x, y, align = 'left') {
      ctx.textAlign = align;
      ctx.font = LABEL_FONT;
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = COLORS.halo;
      ctx.lineWidth = 3;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(text, x, y);
    }

    // Place regional labels in two columns with leaders to registry capitals.
    function drawRegions() {
      const capitals = visible
        .filter(s => s.island.capital && toScreenY(s.y) > 0 && toScreenY(s.y) < h && toScreenX(s.x) > 0 && toScreenX(s.x) < w)
        .sort((a, b) => a.y - b.y);

      const lanes = [[], []];
      for (const s of capitals) {
        const sy = toScreenY(s.y);
        const side = sy > h - 40 ? 1 : toScreenX(s.x) < w / 2 ? 0 : 1;
        const last = lanes[side].at(-1);
        const other = lanes[1 - side].at(-1);
        const crowded = last && sy - toScreenY(last.y) < 19 && (!other || sy - toScreenY(other.y) > 20);
        lanes[crowded ? 1 - side : side].push(s);
      }

      ctx.font = LABEL_FONT;
      lanes.forEach((list, side) => {
        const gap = Math.min(22, (h - 75) / Math.max(1, list.length - 1));
        let last = 22 - gap;
        const positions = list.map(s => {
          last = Math.max(last + gap, toScreenY(s.y));
          return last;
        });

        let ceiling = h - 17;
        for (let i = list.length - 1; i >= 0; i--) {
          positions[i] = Math.min(positions[i], ceiling);
          ceiling = positions[i] - gap;
        }

        list.forEach((s, i) => {
          const y = positions[i];
          const text = region(s.island);
          const width = ctx.measureText(text).width;
          const edge = side && y < 102 ? 55 : 8;
          const offset = Math.min(w / 2 + Math.max(46, w * 0.13), w - edge - width);
          const left = side ? offset : w - offset - width;
          const right = left + width;

          if (!side && left < 34 && y < 56) return;
          if (!side && left < 100 && y > h - 40) return;
          if (markers.some(m => Math.abs(m.v - y) < 21 && m.u > left - 16 && m.u < right + 16)) return;

          drawLine(toScreenX(s.x), toScreenY(s.y), side ? left - 3 : right + 3, y, COLORS.leader);
          drawLabel(text, left, y);
          markers.push({ s, left, right, y, regional: true });
        });
      });
    }

    function draw() {
      const z = cam.z;
      const ratio = canvas.width / w;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineJoin = 'round';

      // Batched background grid
      const kmPerPixel = 1 / (z * Math.cosh(cam.y / EARTH_RADIUS_KM));
      const base = 10 ** Math.floor(Math.log10(85 * kmPerPixel));
      const unit = ([5, 2, 1].find(n => n * base <= 85 * kmPerPixel) || 1) * base;
      const step = unit / kmPerPixel;

      if (step > 4) {
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = ((toScreenX(0) % step) + step) % step; x < w; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        for (let y = ((toScreenY(0) % step) + step) % step; y < h; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
        ctx.stroke();
      }

      // Equator line
      const eqY = toScreenY(0);
      if (eqY > 12 && eqY < h - 15) {
        ctx.setLineDash([5, 5]);
        drawLine(0, eqY, w, eqY, COLORS.equator);
        ctx.setLineDash([]);
        drawLabel('Equator', 12, eqY - 10);
      }

      // Visible islands (preserves pre-sorted priority order)
      visible = [];
      for (const s of all) {
        if (toScreenX(s.r) >= -3 && toScreenX(s.l) <= w + 3 && toScreenY(s.b) >= -3 && toScreenY(s.t) <= h + 3) {
          visible.push(s);
        }
      }

      ctx.save();
      ctx.translate(toScreenX(0), toScreenY(0));
      ctx.scale(z, z);
      for (const s of visible) {
        const size = Math.max(s.r - s.l, s.b - s.t) * z;
        // At national scale small islands need a locator dot to be visible.
        if (size < 2) {
          drawDot(s.x, s.y, 1.15 / z, COLORS.dot);
          continue;
        }
        if (size > 9) {
          ctx.lineWidth = 3 / z;
          ctx.strokeStyle = COLORS.sand;
          ctx.stroke(s.path);
        }
        ctx.fillStyle = s === target ? COLORS.target : s === selected ? COLORS.selected : COLORS.land;
        ctx.fill(s.path, 'evenodd');
        ctx.lineWidth = 0.85 / z;
        ctx.strokeStyle = COLORS.landStroke;
        ctx.stroke(s.path);
      }
      ctx.restore();

      // Guess trail and pins
      markers = [];
      if (view !== 'island') {
        if (trip.length > 1) {
          ctx.setLineDash([4, 5]);
          for (let i = 1; i < trip.length; i++) {
            drawLine(toScreenX(trip[i - 1].x), toScreenY(trip[i - 1].y), toScreenX(trip[i].x), toScreenY(trip[i].y), COLORS.ink, 1.6);
          }
          ctx.setLineDash([]);
        }

        // Preserve true point positions with leader lines for overlapping pins.
        const pins = trip.length ? [...trip].reverse() : selected ? [selected] : [];
        for (const s of pins) {
          const x = toScreenX(s.x);
          const y = toScreenY(s.y);
          if (x < 0 || y < 0 || x > w || y > h) continue;

          let u = x;
          let v = y;
          for (let k = 0; k < 200; k++) {
            const angle = k * 2.4;
            const radius = 8 * Math.sqrt(k);
            u = clamp(x + radius * Math.cos(angle), 16, w - 16);
            v = clamp(y + radius * Math.sin(angle), 16, h - 16);
            if (u > w - 55 && v < 110) continue;
            if (markers.every(m => Math.hypot(m.u - u, m.v - v) > 30)) break;
          }

          markers.push({ s, u, v });
          drawLine(x, y, u, v);
          drawDot(x, y, 2, COLORS.ink);
        }

        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const { s, u, v } of markers) {
          drawDot(u, v, 14, COLORS.ink);
          drawDot(u, v, 12, s === target ? COLORS.sun : COLORS.coral);
          ctx.fillStyle = COLORS.ink;
          ctx.fillText(s === target ? '★' : trip.length ? String(trip.indexOf(s) + 1) : '•', u, v + 1);
        }
      }

      // Labels
      if (z < 3 && view !== 'region') {
        drawRegions();
      } else {
        const labels = [];
        ctx.font = LABEL_FONT;

        // Place selected island first if visible, then iterate pre-sorted visible list.
        const candidates = selected && visible.includes(selected) ? [selected, ...visible] : visible;
        for (const s of candidates) {
          if (labels.length >= 18) break;
          if (!s.island.name) continue;
          if (s === selected && labels.some(l => l.s === s)) continue;
          if (z < 6 && view !== 'region' && !s.island.capital && s !== selected) continue;

          const x = toScreenX(s.x);
          const y = toScreenY(s.y);
          if (y < 20 || y > h - 38 || x < 0 || x > w) continue;

          const text = title(s);
          const width = ctx.measureText(text).width;

          if (view === 'island' && s === selected) {
            drawLabel(text, w / 2, h / 2, 'center');
            labels.push({ s, left: (w - width) / 2, right: (w + width) / 2, y: h / 2 });
            continue;
          }

          const preferred = x < w / 2 ? -1 : 1;
          for (const dir of [preferred, -preferred]) {
            const dx = dir * 12;
            const left = x + dx - (dir < 0 ? width : 0);
            const right = left + width;
            if (left < 6 || right > w - 6 || (right > w - 53 && y < 110)) continue;
            if (markers.some(m => Math.abs(m.v - y) < 23 && m.u > left - 20 && m.u < right + 20)) continue;
            if (labels.some(l => Math.abs(l.y - y) < 20 && l.left < right + 8 && l.right > left - 8)) continue;

            drawLabel(text, x + dx, y, dir < 0 ? 'right' : 'left');
            labels.push({ left, right, y, s });
            break;
          }
        }

        for (const l of labels) {
          markers.push({ ...l, u: (l.left + l.right) / 2, v: l.y });
        }
      }

      // Scale bar
      drawLine(14, h - 14, 14 + step, h - 14, COLORS.ink, 2);
      drawLine(14, h - 19, 14, h - 13, COLORS.ink, 2);
      drawLine(14 + step, h - 19, 14 + step, h - 13, COLORS.ink, 2);
      drawLabel(unit < 1 ? `${Math.round(unit * 1000)} m` : `${unit} km`, 14, h - 29);
    }

    function manual() {
      cancelAnimationFrame(frame);
      view = 'free';
      cam.z = clamp(cam.z, minZoom, MAX_ZOOM);
      cam.x = clamp(cam.x, PAN_BOUNDS.minX, PAN_BOUNDS.maxX);
      cam.y = clamp(cam.y, PAN_BOUNDS.minY, PAN_BOUNDS.maxY);
      updateUi();
      draw();
    }

    function zoom(factor, anchorX = w / 2, anchorY = h / 2) {
      const nextZ = clamp(cam.z * factor, minZoom, MAX_ZOOM);
      cam.x += (anchorX - w / 2) * (1 / cam.z - 1 / nextZ);
      cam.y += (anchorY - h / 2) * (1 / cam.z - 1 / nextZ);
      cam.z = nextZ;
      manual();
    }

    host.querySelectorAll('.map-zoom button').forEach((btn, i) => {
      btn.addEventListener('click', () => zoom(i ? 0.5 : 2));
    });

    canvas.addEventListener('wheel', event => {
      if (!event.ctrlKey && document.activeElement !== canvas) return;
      event.preventDefault();
      zoom(Math.exp(-event.deltaY * 0.002), event.offsetX, event.offsetY);
    }, { passive: false });

    canvas.addEventListener('keydown', event => {
      const shifts = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (['+', '=', '-'].includes(event.key)) {
        zoom(event.key === '-' ? 0.5 : 2);
      } else if (shifts[event.key]) {
        const [dx, dy] = shifts[event.key];
        cam.x += (dx * 60) / cam.z;
        cam.y += (dy * 60) / cam.z;
        manual();
      } else {
        return;
      }
      event.preventDefault();
    });

    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return;
      cancelAnimationFrame(frame);
      canvas.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, y: event.clientY, cam: { ...cam }, moved: false };
    });

    canvas.addEventListener('pointermove', event => {
      if (!drag || !event.isPrimary) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) < 5 && !drag.moved) return;
      drag.moved = true;
      cam = { x: drag.cam.x - dx / cam.z, y: drag.cam.y - dy / cam.z, z: cam.z };
      manual();
    });

    canvas.addEventListener('pointercancel', () => { drag = null; });

    canvas.addEventListener('pointerup', event => {
      if (!drag || !event.isPrimary) return;
      const isClick = !drag.moved;
      drag = null;
      if (!isClick) return;

      const x = event.offsetX;
      const y = event.offsetY;
      const mark = markers.find(m =>
        m.left !== undefined
          ? x >= m.left && x <= m.right && Math.abs(y - m.y) < 10
          : Math.hypot(m.u - x, m.v - y) < 16
      );
      if (mark) {
        if (mark.regional) showRegion(mark.s);
        else choose(mark.s);
        return;
      }

      const mapX = cam.x + (x - w / 2) / cam.z;
      const mapY = cam.y + (y - h / 2) / cam.z;
      ctx.save();
      ctx.resetTransform();
      const hit = visible.find(s =>
        mapX >= s.l && mapX <= s.r && mapY >= s.t && mapY <= s.b && ctx.isPointInPath(s.path, mapX, mapY, 'evenodd')
      );
      ctx.restore();
      if (hit) {
        choose(hit);
        return;
      }

      let bestDist = 14;
      let nearest = null;
      for (const s of visible) {
        const dist = Math.hypot(toScreenX(s.x) - x, toScreenY(s.y) - y);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = s;
        }
      }
      if (nearest) choose(nearest);
      else zoom(2, x, y);
    });

    function resize() {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      if (w === canvas.clientWidth && h === canvas.clientHeight) return;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      const ratio = Math.min(3, devicePixelRatio || 1);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      minZoom = fit(all, 0).z;

      if (!cam && target && animate) cam = fit([target], 0.04);
      if (view === 'free') manual();
      else go(view || (target ? 'trip' : focus ? 'island' : 'country'), !view && animate);
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    return {
      destroy() {
        observer.disconnect();
        cancelAnimationFrame(frame);
        host.replaceChildren();
      }
    };
  };
})();
