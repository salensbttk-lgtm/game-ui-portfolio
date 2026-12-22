// Animated mounts are children of the saved placement pivots. Their rest boxes
// stay in pivot coordinates for ground references and hover retention.
import * as T from 'three';

const floatPlaybackRate = .5;
const period = 16;
const hoverFrequency = 2.0;
const hoverHeight = 2.75;
const devices = ['tower', 'desktop', 'console'];
const smooth = T.MathUtils.smoothstep;

function svgElement(tag, attributes, parent) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  parent.appendChild(element);
  return element;
}

function mount(part, name, children, peak, angles, delay, driftPeriod, anchorFraction) {
  const node = new T.Group();
  node.name = name;
  const parent = children[0].parent;
  const inverse = parent.matrixWorld.clone().invert();
  const relative = new T.Matrix4(), box = new T.Box3(), restBox = new T.Box3();
  for (const child of children) child.traverse(object => {
    if (!object.isMesh) return;
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    relative.multiplyMatrices(inverse, object.matrixWorld);
    restBox.union(box.copy(geometry.boundingBox).applyMatrix4(relative));
  });
  const origin = restBox.getCenter(new T.Vector3());
  node.position.copy(origin);
  parent.add(node);
  for (const child of children) {
    child.position.sub(origin);
    node.add(child);
  }
  node.updateWorldMatrix(false, true);
  const localBox = restBox.clone().translate(origin.clone().negate());
  const anchor = localBox.getSize(new T.Vector3()).multiply(new T.Vector3(...anchorFraction)).add(localBox.min);
  node.rotation.order = 'YXZ'; // Yaw about the upright axis after banking and pitching.
  const tilt = new T.Vector3(...angles).multiplyScalar(Math.PI / 180);
  return { part, node, localBox, restBox, origin, anchor, peak, tilt, delay, driftRate: 2 * Math.PI / driftPeriod, lift: 0, pairs: [] };
}

// Subpixel positions are stable under tiny idle-camera changes. Only changed
// SVG attributes need to invalidate the overlay in the browser.
const subpixel = value => Math.round(value * 8) / 8;

function makeNetwork(svg, modules) {
  const edges = [[0,1],[1,2],[2,0],[1,3],[2,3],[2,4],[3,4]].map(([a,b]) =>
    ({ a, b, endX: NaN, endY: NaN, opacity: -1, line: svgElement('line', {'stroke-width': 1.08}, svg) }));
  const nodes = modules.map(() => {
    const group = svgElement('g', {}, svg);
    const cross = svgElement('path', {d: 'M-6.75 0h13.5 M0 -6.75v13.5', 'stroke-width': 1.8}, group);
    const label = svgElement('text', {x: 9, y: -9, fill: 'white'}, group);
    return {group, cross, label, x: NaN, y: NaN, moved: false, alpha: -1, progress: 0, angle: -90, number: -1};
  });
  const point = new T.Vector3(), axis = new T.Vector3();
  return function project(camera, visibility) {
    const active = visibility > .001 && modules.some(m => m.lift > .0001);
    if (!active && svg.style.visibility === 'hidden') return;
    const display = active ? 'visible' : 'hidden';
    if (svg.style.visibility !== display) svg.style.visibility = display;
    for (const [i, m] of modules.entries()) {
      const n = nodes[i];
      point.copy(m.anchor).applyMatrix4(m.node.matrixWorld).project(camera);
      const x = subpixel((1 + point.x) * innerWidth / 2);
      const y = subpixel((1 - point.y) * innerHeight / 2);
      n.moved = x !== n.x || y !== n.y;
      if (n.moved) {
        n.x = x; n.y = y;
        n.group.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
      }
      const amount = m.lift / m.peak;
      const opacity = Math.abs(point.z) <= 1
        ? (.76 * smooth(amount, 0, .9) + .24 * smooth(amount, 1, hoverHeight)) * visibility : 0;
      const progress = smooth(amount, .01, .90);
      // Continue from the displayed angle when hover reverses a partial reveal.
      if (n.progress === 0) n.angle = -90;
      if (progress > n.progress) {
        n.angle *= (1 - progress) / (1 - n.progress);
      } else if (progress < n.progress) {
        n.angle = 110 + (n.angle - 110) * progress / n.progress;
      }
      if (n.progress !== progress || n.number < 0) {
        n.cross.setAttribute('transform', 'rotate(' + n.angle.toFixed(2) + ') scale(' + (.3 + .7 * progress).toFixed(4) + ')');
      }
      n.progress = progress;
      const alpha = Math.round(opacity * 255) / 255;
      if (alpha !== n.alpha) {
        n.alpha = alpha;
        n.group.setAttribute('opacity', alpha);
      }
      const height = Math.round(80 * m.lift * axis.setFromMatrixColumn(m.node.parent.matrixWorld, 1).length());
      if (height !== n.number) {
        n.label.textContent = String(height).padStart(2, '0');
        n.number = height;
      }
    }
    for (const edge of edges) {
      const start = nodes[edge.a], end = nodes[edge.b], line = edge.line;
      const length = Math.min(start.progress, end.progress);
      if (start.moved) {
        line.setAttribute('x1', start.x); line.setAttribute('y1', start.y);
      }
      const x = subpixel(T.MathUtils.lerp(start.x, end.x, length));
      const y = subpixel(T.MathUtils.lerp(start.y, end.y, length));
      if (x !== edge.endX || y !== edge.endY) {
        edge.endX = x; edge.endY = y;
        line.setAttribute('x2', x); line.setAttribute('y2', y);
      }
      const opacity = .26 * Math.min(start.alpha, end.alpha);
      if (opacity !== edge.opacity) {
        edge.opacity = opacity;
        line.setAttribute('opacity', opacity);
      }
    }
  };
}

export function createFloatRig(parts, organizer, svg) {
  const desktop = parts.desktop.node, consoleNode = parts.console.node;
  // The three round controls sit just below the CRT glass. The red drive
  // button belongs to the horizontal computer.
  const upper = desktop.children.filter(o => o.name === 'pc_monitor' || o.name === 'screen' || o.name.startsWith('Cylinder'));
  const lower = desktop.children.filter(o => !upper.includes(o));
  const modules = [
    mount('tower', 'Disc tray float', [organizer.body], .23, [3.3,-3.8,-3.6], .20, 4.1, [.450,.339,1.0]),
    mount('desktop', 'CRT float', upper, .30, [-3.1,4.0,3.2], 0, 4.3, [.430,.597,.887]),
    mount('desktop', 'Desktop float', lower, .145, [-2.7,-3.4,2.8], .15, 4.6, [.462,.511,.997]),
    mount('console', 'Controller float', [consoleNode.getObjectByName('ps3-gamepad-group')], .25, [3.6,-4.5,-3.5], .09, 3.6, [.431,.506,.541]),
    mount('console', 'Console float', [consoleNode.getObjectByName('ps3-body-flip-pivot')], .095, [2.7,3.3,-2.8], .24, 3.9, [.269,.570,.813])
  ];
  const byPart = devices.map(part => ({
    part, modules: modules.filter(m => m.part === part), hover: 0, hoverVelocity: 0,
    restBox: new T.Box3(), worldRest: new T.Box3()
  }));
  const project = makeNetwork(svg, modules);
  const box = new T.Box3();
  let time = 0, speed = 1;

  function placementChanged() {
    for (const device of byPart) {
      device.restBox.makeEmpty();
      for (const m of device.modules) device.restBox.union(m.restBox);
      device.worldRest.copy(device.restBox).applyMatrix4(parts[device.part].node.matrixWorld);
    }
  }
  placementChanged();

  function bounds(part, result) {
    if (part === 'tower') organizer.refreshBounds(result);
    else {
      result.makeEmpty();
      for (const m of modules) if (m.part === part)
        result.union(box.copy(m.localBox).applyMatrix4(m.node.matrixWorld));
    }
    return result;
  }
  // A world AABB of the rotated CRT can cover the console on screen. Use the
  // individual oriented boxes for the final comparison, including raised cases.
  const rayLocal = new T.Ray(), inverse = new T.Matrix4(), point = new T.Vector3();
  function hitDistance(part, ray) {
    let distance = Infinity;
    function intersect(box, matrix) {
      if (rayLocal.intersectBox(box, point)) {
        distance = Math.min(distance, point.applyMatrix4(matrix).distanceToSquared(ray.origin));
      }
    }
    for (const m of modules) if (m.part === part) {
      rayLocal.copy(ray).applyMatrix4(inverse.copy(m.node.matrixWorld).invert());
      intersect(m.localBox, m.node.matrixWorld);
    }
    if (part === 'tower') {
      rayLocal.copy(ray).applyMatrix4(inverse.copy(organizer.body.matrixWorld).invert());
      for (const slot of organizer.slots) if (slot.offset) intersect(slot.box, organizer.body.matrixWorld);
    }
    return distance;
  }
  function bindProxies(pairs) {
    for (const m of modules) m.pairs.length = 0;
    for (const pair of pairs) {
      for (let src = pair.src; src; src = src.parent) {
        const module = modules.find(m => m.node === src);
        if (module) { module.pairs.push(pair); break; }
      }
    }
  }
  function advance(dt, hovered, reading, worldBoxes) {
    const targetSpeed = reading ? 0 : 1;
    speed = T.MathUtils.damp(speed, targetSpeed, 28, dt);
    if (Math.abs(speed - targetSpeed) < .001) speed = targetSpeed;
    const step = speed * dt * floatPlaybackRate;
    if (!step) return;
    time += step;
    const cycle = time % period;
    const decay = Math.exp(-hoverFrequency * step);
    for (const device of byPart) {
      if (!reading) {
        const target = hovered === device.part ? 1 : 0;
        // Exact critically damped response. Reversing the target preserves velocity.
        const offset = device.hover - target;
        const impulse = (device.hoverVelocity + hoverFrequency * offset) * step;
        device.hover = target + (offset + impulse) * decay;
        device.hoverVelocity = (device.hoverVelocity - hoverFrequency * impulse) * decay;
        if (Math.abs(target - device.hover) < .0002 && Math.abs(device.hoverVelocity) < .0004) {
          device.hover = target;
          device.hoverVelocity = 0;
        }
      }
      let changed = false;
      for (const m of device.modules) {
        const idle = T.MathUtils.smootherstep(cycle, 1.8 + m.delay, 5.6 + m.delay) *
          (1 - T.MathUtils.smootherstep(cycle, 12 + m.delay, period));
        const amount = T.MathUtils.lerp(idle, hoverHeight, device.hover);
        if (amount === 0 && m.lift === 0) continue;
        // Drift has its own continuous clock, even across cycles during a long hover.
        const phase = time * m.driftRate + 5 * m.delay;
        const wave = Math.sin(phase);
        // A small second harmonic softens the crest while keeping both extrema at ±1.
        const breath = wave + .12 * (1 - wave * wave);
        m.lift = m.peak * amount * (1 + .20 * breath);
        m.node.position.y = m.origin.y + m.lift;
        const attitude = T.MathUtils.smootherstep(amount, 0, 1) +
          .18 * T.MathUtils.smootherstep(amount, 1, hoverHeight);
        const pitch = m.tilt.x * attitude * (.55 + .45 * breath);
        const yaw = m.tilt.y * attitude * (.55 + .45 * Math.sin(phase - .38));
        const roll = m.tilt.z * attitude * (.55 + .45 * Math.sin(phase + .25));
        // Limit corner drop on wide, low chassis. Yaw is independent of clearance.
        const drop = Math.abs(pitch) * m.localBox.max.z + Math.abs(roll) * m.localBox.max.x;
        const bank = drop > 0 ? Math.min(1, .65 * m.lift / drop) : 1;
        m.node.rotation.set(pitch * bank, yaw, roll * bank);
        m.node.updateWorldMatrix(false, true);
        for (const pair of m.pairs) for (const proxy of pair.proxies) {
          proxy.matrix.copy(pair.src.matrixWorld);
          proxy.matrixWorld.copy(proxy.matrix);
        }
        changed = true;
      }
      if (changed) bounds(device.part, worldBoxes[device.part]);
    }
  }
  return { monitor: modules[1].node, advance, project, bounds, hitDistance, bindProxies, placementChanged,
    restBounds(result) {
      result.makeEmpty();
      for (const device of byPart) result.union(device.worldRest);
      return result;
    },
    retainsHover(part, ray) {
      return byPart.some(d => d.part === part && ray.intersectsBox(d.worldRest));
    }
  };
}
