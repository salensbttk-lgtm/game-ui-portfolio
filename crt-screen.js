const WIDTH = 1024;
const HEIGHT = 818;
const SCALE = 1.5;
const SCREEN_BASE = '#1F1F1F';
// #C0FF04 hue and saturation shared with the interface CSS.
const greenTone = (lightness, alpha = 1) => `hsl(75.05976 100% ${lightness}% / ${alpha})`;
const YEAR_INK = greenTone(31.5);
const TITLE_INK = '#DEFF7B';
const MENU_INK = greenTone(49.717);
const MONITOR_TITLE_INK = '#93CC22';
const MARKER_WIDTH = 22;
const MARKER_HEIGHT = 23;
const MARKER_PADDING = 9;
const DEFAULT_LAYOUT = { rowHeight: 51, headingScale: 1, pixelSize: 36, monitorPixelSize: 26 };
const COMPACT_LAYOUT = { rowHeight: 80, headingScale: .67, pixelSize: 40, monitorPixelSize: 30 };
const PIXEL_FAMILY = 'CRT Ark Pixel';
const HEAVY_FAMILY = 'CRT Source Han Heavy';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const clamp = (value,min,max) => Math.min(max,Math.max(min,value));

function makeCanvas(width = WIDTH * SCALE, height = HEIGHT * SCALE) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function getArtworkContext(canvas) {
  const context = canvas.getContext('2d');
  context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  return context;
}

function fitHeadline(context, text, font, left, top, width, height) {
  context.save();
  context.font = font;
  const { actualBoundingBoxLeft: inset, actualBoundingBoxRight: right,
    actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(text);
  context.translate(left, top);
  context.scale(width / (inset + right), height / (ascent + descent));
  context.fillText(text, inset, ascent);
  context.restore();
}

function createCrtSmokeBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.className = 'crt-smoke-dither';
  canvas.setAttribute('aria-hidden', 'true');

  const vsSrc = `attribute vec2 aPosition; void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`;
  const fsSrc = `
precision highp float;
uniform vec2 uRes, uMouse;
uniform vec3 uColor, uDot;
uniform float uPixel, uTime, uLo, uHi, uScale, uSpeed, uHalo;
float hash(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y
  );
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){
    v += a * vnoise(p); p = p * 2.0 + 11.3; a *= 0.5;
  }
  return v;
}
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer8(vec2 p){
  float b4 = bayer2(0.25 * p) * 0.25 + bayer2(p);
  float b8 = bayer2(0.125 * p) * 0.0625 + b4;
  return (b8 * 63.0 + 0.5) / 64.0;
}
void main(){
  vec2 px = floor(gl_FragCoord.xy / uPixel) * uPixel;
  vec2 uv = px / uRes.y;
  vec2 nuv = uv * uScale;
  float t = uTime * uSpeed;
  vec2 q = vec2(fbm(nuv * 1.6 + vec2(0.0, t)), fbm(nuv * 1.6 + vec2(5.2, 1.3) - t * 0.8));
  float n = fbm(nuv * 1.8 + q * 1.7 + vec2(t * 0.6, -t * 0.4));
  vec2 m = uMouse * (uRes / uRes.y);
  float halo = (1.0 - smoothstep(0.0, 0.34, distance(uv, m))) * uHalo;
  n = smoothstep(uLo, uHi, n + halo);
  float lit = step(bayer8(px / uPixel), n);
  gl_FragColor = vec4(mix(uColor, uDot, lit), 1.0);
}`;

  const reduced = matchMedia(REDUCED_MOTION);
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const touch = matchMedia('(pointer: coarse)');
  let gl = null, prog = null, locs = null, initialized = false, failed = false;
  let running = false, lost = false, frame = 0, lastDraw = 0, forceDraw = true;
  let lastW = 0, lastH = 0;
  let x = 0.5, y = 0.5, tx = 0.5, ty = 0.5;
  const start = performance.now();

  const u = (name) => {
    if (!locs.has(name)) locs.set(name, gl.getUniformLocation(prog, name));
    return locs.get(name);
  };

  // Lazy-init WebGL context ONLY when CRT menu is actually opened (saves 1 full WebGL context during startup & home!)
  function ensureGl() {
    if (initialized) return !failed && !lost;
    initialized = true;
    gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    if (!gl) { failed = true; return false; }
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    prog = gl.createProgram();
    if (!vs || !fs || !prog) { failed = true; return false; }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      failed = true;
      return false;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPosition');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    locs = new Map();
    gl.uniform3f(u('uColor'), 0.071, 0.078, 0.071);
    gl.uniform3f(u('uDot'), 0.25, 0.32, 0.06);
    gl.uniform1f(u('uPixel'), 1.0);
    gl.uniform1f(u('uScale'), 0.9);
    gl.uniform1f(u('uSpeed'), 0.065);
    gl.uniform1f(u('uLo'), 0.4);
    gl.uniform1f(u('uHi'), 1.0);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(frame); frame = 0; });
    if (lastW && lastH) applySize(lastW, lastH);
    return true;
  }

  function applySize(w, h) {
    if (!gl || failed || lost || !w || !h) return;
    const budget = touch.matches ? 1366 * 768 * 0.6 : 1366 * 768;
    const scale = Math.min(touch.matches ? 1 : 1.1, Math.sqrt(budget / Math.max(1, w * h)));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    gl.uniform2f(u('uRes'), cw, ch);
  }

  function draw(now) {
    frame = 0;
    if (!running || lost || failed || document.hidden || !gl) return;
    const follow = fine.matches && !reduced.matches;
    const haloActive = follow && (Math.abs(tx - x) + Math.abs(ty - y) > 0.003);
    // 25fps cadence is visually identical for slow smoke while halving GPU load
    if (!forceDraw && !haloActive && now - lastDraw < 40) {
      if (!reduced.matches) frame = requestAnimationFrame(draw);
      return;
    }
    forceDraw = false;
    lastDraw = now;
    x += (tx - x) * (haloActive ? 0.08 : 0.16);
    y += (ty - y) * (haloActive ? 0.08 : 0.16);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u('uMouse'), x, y);
    gl.uniform1f(u('uHalo'), follow ? 0.34 : 0.0);
    gl.uniform1f(u('uTime'), reduced.matches ? 0 : (now - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!reduced.matches) frame = requestAnimationFrame(draw);
  }
  function wake() {
    forceDraw = true;
    if (frame) cancelAnimationFrame(frame);
    frame = running && !lost && !failed && !document.hidden ? requestAnimationFrame(draw) : 0;
  }
  function resize(w, h) {
    lastW = w;
    lastH = h;
    if (initialized && gl && !lost && !failed) {
      applySize(w, h);
      wake();
    }
  }
  function setActive(next) {
    if (running === next) return;
    running = next;
    if (running) {
      if (!ensureGl()) return;
      if (!canvas.width && lastW && lastH) applySize(lastW, lastH);
      else if (!canvas.width) applySize(window.innerWidth, window.innerHeight);
      wake();
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }
  function setOpacity(alpha) {
    canvas.style.opacity = String(clamp(alpha, 0, 1));
  }
  function pointer(clientX, clientY) {
    if (!running || !fine.matches || reduced.matches) return;
    tx = clamp(clientX / Math.max(1, window.innerWidth), 0, 1);
    ty = clamp(1 - clientY / Math.max(1, window.innerHeight), 0, 1);
  }
  document.addEventListener('visibilitychange', wake);
  return { canvas, available: true, resize, setActive, setOpacity, pointer };
}

function paintTraces(context) {
  let seed = 26;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 6800; i++) { sample(); sample(); sample(); sample(); }
  // Faint phosphor traces along the top and bottom of the glass.
  const brightTrace = greenTone(29.902), dimTrace = greenTone(15.064);
  for (let x = 79; x < 957; x += 2.5) {
    const intensity = sample();
    if (intensity < .5) continue;
    const y = 46 + (sample() - .5) * 11;
    context.fillStyle = intensity > .94 ? brightTrace : dimTrace;
    context.fillRect(x, y, intensity * 3, 1.15);
    context.fillRect(x, 754 + (sample() - .5) * 11, intensity * 2, 1.15);
  }
  context.strokeStyle = greenTone(39.014, .38);
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(438, 760);
  context.lineTo(552, 760);
  context.lineTo(565, 755);
  context.lineTo(614, 755);
  context.lineTo(619, 758);
  context.lineTo(788, 758);
  context.lineTo(805, 755);
  context.lineTo(861, 755);
  context.lineTo(879, 758);
  context.lineTo(944, 758);
  context.stroke();
}

function paintUnderlay(context) {
  // Both the 3D texture and the full-screen fallback start on this neutral plate.
  context.fillStyle = SCREEN_BASE;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  let seed = 26;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const dustInk = 'rgba(242,242,242,.05)';
  for (let i = 0; i < 6800; i++) {
    const x = sample() * WIDTH;
    const y = sample() * HEIGHT;
    context.fillStyle = sample() > .5 ? dustInk : 'rgba(0,0,0,.17)';
    context.fillRect(x, y, 1 + sample() * 2, .8);
  }

  context.save();
  context.scale(WIDTH, HEIGHT);
  const reflection = context.createRadialGradient(.29, .08, 0, .29, .08, .58);
  reflection.addColorStop(0, 'rgba(255,255,255,.034)');
  reflection.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = reflection;
  context.fillRect(0, 0, 1, 1);
  context.restore();

  // Faint phosphor traces along the top and bottom of the glass.
  const brightTrace = greenTone(29.902), dimTrace = greenTone(15.064);
  for (let x = 79; x < 957; x += 2.5) {
    const intensity = sample();
    if (intensity < .5) continue;
    const y = 46 + (sample() - .5) * 11;
    context.fillStyle = intensity > .94 ? brightTrace : dimTrace;
    context.fillRect(x, y, intensity * 3, 1.15);
    context.fillRect(x, 754 + (sample() - .5) * 11, intensity * 2, 1.15);
  }
  context.strokeStyle = greenTone(39.014, .38);
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(438, 760);
  context.lineTo(552, 760);
  context.lineTo(565, 755);
  context.lineTo(614, 755);
  context.lineTo(619, 758);
  context.lineTo(788, 758);
  context.lineTo(805, 755);
  context.lineTo(861, 755);
  context.lineTo(879, 758);
  context.lineTo(944, 758);
  context.stroke();
}

// Bake the vignette, skylight and curved scanlines once. The moving
// reflection belongs to the material, so orbiting never repaints this layer.
function paintMonitorGlass(context) {
  context.save();
  context.strokeStyle = 'rgba(0,0,0,.17)';
  context.lineWidth = .8;
  context.beginPath();
  for (let y = 0; y < HEIGHT; y += 4.3) {
    const bend = (y - HEIGHT / 2) * .034;
    context.moveTo(0, y);
    context.quadraticCurveTo(WIDTH / 2, y + bend, WIDTH, y);
  }
  context.stroke();

  // Leave the centre clear, even over the brightest art.
  context.save();
  context.scale(WIDTH, HEIGHT);
  const shade = context.createRadialGradient(.5,.48,.27,.5,.48,.705);
  shade.addColorStop(0,'transparent');
  shade.addColorStop(.45,'rgba(0,2,4,.055)');
  shade.addColorStop(.69,'rgba(0,2,4,.34)');
  shade.addColorStop(1,'rgba(0,1,3,.85)');
  context.fillStyle = shade;
  context.fillRect(0,0,1,1);
  context.restore();

  // A feathered ellipse extends beyond the screen. Only the mesh defines
  // the edge of the glass, even in the upper corners.
  context.translate(270,-96);
  context.rotate(-.115);
  context.scale(1,.39);
  const sky = context.createRadialGradient(0,0,0,0,0,600);
  sky.addColorStop(0,'rgba(204,233,255,.10)');
  sky.addColorStop(.39,'rgba(195,229,251,.136)');
  sky.addColorStop(.67,'rgba(169,215,245,.039)');
  sky.addColorStop(.89,'rgba(155,208,239,.005)');
  sky.addColorStop(1,'rgba(155,208,239,0)');
  context.fillStyle = sky;
  context.fillRect(-600,-600,1200,1200);
  context.restore();
}

// Keep the timing of the detail pages' PixelNavLink and pixel-nav.css.
// A canvas sweep uses the same cubic-bezier(.22,.68,.28,1) as the CSS mask.
const SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/_□';
const GLYPH_SIZE = 36;

function sweep(t, x1=.22, y1=.68, x2=.28, y2=1) {
  if (t <= 0 || t >= 1) return clamp(t,0,1);
  const cubic = (a,b,u) => 3*u*(1-u)*((1-u)*a+u*b)+u*u*u;
  let lo = 0, hi = 1;
  for (let i=0; i<13; i++) {
    const mid = (lo+hi)/2;
    if (cubic(x1,x2,mid) < t) lo = mid;
    else hi = mid;
  }
  return cubic(y1,y2,(lo+hi)/2);
}

function randomCell() {
  const pick = () => SYMBOLS[Math.floor(Math.random()*SYMBOLS.length)];
  const a = pick(), b = pick();
  return a === '□' || b === '□' ? '□' : a+b;
}

// The real labels own both the accessible name and the line boxes. Only
// the absolutely positioned, aria-hidden copies change during decoding.
function createReturnDecoder(button, motion) {
  const halfWidth = SYMBOLS.replace('□', '');
  const interval = 40, scramble = 120, duration = 630;
  const lines = [...button.children].map(line => {
    const letters = [...line.textContent];
    const output = document.createElement('span');
    output.className = 'crt-decode';
    output.setAttribute('aria-hidden', 'true');
    line.append(output);
    return {letters, output};
  });
  let frame = 0;

  function stop() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    button.classList.remove('is-decoding');
    for (const {output} of lines) output.textContent = '';
  }

  function start() {
    if (motion.matches || frame) return;
    const startTime = performance.now();
    let next = 0;
    function tick(now) {
      const elapsed = now - startTime;
      if (elapsed >= duration) return stop();
      if (elapsed >= next) {
        next = (Math.floor(elapsed / interval) + 1) * interval;
        const progress = Math.max(0, (elapsed - scramble) / (duration - scramble));
        for (const {letters, output} of lines) {
          const locked = Math.floor(progress * letters.length);
          output.textContent = letters.map((ch, i) => {
            if (i < locked || ch === ' ') return ch;
            return ch.charCodeAt(0) < 128 ? halfWidth[Math.floor(Math.random() * halfWidth.length)] : randomCell();
          }).join('');
        }
      }
      frame = requestAnimationFrame(tick);
    }
    button.classList.add('is-decoding');
    tick(startTime);
  }
  return {start, stop};
}

function createSelection(labels, motion, redraw) {
  const effects = new Map();
  let index = -1, arrow = 0, from = 0, start = 0, frame = 0;

  function finish() {
    cancelAnimationFrame(frame);
    frame = 0;
    effects.clear();
    arrow = index;
  }

  function clear() {
    finish();
    index = -1;
    arrow = 0;
  }

  function tick(now) {
    frame = 0;
    // Include the previous arrow position and the last frame of each
    // departing row, so fast reversals never leave fragments on the glass.
    let first = Math.min(index, Math.floor(arrow));
    let last = Math.max(index, Math.ceil(arrow));
    const t = clamp((now-start)/175,0,1);
    arrow = from + (index-from)*(1-(1-t)**3);
    let dirty = t < 1;
    for (const [row, fx] of effects) {
      first = Math.min(first,row);
      last = Math.max(last,row);
      const time = Math.max(0,now-fx.start);
      if (time >= (fx.leaving ? 550 : 700)) {
        effects.delete(row);
        dirty = true;
      } else if (fx.leaving) {
        fx.wipe = sweep(time/400);
        fx.trail = time/550;
        dirty = true;
      } else {
        if (fx.cover < 1) {
          fx.cover = sweep(time/300);
          dirty = true;
        }
        if (time >= fx.next) {
          // The four-character case locks at 280, 420, 560, 700 ms.
          fx.next = (Math.floor(time/40)+1)*40;
          fx.text = [...labels[row]].map((letter,i,all) => {
            const lock = 280+420*i/(all.length-1);
            if (time >= lock || letter === '·') return letter;
            fx.next = Math.min(fx.next,lock);
            return randomCell();
          }).join('');
          dirty = true;
        }
      }
    }
    if (motion.matches) { finish(); dirty = true; }
    if (dirty) redraw({first,last});
    if (effects.size) frame = requestAnimationFrame(tick);
  }

  function select(next, animate) {
    cancelAnimationFrame(frame);
    if (!animate || motion.matches) {
      index = next;
      finish();
      redraw({first:0,last:labels.length-1});
      return;
    }
    start = performance.now();
    // On entry there is no prior row, arrow travel or outgoing trail.
    from = index < 0 ? next : arrow;
    if (index >= 0) {
      const cover = effects.get(index)?.cover ?? 1;
      effects.set(index,{start, leaving:true, cover});
    }
    index = next;
    effects.set(index,{start, next:0, cover:0});
    tick(start);
  }
  return {select,clear,effects,get index(){return index;},get arrow(){return arrow;}};
}

// Pack the small alphabet once. Both sides of the wipe sample exactly the
// same glyphs. A pair of half-width symbols occupies one Chinese cell.
function createMenuInk(labels, loaded, wide = false) {
  const letters = [...new Set(labels.join('')+SYMBOLS)];
  const offsets = new Map();
  const unit = GLYPH_SIZE, pad = wide ? 22 : 14, stride = unit+pad*2;
  const ink = makeCanvas(stride*letters.length*SCALE, stride*2*SCALE);
  const c = getArtworkContext(ink);
  c.font = loaded ? unit+'px "'+PIXEL_FAMILY+'"' : '700 30px ui-monospace, monospace';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  for (let i=0; i<letters.length; i++) {
    const char = letters[i], narrow = char.charCodeAt(0)<128;
    const w = narrow ? unit/2 : unit;
    const x = i*stride+pad;
    offsets.set(char,{x,w});
    // Ark Pixel reserves the last pixel column for tracking.
    const cx = x + w/2 + (loaded ? unit/24 : 0);
    const cy = stride/2 - (!narrow && loaded ? unit/24 : 0);
    c.fillStyle = MENU_INK;
    c.fillText(char,cx,cy,w);
    c.fillStyle = '#000';
    c.fillText(char,cx,cy+stride,w);
  }
  const sprites = makeCanvas(ink.width,ink.height);
  const sheet = sprites.getContext('2d');
  const halfH = ink.height / 2;
  // Clip glow strictly to the top (green) row so no bloom bleeds into the black row below.
  sheet.save();
  sheet.beginPath();
  sheet.rect(0, 0, ink.width, halfH);
  sheet.clip();
  if (wide) {
    sheet.globalAlpha = .22;
    sheet.shadowColor = greenTone(49.717, .42);
    sheet.shadowBlur = 28 * SCALE;
    sheet.drawImage(ink, 0, 0, ink.width, halfH, 0, 0, ink.width, halfH);
    sheet.globalAlpha = .34;
    sheet.shadowColor = greenTone(49.717, .60);
    sheet.shadowBlur = 13 * SCALE;
    sheet.drawImage(ink, 0, 0, ink.width, halfH, 0, 0, ink.width, halfH);
  } else {
    sheet.globalAlpha = .30;
    sheet.shadowColor = greenTone(49.717, .55);
    sheet.shadowBlur = 16 * SCALE;
    sheet.drawImage(ink, 0, 0, ink.width, halfH, 0, 0, ink.width, halfH);
    sheet.globalAlpha = .52;
    sheet.shadowColor = greenTone(49.717, .78);
    sheet.shadowBlur = 7 * SCALE;
    sheet.drawImage(ink, 0, 0, ink.width, halfH, 0, 0, ink.width, halfH);
  }
  sheet.restore();
  sheet.drawImage(ink, 0, 0);
  return (ctx,text,x,y,size,black) => {
    const scale = size/unit;
    for (const letter of text) {
      const cell = offsets.get(letter);
      const w = cell.w+pad*2;
      ctx.drawImage(sprites,(cell.x-pad)*SCALE,black ? stride*SCALE : 0,w*SCALE,stride*SCALE,
        x-pad*scale,y-stride*scale/2,w*scale,stride*scale);
      x += cell.w*scale;
    }
  };
}

// The menu spans the name and number only. The triangle hangs outside
// that interval and does not affect its centre, even on a narrow screen.
function compose(width,height,count,headingWidth,headingHeight,pitch,size,span,gap) {
  const bar = Math.min(pitch*.88,size*1.3);
  const visible = headingHeight*322/358;
  // Centre the visible group on its resting composition, from the top of
  // PORTFOLIO to the bottom of the last 11-pixel-tall Ark Pixel label.
  // Keep this origin fixed as the highlight moves.
  const lastInk = size*11/12;
  const top = (height-visible-gap-(count-1)*pitch-(bar+lastInk)/2)/2;
  const padding = Math.min(size*.44,(width-span)*.12);
  const arrowScale = size/GLYPH_SIZE;
  // Keep the free-standing arrow out of the bezel shadow on phones.
  const rim = Math.min(32,width*.06);
  const arrowGap = Math.min(size*.76,(width-span)/2-padding-MARKER_WIDTH*arrowScale-rim);
  return {
    titleX:(width-headingWidth)/2, titleY:top-headingHeight*33/358,
    titleW:headingWidth, titleH:headingHeight,
    center:width/2, first:top+visible+gap+bar/2, pitch,size,span,padding,bar,
    arrowX:(width-span)/2-padding-Math.max(size*.19,arrowGap)-MARKER_WIDTH*arrowScale
  };
}

// Dot positions depend only on the final names and the layout. Keep them
// anchored to the number and reuse these paths during text decoding.
function makeLeaders(labels, layout) {
  const {center,first,pitch,size,span} = layout;
  const right = center+span/2-size;
  const step = size*.38, radius = size*.063;
  return labels.map((name,i) => {
    const edge = center-span/2 + name.length*size;
    const inset = Math.min(size*.86,(right-edge)*.25);
    const path = new Path2D();
    const y = first+i*pitch;
    for (let x=right-inset;x>=edge+inset-.01;x-=step) {
      path.moveTo(x+radius,y);
      path.arc(x,y,radius,0,Math.PI*2);
    }
    return path;
  });
}

function paintMenu(context, painter, layout, selection, leaders=makeLeaders(painter.labels,layout), rows) {
  const {center,first,pitch,size,span,padding,bar,arrowX} = layout;
  const {labels,ink,marker} = painter;
  const left = center-span/2, numberX = left+span-size;
  const x = left-padding, width = span+padding*2;
  const begin = rows?.first ?? 0, end = rows?.last ?? labels.length-1;
  for (let i=begin; i<=end; i++) {
    const y = first+i*pitch, top = y-bar/2;
    const fx = selection?.effects.get(i);
    const cover = fx?.cover ?? (selection?.index === i ? 1 : 0);
    const name = fx?.text ?? labels[i];
    const number = String(i+1).padStart(2,'0');
    function print(black) {
      ink(context,name,left,y,size,black);
      ink(context,number,numberX,y,size,black);
      context.fillStyle = black ? '#000' : greenTone(60,.87);
      if (!black) {
        context.save();
        context.shadowColor = greenTone(55,.38);
        context.shadowBlur = size*.083;
      }
      context.fill(leaders[i]);
      if (!black) context.restore();
    }
    if (fx?.leaving) {
      context.fillStyle = MENU_INK;
      context.globalAlpha = .48;
      context.fillRect(x+width*cover*fx.wipe,top,width*cover*(1-fx.wipe),bar);
      // The one-pixel trail grows left to right, then its tail catches up.
      const t = fx.trail, inTrail = t < .46;
      const u = inTrail ? t/.46 : (t-.46)/.54;
      const ease = sweep(u,0,0,.58,1);
      context.globalAlpha = inTrail ? 1-.05*ease : .95*(1-ease);
      context.fillRect(x+(inTrail ? 0 : width*ease),top+bar+Math.min(size*.12,(pitch-bar)*.33),
        width*(inTrail ? ease : 1-ease),1);
      context.globalAlpha = 1;
      print(false);
    } else {
      if (cover<1) print(false);
      if (cover>0) {
        context.save();
        if (cover<1) {
          context.beginPath();
          context.rect(x,top,width*cover,bar);
          context.clip();
        }
        context.fillStyle = MENU_INK;
        context.fillRect(x,top,width,bar);
        print(true);
        context.restore();
      }
    }
  }
  if (!selection || selection.index < 0) return;
  const scale = size/GLYPH_SIZE;
  context.drawImage(marker.canvas,arrowX-MARKER_PADDING*scale,first+selection.arrow*pitch-marker.height*scale/2,
    marker.width*scale,marker.height*scale);
}

function createMarkerArtwork() {
  const width = MARKER_WIDTH + MARKER_PADDING*2;
  const height = MARKER_HEIGHT + MARKER_PADDING*2;
  const canvas = makeCanvas(width*SCALE,Math.ceil(height*SCALE));
  const ink = getArtworkContext(canvas);
  ink.fillStyle = MENU_INK;
  ink.shadowColor = greenTone(58.147);
  ink.shadowBlur = 7*SCALE;
  ink.beginPath();
  ink.moveTo(MARKER_PADDING,MARKER_PADDING);
  ink.lineTo(MARKER_PADDING+MARKER_WIDTH,height/2);
  ink.lineTo(MARKER_PADDING,MARKER_PADDING+MARKER_HEIGHT);
  ink.closePath();
  ink.fill();
  return {canvas,width,height};
}

const BAYER8 = [
   0,48,12,60, 3,51,15,63, 32,16,44,28,35,19,47,31,
   8,56, 4,52,11,59, 7,55, 40,24,36,20,43,27,39,23,
   2,50,14,62, 1,49,13,61, 34,18,46,30,33,17,45,29,
  10,58, 6,54, 9,57, 5,53, 42,26,38,22,41,25,37,21,
];
const COVER_URLS = [
  './projects/moon-chase/media/hero-art-1600x1000.webp',
  './projects/azure-gift/media/match-piggy/hero.webp',
  './projects/diamond-topup/media/hero-art-1600x1000.webp?v=20261221-covers-v2',
  './projects/events-offers/media/hero-hongyun-wide.webp',
  './projects/daily-topup/media/hero-art-1600x1000.webp'
];
const DOT = 4;
const SNOW_MS = 160;
const FIELD_MS = 40;
const DISSOLVE_MS = 290;
const DISSOLVE_STEPS = 16;

// Downsample the centre crop before quantizing. One readback per cover,
// at 256 × 205 cells, never from the live monitor or the full-size image.
async function previewCells(src){
  const image=new Image();
  image.decoding='async';image.fetchPriority='low';image.src=src;
  await image.decode();
  // Scale the decoded HTML image exactly as the original monitor did. Some
  // WebKit builds yield a transparent frame for a bitmap made from a WebP.
  const w=Math.ceil(WIDTH/DOT), h=Math.ceil(HEIGHT/DOT);
  const cells=makeCanvas(w,h);
  const sample=cells.getContext('2d',{willReadFrequently:true});
  const scale=Math.max(WIDTH/image.naturalWidth,HEIGHT/image.naturalHeight);
  const sw=WIDTH/scale, sh=HEIGHT/scale;
  sample.imageSmoothingQuality='high';
  sample.drawImage(image,(image.naturalWidth-sw)/2,(image.naturalHeight-sh)/2,sw,sh,0,0,w,h);

  // Transfer just the small crop. Readback, exposure and dithering run
  // away from the live 3D loop. Reuse the crop if workers are unavailable.
  let pixels;
  if(window.Worker && window.OffscreenCanvas && window.createImageBitmap){
    pixels=await new Promise(resolve=>{
      let worker, timer, settled=false;
      function done(value){
        if(settled)return;
        settled=true;
        clearTimeout(timer);
        worker?.terminate();
        resolve(value);
      }
      try{
        worker=new Worker(new URL('./disc-tray/preview-worker.js?v=20261223-r6',import.meta.url),{type:'module'});
        worker.onmessage=event=>done(event.data);
        worker.onerror=event=>{event.preventDefault();done(null);};
        worker.onmessageerror=()=>done(null);
        timer=setTimeout(()=>done(null),1000);
        createImageBitmap(cells).then(bitmap=>{
          if(settled)return bitmap.close();
          try{worker.postMessage({image:bitmap,bayer:BAYER8},[bitmap]);}
          catch{bitmap.close();done(null);}
        },()=>done(null));
      }catch{done(null);}
    });
  }
  if(!pixels){
    const {quantize}=await import('./disc-tray/preview-worker.js?v=20261223-r6');
    pixels=quantize(sample.getImageData(0,0,w,h),BAYER8);
  }
  sample.putImageData(pixels,0,0);
  return cells;
}

function makeCover(cells, slot, label) {
  const {width:w,height:h}=cells;
  const cover = makeCanvas(WIDTH,HEIGHT);
  const ctx = cover.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cells,0,0,w*DOT,h*DOT);

  const status = 'PREVIEW // '+String(slot+1).padStart(2,'0')+' '+label;
  ctx.font = '28px "'+PIXEL_FAMILY+'", monospace';
  ctx.textBaseline = 'middle';
  const width = Math.ceil(ctx.measureText(status).width)+37;
  ctx.fillStyle = 'rgba(4,9,12,.88)';
  ctx.fillRect(76,69,width,51);
  ctx.strokeStyle = greenTone(56,.55);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(76,69,width,51);
  ctx.fillStyle = MENU_INK;
  ctx.fillRect(76,69,6,51);
  ctx.fillText(status,98,95);
  return cover;
}

// All interference is generated at phosphor-cell resolution. Once tiled,
// only the origin and orientation change; no monitor pixels are read back.
function createChannelNoise() {
  const width = Math.ceil(WIDTH/DOT), height = Math.ceil(HEIGHT/DOT);
  const canvas = makeCanvas(width,height);
  const ctx = canvas.getContext('2d');
  const tiles = Array.from({length:4}, () => {
    const tile = makeCanvas(128,96);
    const t = tile.getContext('2d');
    const pixels = t.createImageData(tile.width,tile.height);
    const rgb = pixels.data;
    for (let i=0; i<rgb.length; i+=4) {
      // Bias the snow towards charcoal, leaving headroom for the scene bloom.
      const v = 5 + 157*Math.random()**1.65;
      rgb[i] = v*.97;
      rgb[i+1] = v*1.05;
      rgb[i+2] = v;
      rgb[i+3] = 255;
    }
    t.putImageData(pixels,0,0);
    return ctx.createPattern(tile,'repeat');
  });
  const masks = Array.from({length:DISSOLVE_STEPS-1}, (_,i) => {
    const tile = makeCanvas(8,8);
    const t = tile.getContext('2d');
    for (let n=0; n<64; n++) {
      if (BAYER8[n] < 64*(i+1)/DISSOLVE_STEPS) t.fillRect(n%8,n>>3,1,1);
    }
    return ctx.createPattern(tile,'repeat');
  });

  let x, y, flip, lastField;
  return function noise(field,step,band) {
    if (step === 0 || field !== lastField) {
      x = Math.floor(Math.random()*128);
      y = Math.floor(Math.random()*96);
      flip = Math.random()<.5 ? -1 : 1;
      lastField = field;
    }
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(flip,1);
    ctx.fillStyle = tiles[field%tiles.length];
    ctx.fillRect(flip===1 ? -x : x-width,-y,width,height);
    ctx.restore();
    // A dark rolling dropout followed by a weaker, pale echo.
    ctx.fillStyle = 'rgba(0,4,3,.46)';
    ctx.fillRect(0,Math.round(band*height),width,6);
    ctx.fillStyle = 'rgba(148,168,154,.32)';
    ctx.fillRect(0,Math.round(((band+.37)%1)*height),width,3);
    if (step) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = masks[step-1];
      ctx.fillRect(0,0,width,height);
      ctx.globalCompositeOperation = 'source-over';
    }
    return canvas;
  };
}

function createMonitorPreviews(canvas, menu, labels, glass, motion, pixelReady, changed) {
  // Interference has a 256 × 205 cell grid. Use two pixels per cell only
  // while tuning. The resting cover and menu retain the native artwork.
  const tuning = makeCanvas(WIDTH / 2, HEIGHT / 2);
  const staticContext = canvas.getContext('2d');
  const tuningContext = tuning.getContext('2d');
  let changing = false;
  const covers = new Map();
  let noise, timer = 0, frame = 0, generation = 0;
  let current = menu, target = menu;
  const idle = fn => {
    if (window.requestIdleCallback) window.requestIdleCallback(fn,{timeout:900});
    else setTimeout(fn,65);
  };

  function load(slot) {
    if (covers.has(slot)) return covers.get(slot);
    const src = new URL(COVER_URLS[slot],import.meta.url).href;
    const job = Promise.all([previewCells(src),pixelReady])
      .then(([cells]) => makeCover(cells,slot,labels[slot]))
      .catch(() => { covers.delete(slot); return menu; });
    covers.set(slot,job);
    return job;
  }

  function warm(schedule = idle, slot = 0) {
    if (slot >= COVER_URLS.length) return;
    // Check home interaction again for each speculative cover. An explicit
    // hover still goes through select() immediately and shares this cache.
    schedule(() => {
      if (slot === 0 && !motion.matches) noise ??= createChannelNoise();
      return load(slot).then(() => warm(schedule,slot+1));
    }, slot === 0 ? 450 : 100);
  }

  // The cached menu and covers hold only the signal. Apply the same
  // glass once, above every frame, including static and the clean endpoint.
  function draw(signal, field, step = 0) {
    changing = field !== undefined;
    const ctx = changing ? tuningContext : staticContext;
    const {width,height} = ctx.canvas;
    if (signal) ctx.drawImage(signal,0,0,width,height);
    if (field !== undefined) {
      noise ??= createChannelNoise();
      const band = (.16 + field*.19)%1;
      if (signal && !step) {
        // Offset a strip of the outgoing picture without shifting the glass.
        const shift = (field%2 ? -.045 : .065)*width;
        ctx.drawImage(signal,0,signal.height*band,signal.width,signal.height*.03,
          shift,band*height,width,height*.03);
      }
      const snow = noise(field,step,band);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (signal && !step) ctx.globalAlpha = Math.min(1,.46+field*.21);
      ctx.drawImage(snow,0,0,snow.width*DOT*width/WIDTH,snow.height*DOT*height/HEIGHT);
      ctx.restore();
    }
    ctx.drawImage(glass,0,0,width,height);
    changed();
  }

  function finish() {
    cancelAnimationFrame(frame);
    frame = 0;
    current = target;
    draw(current);
  }

  function transition(next) {
    if (next === current) return;
    // An interrupted channel is already noisy. Never flash its unrevealed
    // cover when the next channel starts.
    const outgoing = current;
    current = null;
    target = next;
    if (motion.matches) return finish();
    let start, previous = 0, lastField = -1, lastStep = 0;
    function tick() {
      // The 3D pass may run before this callback. Sample the actual wall
      // time and choose the frame nearest the field and finish boundaries.
      const now = performance.now();
      start ??= now;
      const elapsed = now-start;
      const halfFrame = Math.min(16,(elapsed-previous)*.5);
      previous = elapsed;
      const remaining = SNOW_MS+DISSOLVE_MS-elapsed;
      if (remaining <= 0 || remaining < halfFrame) return finish();
      const field = Math.max(lastField,Math.floor((elapsed+halfFrame)/FIELD_MS));
      const step = field*FIELD_MS < SNOW_MS ? 0 :
        1+Math.floor(Math.max(0,elapsed-SNOW_MS)*(DISSOLVE_STEPS-1)/DISSOLVE_MS);
      if (step !== lastStep || field !== lastField) {
        draw(step ? target : outgoing,field,step);
        lastField = field;
        lastStep = step;
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  function select(slot) {
    const request = ++generation;
    clearTimeout(timer);
    const tune = async () => {
      const next = slot < 0 ? menu : await load(slot);
      if (request === generation) transition(next);
    };
    // Debounce a quick pass over a still screen. Retune immediately during
    // a switch, invalidating late image decodes as well as the previous RAF.
    if (!current) {
      cancelAnimationFrame(frame);
      frame = 0;
      tune();
    } else {
      timer = setTimeout(tune,slot < 0 ? 100 : 140);
    }
  }

  function reset() {
    ++generation;
    clearTimeout(timer);
    if (current === menu) return;
    target = menu;
    finish();
  }

  motion.addEventListener('change', () => { if (motion.matches && frame) finish(); });
  return { warm, select, reset, tuning, get changing(){return changing;}, refresh() { if (current === menu) draw(menu); } };
}

function createPainter(labels, motion, initialLayout, changed) {
  const canvas = makeCanvas();
  const menu = makeCanvas();
  const context = getArtworkContext(menu);
  const glass = makeCanvas();
  paintMonitorGlass(getArtworkContext(glass));
  const underlay = makeCanvas();
  paintUnderlay(getArtworkContext(underlay));
  const traces = makeCanvas();
  paintTraces(getArtworkContext(traces));
  const lettering = makeCanvas();
  const textContext = getArtworkContext(lettering);
  const phosphor = makeCanvas();
  const phosphorContext = getArtworkContext(phosphor);
  const marker = createMarkerArtwork();
  let revision = 0;
  let heavyFontLoaded = false;
  let portfolioFontLoaded = false;
  let yearArtwork = null;
  let layout = initialLayout;
  let title, monitor;
  const monitorTitleCanvas = makeCanvas();
  const monitorTitleContext = getArtworkContext(monitorTitleCanvas);
  let ink, monitorInk;
  const selection = createSelection(labels,motion,changed);

  function paintTitle(ctx,placement,source = phosphor) {
    ctx.drawImage(source,title.left*SCALE,title.top*SCALE,title.width*SCALE,title.height*SCALE,
      placement.titleX,placement.titleY,placement.titleW,placement.titleH);
  }

  // Cache the unselected menu independently of the interactive viewport.
  function paintMonitor() {
    context.drawImage(underlay,0,0,WIDTH,HEIGHT);
    paintTitle(context,monitor,monitorTitleCanvas);
    paintMenu(context,{labels,ink:monitorInk,marker},monitor,null);
    previews.refresh();
  }

  function repaint() {
    textContext.clearRect(0, 0, WIDTH, HEIGHT);
    const { rowHeight, headingScale, pixelSize, monitorPixelSize = pixelSize } = layout;
    title = {
      left:WIDTH*(1-headingScale)*.5+54*headingScale,
      top:20*(1-headingScale)+34*headingScale,
      width:947*headingScale, height:358*headingScale
    };
    monitor = compose(WIDTH,HEIGHT,labels.length,title.width,title.height,
      rowHeight,monitorPixelSize,793,26);
    phosphorContext.clearRect(0, 0, WIDTH, HEIGHT);
    monitorTitleContext.clearRect(0, 0, WIDTH, HEIGHT);

    function paintSelfLitLayer(drawFn, fullTight, fullWide, monTight, monWide) {
      textContext.clearRect(0, 0, WIDTH, HEIGHT);
      textContext.save();
      textContext.translate(WIDTH * (1 - headingScale) * .5, 20 * (1 - headingScale));
      textContext.scale(headingScale, headingScale);
      drawFn(textContext);
      textContext.restore();

      // Fullscreen CRT menu: crisp, moderate spread.
      phosphorContext.save();
      phosphorContext.shadowColor = fullWide;
      phosphorContext.shadowBlur = 18 * SCALE;
      phosphorContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);
      phosphorContext.shadowColor = fullTight;
      phosphorContext.shadowBlur = 8 * SCALE;
      phosphorContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);
      phosphorContext.restore();
      phosphorContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);

      // 3D model CRT screen: wider diffuse spread with lower opacity.
      monitorTitleContext.save();
      monitorTitleContext.shadowColor = monWide;
      monitorTitleContext.shadowBlur = 36 * SCALE;
      monitorTitleContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);
      monitorTitleContext.shadowColor = monTight;
      monitorTitleContext.shadowBlur = 16 * SCALE;
      monitorTitleContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);
      monitorTitleContext.restore();
      monitorTitleContext.drawImage(lettering, 0, 0, WIDTH, HEIGHT);
    }

    // 1. PORTFOLIO: glows strictly in its own deep olive green with soft transparency.
    paintSelfLitLayer(
      (ctx) => {
        const headline = ctx.createLinearGradient(0, 61, 0, 246);
        headline.addColorStop(0, greenTone(19.354));
        headline.addColorStop(.48, greenTone(14.903));
        headline.addColorStop(1, greenTone(11.107));
        ctx.fillStyle = headline;
        fitHeadline(ctx, 'PORTFOLIO', portfolioFontLoaded ? '400 230px "BBH Bogle"' : '900 230px "Arial Black", Arial, sans-serif',
          81, 67, 880, 175);
      },
      greenTone(19.354, .46),
      greenTone(15.5, .28),
      greenTone(19.354, .30),
      greenTone(15.5, .18)
    );

    // 2. 2026: glows strictly in its own YEAR_INK medium green with soft transparency.
    paintSelfLitLayer(
      (ctx) => {
        if (yearArtwork) {
          ctx.drawImage(yearArtwork, 570, 196, 404, 193);
        } else {
          ctx.save();
          ctx.transform(1, -.35, -.34, 1, 571, 328);
          ctx.fillStyle = YEAR_INK;
          fitHeadline(ctx, '2026', 'italic 900 120px "Arial Black", Arial, sans-serif', 12, -34, 380, 95);
          ctx.restore();
        }
      },
      greenTone(31.5, .48),
      greenTone(31.5, .28),
      greenTone(31.5, .30),
      greenTone(31.5, .18)
    );

    // 3. 作品集: glows strictly in its own fill color (TITLE_INK on fullscreen, MONITOR_TITLE_INK on 3D monitor).
    function headlineInk(ctx, color, tightGlow, wideGlow, tightBlur, wideBlur) {
      ctx.save();
      ctx.translate(WIDTH * (1 - headingScale) * .5, 20 * (1 - headingScale));
      ctx.scale(headingScale, headingScale);
      const font = heavyFontLoaded ? `900 184px "${HEAVY_FAMILY}"` : '900 184px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = color;
      ctx.shadowColor = wideGlow;
      ctx.shadowBlur = wideBlur * SCALE;
      fitHeadline(ctx, '作品集', font, 235, 132, 519, 165);
      ctx.shadowColor = tightGlow;
      ctx.shadowBlur = tightBlur * SCALE;
      fitHeadline(ctx, '作品集', font, 235, 132, 519, 165);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      fitHeadline(ctx, '作品集', font, 235, 132, 519, 165);
      ctx.restore();
    }
    headlineInk(phosphorContext, TITLE_INK, 'rgba(222, 255, 123, .46)', 'rgba(222, 255, 123, .24)', 9, 22);
    headlineInk(monitorTitleContext, MONITOR_TITLE_INK, 'rgba(147, 204, 34, .28)', 'rgba(147, 204, 34, .16)', 18, 44);
    paintMonitor();
    changed();
  }

  async function localFont(family, url, properties) {
    try {
      const face = await new FontFace(family, 'url("' + new URL(url, import.meta.url).href + '") format("woff2")', properties).load();
      document.fonts.add(face);
      return true;
    } catch { return false; }
  }

  const pixelReady = localFont(PIXEL_FAMILY, './projects/shared/fonts/source-han-sans-sc/2.005R/page-pixel.woff2', {});
  const heavyReady = localFont(HEAVY_FAMILY, './fonts/source-han-heavy.woff2', { weight: '900' });
  const headingReady = localFont('BBH Bogle', './fonts/bbh-bogle-portfolio.woff2', { weight: '400' });
  const previews = createMonitorPreviews(canvas,menu,labels,glass,motion,pixelReady,() => { revision++; });
  const year = new Image();
  year.src = new URL('./crt-2026.png', import.meta.url).href;
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
  // Avoid painting fallback glyphs, followed by four full blurred repaints.
  // The model needs the monitor atlas. The fullscreen atlas can wait for focus.
  let hasPixel = false;
  const ready = Promise.all([pixelReady, heavyReady, headingReady, year.decode().catch(()=>{}), window.monolithStartup?.fromProject ? null : window.monolithStartup?.splitReady])
    .then(async ([pixel, heavy, heading]) => {
      hasPixel = pixel;
      heavyFontLoaded = heavy;
      portfolioFontLoaded = heading;
      if (year.naturalWidth) {
        yearArtwork = makeCanvas(year.naturalWidth, year.naturalHeight);
        const tint = yearArtwork.getContext('2d');
        tint.fillStyle = YEAR_INK;
        tint.fillRect(0, 0, yearArtwork.width, yearArtwork.height);
        tint.globalCompositeOperation = 'destination-in';
        tint.drawImage(year, 0, 0);
      }
      await nextFrame();
      monitorInk = createMenuInk(labels,hasPixel,true);
      await nextFrame();
      repaint();
    });

  return {
    canvas,underlay,traces,marker,selection,labels,paintTitle,previews,ready,
    get title() { return title; },
    get monitor() { return monitor; },
    get ink() { return ink ??= createMenuInk(labels,hasPixel,false); },
    get layout() { return layout; },
    setLayout(next) {
      if (layout === next) return;
      layout = next;
      if (monitorInk) repaint();
    },
    get revision() { return revision; }
  };
}

function createViewportArtwork(painter, hasSmoke = false) {
  const canvas = makeCanvas(1,1);
  canvas.className = 'crt-artwork crt-viewport-artwork';
  canvas.setAttribute('aria-hidden','true');
  const context = canvas.getContext('2d');

  function prepare(viewportW,viewportH,pixelRatio) {
    const dpr = Math.min(1.5,pixelRatio,Math.sqrt(3300000/(viewportW*viewportH)));
    const width = Math.round(viewportW*dpr), height = Math.round(viewportH*dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const count = painter.labels.length;
    const {pixelSize} = painter.layout;
    const title = painter.title;
    const inset = clamp(viewportW*.072,32,136);
    const titleScale = Math.min((viewportW-inset*2)/title.width, viewportH*.365/title.height, 1.65);
    const tableWidth = Math.min(viewportW-inset*2, viewportH*2.1, 1880);
    // Preserve the existing type size, row pitch and text span. Rebalance
    // the two old, asymmetric gutters around the text before placing the arrow.
    const titleY = Math.min(viewportH*.23, Math.max(62,viewportH*.098));
    const tableBottom = viewportH - clamp(viewportH*.07,38,86);
    const spacing = clamp(viewportH*.035,14,44);
    const tableTop = Math.max(titleY + title.height*titleScale + spacing,viewportH*.38);
    const pitch = (tableBottom-tableTop)/count;
    const available = tableWidth - clamp(tableWidth*.052,26,74) - 12;
    const longest = Math.max(...painter.labels.map(label => label.length));
    const tracking = 19/pixelSize + 1/12;
    const size = Math.min(clamp(viewportW*.068,22,42),pitch*.69,available/(longest+2+tracking));
    const span = available - tracking*size;
    const target = compose(viewportW,viewportH,count,title.width*titleScale,title.height*titleScale,
      pitch,size,span,spacing+Math.max(0,(pitch-size*1.3)/2)+3*titleScale);
    const menuLeft = Math.min((viewportW-tableWidth)/2,target.arrowX-5);

    // Interpolate only one copy of every glyph while the 3D glass opens.
    const aperture = new Path2D();
    const outline = window.getCrtGlassOutline?.(viewportW,viewportH);
    if (outline) {
      aperture.moveTo(...outline[0]);
      for (let i=1;i<outline.length;i++) aperture.lineTo(...outline[i]);
      aperture.closePath();
    } else aperture.rect(0,0,1,1);

    const dots = makeLeaders(painter.labels,target);
    function paint(amount = 1, box, rows) {
      const moving = amount < 1 && box;
      const lerp = (a,b) => a+(b-a)*amount;
      const scale = moving ? box.width/WIDTH : 1;
      context.setTransform(dpr,0,0,dpr,0,0);
      const layout = moving ? {} : target;
      if (moving) {
        for (const key of Object.keys(target)) {
          let start = painter.monitor[key]*scale;
          if (key==='titleX'||key==='center'||key==='arrowX') start += box.left;
          if (key==='titleY'||key==='first') start += box.top;
          layout[key] = lerp(start,target[key]);
        }
        context.clearRect(0,0,viewportW,viewportH);
        if (!hasSmoke) {
          context.fillStyle = SCREEN_BASE;
          context.globalAlpha = amount;
          context.fillRect(0,0,viewportW,viewportH);
          context.globalAlpha = 1;
        }
        context.save();
        context.translate(lerp(box.left,0),lerp(box.top,0));
        context.scale(lerp(box.width,viewportW),lerp(box.height,viewportH));
        context.clip(aperture);
        if (hasSmoke) {
          const solidAlpha = clamp(1 - (amount - .45) / .55, 0, 1);
          if (solidAlpha > .01) {
            context.globalAlpha = solidAlpha;
            context.drawImage(painter.underlay,0,0,1,1);
            context.globalAlpha = 1;
          }
          context.drawImage(painter.traces,0,0,1,1);
        } else {
          context.drawImage(painter.underlay,0,0,1,1);
        }
        context.setTransform(dpr,0,0,dpr,0,0);
      } else {
        if (rows) {
          const top = Math.floor(target.first+(rows.first-.5)*pitch);
          const bottom = Math.ceil(target.first+(rows.last+.5)*pitch);
          context.save();
          context.beginPath();
          context.rect(0,top,viewportW,bottom-top);
          context.clip();
          if (hasSmoke) context.clearRect(0,top,viewportW,bottom-top);
        } else if (hasSmoke) {
          context.clearRect(0,0,viewportW,viewportH);
        }
        if (hasSmoke) {
          if (!rows) context.drawImage(painter.traces,0,0,viewportW,viewportH);
        } else {
          context.drawImage(painter.underlay,0,0,viewportW,viewportH);
        }
      }
      if (!rows) painter.paintTitle(context,layout);
      paintMenu(context,painter,layout,painter.selection,moving ? undefined : dots,rows);
      if (moving || rows) context.restore();
    }
    return {paint,menu:{left:menuLeft,top:target.first-pitch/2,width:viewportW-menuLeft*2,height:pitch*count}};
  }
  return {canvas,prepare};
}

// A single monochrome print, generated on first use. The glass and its
// moving scan line remain a separate layer above the stationary disc.
function printPromptDisc(canvas) {
  const size = 320;
  canvas.width = canvas.height = size * 3;
  const ctx = canvas.getContext('2d');
  const mask = ctx.createImageData(canvas.width, canvas.height);
  const stride = canvas.width * 4;
  for (let y = 0; y < size; y++) {
    const v = (2 * y + 1) / size - 1;
    for (let x = 0; x < size; x++) {
      const u = (2 * x + 1) / size - 1;
      const r = Math.sqrt(u * u + v * v);
      if (r > 1 || r < .145) continue;
      let ink;
      if (r > .962) {
        ink = r > .988 || r < .97 ? .92 : .18;
      } else if (r < .36) {
        // Clear centre, clamping rings and lead-in.
        ink = r < .16 || Math.abs(r - .285) < .007 || r > .345 ? .9
          : r < .25 ? .49 : r < .31 ? .12 : .32;
      } else {
        // Opposed reflection fans across the concentric data tracks.
        const a = Math.abs(.8 * u - .6 * v) / r;
        const b = Math.abs(.6 * u + .8 * v) / r;
        const flare = .55 * Math.max(0, 12 * a - 11) + .33 * Math.max(0, 20 * b - 19);
        const tracks = .035 * Math.cos(290 * r) + .05 * Math.cos(53 * r);
        ink = .32 + tracks + flare + (a > .989 || Math.abs(b - .956) < .006 ? .16 : 0);
      }
      if (ink * 64 <= BAYER8[(y & 7) * 8 + (x & 7)] + .5) continue;
      // A 2.6px square on a 3px pitch. Write alpha directly instead of
      // issuing a separate fill command for every illuminated dot.
      const start = y * 3 * stride + x * 12 + 3;
      for (let row = 0; row < 3; row++) {
        const i = start + row * stride;
        const coverage = row === 2 ? 255 * .6 : 255;
        mask.data[i] = mask.data[i + 4] = coverage;
        mask.data[i + 8] = coverage * .6;
      }
    }
  }
  ctx.putImageData(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--crt-green').trim();
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

export function createCrtDisplay({ projects, onActivate, onClose, onChooseDiscs }) {
  const motion = matchMedia(REDUCED_MOTION);
  const narrow = matchMedia('(max-width: 480px)');
  const getLayout = () => narrow.matches ? COMPACT_LAYOUT : DEFAULT_LAYOUT;
  let geometry = null;
  // Use the Chinese project titles from DISC_COPY (not the long sub1 descriptions).
  const labels = projects.map(({title}) => title.replace(/\s*·\s*/g,'·'));
  const smoke = createCrtSmokeBackdrop();
  const painter = createPainter(labels, motion, getLayout(), rows => geometry?.paint(1, null, rows));
  const viewportArtwork = createViewportArtwork(painter, smoke.available);
  const root = document.createElement('div');
  root.id = 'crt-interface';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="crt-glass">
      <div class="crt-content">
        <div class="crt-menu" role="group" aria-label="作品集"></div>
      </div>
      <div class="crt-prompt" data-crt-prompt hidden>
        <div class="crt-dialog" role="dialog" aria-modal="true" aria-labelledby="crt-prompt-title"
          aria-describedby="crt-prompt-message">
          <div class="crt-titlebar">
            <h2 id="crt-prompt-title">SYSTEM // 未载入光碟</h2>
            <button type="button" data-crt-collapse aria-label="最小化窗口">—</button>
            <button type="button" data-crt-dismiss aria-label="关闭提示">×</button>
          </div>
          <div class="crt-display">
            <canvas class="crt-disc-print" width="0" height="0" aria-hidden="true"></canvas>
            <p id="crt-prompt-message">当前光驱暂未载入项目光碟，<br>请先返回首页，从左侧光碟架<span>选取并插入电脑。</span></p>
            <button type="button" data-crt-return>
              <span lang="en"><span>RETURN TO ARCHIVE // SELECT DISC</span></span>
              <span><span>返回首页选光碟</span></span>
            </button>
            <div class="crt-inscriptions" aria-hidden="true">
              <span>DRIVE_00 // NO DISC</span><span>ARCHIVE_OS // 2026</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <button type="button" class="crt-close notranslate" data-crt-close translate="no" aria-label="关闭作品集" inert>
      <span class="cb tl"></span><span class="cb tr"></span>
      <span class="cb bl"></span><span class="cb br"></span>
      <span class="close-label" aria-hidden="true"></span>
    </button>
  `;
  const bezel = document.createElement('div');
  bezel.id = 'crt-bezel';
  bezel.setAttribute('aria-hidden','true');
  const glass = root.querySelector('.crt-glass');
  const menu = root.querySelector('.crt-menu');
  const contents = root.querySelector('.crt-content');
  const prompt = root.querySelector('[data-crt-prompt]');
  const close = root.querySelector('[data-crt-close]');
  const dialog = prompt.querySelector('.crt-dialog');
  const minimize = prompt.querySelector('[data-crt-collapse]');
  const dismiss = prompt.querySelector('[data-crt-dismiss]');
  const discPrint = prompt.querySelector('.crt-disc-print');
  const chooseDiscs = prompt.querySelector('[data-crt-return]');
  const decoder = createReturnDecoder(chooseDiscs, motion);
  const promptButtons = [chooseDiscs, minimize, dismiss];
  let minimizing = null;
  contents.prepend(viewportArtwork.canvas);
  if (smoke.available) contents.prepend(smoke.canvas);

  function setMenuBox(rect, width, height) {
    menu.style.left = `${rect.left / width * 100}%`;
    menu.style.width = `${rect.width / width * 100}%`;
    menu.style.top = `${rect.top / height * 100}%`;
    menu.style.height = `${rect.height / height * 100}%`;
  }
  function prepare() {
    if (!painter.title) return;
    if (!glassMounted) {
      window.mountScreenCrtOverlay?.(bezel);
      glassMounted = true;
    }
    const width = window.innerWidth, height = window.innerHeight;
    const pixelRatio = window.devicePixelRatio || 1;
    if (geometry?.width === width && geometry.height === height && geometry.layout === painter.layout &&
      geometry.pixelRatio === pixelRatio) return;
    const clipPath = window.getCrtGlassClip?.(width,height) ?? '';
    glass.style.setProperty('--crt-glass-clip',clipPath || 'inset(0 round 9% / 10.5%)');
    if (smoke.available) smoke.resize(width, height);
    const prepared = viewportArtwork.prepare(width,height,pixelRatio);
    geometry = {width,height,pixelRatio,layout:painter.layout,paint:prepared.paint};
    setMenuBox(prepared.menu,width,height);
    geometry.paint();
  }

  function warm() {
    prepare();
    if (!document.body.classList.contains('startup-loading')) return;
    // Give the prepared layer a frame underneath the opaque loader.
    root.classList.add('crt-prewarm');
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('crt-prewarm')));
  }

  narrow.addEventListener('change', () => {
    painter.setLayout(getLayout());
    if (geometry) prepare();
  });
  menu.inert = true;
  let active = false;
  let interactive = false;
  let lastAmount = 0, lastBezel = 0;
  let previousFocus = null;
  const rows = labels.map((title, index) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'crt-row';
    row.dataset.crtProject = index;
    row.textContent = title;
    row.tabIndex = index === 0 ? 0 : -1;
    row.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch' && interactive && prompt.hidden && document.activeElement !== row) {
        select(index, true);
      }
    });
    row.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' && interactive && prompt.hidden) select(index,false,false);
    });
    row.addEventListener('focus', () => {
      if (interactive && prompt.hidden) select(index);
    });
    row.addEventListener('click', event => {
      if (!interactive || !prompt.hidden) return;
      select(index, true);
      // The menu moves focus on hover, so :focus-visible alone can carry a
      // keyboard ring into a window opened with the mouse.
      prompt.classList.toggle('using-keys', event.detail === 0);
      onActivate(index);
    });
    menu.append(row);
    return row;
  });
  const stage = document.getElementById('stage');
  if (stage) stage.after(root,bezel);
  else document.body.append(root,bezel);
  let glassMounted = false;

  function select(index, moveFocus = false, animate = true) {
    if (!rows[index]) return;
    if (painter.selection.index !== index) {
      if (painter.selection.index >= 0) rows[painter.selection.index].tabIndex = -1;
      rows[index].tabIndex = 0;
      painter.selection.select(index, animate);
    }
    if (moveFocus) rows[index].focus({ preventScroll: true });
  }

  function showPrompt() {
    if (!interactive || !prompt.hidden) return;
    prompt.hidden = false;
    menu.inert = true;
    close.inert = true;
    if (!discPrint.width) printPromptDisc(discPrint);
    chooseDiscs.focus({ preventScroll: true });
  }

  function dismissPrompt(restoreFocus = true) {
    if (prompt.hidden) return;
    decoder.stop();
    prompt.hidden = true;
    if (minimizing) {
      minimizing.exit.cancel();
      minimizing.mask.cancel();
      minimizing = null;
      dialog.inert = false;
    }
    menu.inert = !interactive;
    close.inert = !interactive;
    if (restoreFocus) rows[painter.selection.index]?.focus({ preventScroll: true });
  }

  function minimizePrompt() {
    if (prompt.hidden || minimizing) return;
    if (motion.matches) return dismissPrompt();
    decoder.stop();
    // A quick press can interrupt the entrance. Start at its visible pose.
    const {transform, opacity} = getComputedStyle(dialog);
    const timing = {duration: 240, fill: 'forwards'};
    const exit = dialog.animate([
      {transform, opacity},
      {transform: 'translateY(49vh) scale(.38, .14)', opacity: 0}
    ], {...timing, easing: 'cubic-bezier(.4, 0, .9, .35)'});
    const mask = prompt.animate([
      {backgroundColor: getComputedStyle(prompt).backgroundColor},
      {backgroundColor: 'transparent'}
    ], {...timing, easing: 'ease-out'});
    minimizing = {exit, mask};
    // The full-screen mask still catches clicks until both layers are gone.
    dialog.inert = true;
    exit.onfinish = exit.oncancel = () => {
      if (minimizing?.exit === exit) dismissPrompt();
    };
  }

  close.addEventListener('click', () => {
    if (interactive && prompt.hidden) onClose();
  });
  prompt.addEventListener('pointerdown', () => prompt.classList.remove('using-keys'));
  minimize.addEventListener('click', minimizePrompt);
  dismiss.addEventListener('click', () => {
    if (!minimizing) dismissPrompt();
  });
  chooseDiscs.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch' && !minimizing) decoder.start();
  });
  chooseDiscs.addEventListener('focus', () => {
    if (prompt.classList.contains('using-keys') && !minimizing) decoder.start();
  });
  chooseDiscs.addEventListener('pointerleave', decoder.stop);
  chooseDiscs.addEventListener('pointerdown', decoder.stop);
  chooseDiscs.addEventListener('pointercancel', decoder.stop);
  chooseDiscs.addEventListener('blur', decoder.stop);
  chooseDiscs.addEventListener('click', () => {
    if (prompt.hidden || minimizing) return;
    dismissPrompt();
    onChooseDiscs();
  });
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    decoder.stop();
    if (minimizing) dismissPrompt();
  });

  window.addEventListener('keydown', (event) => {
    if (!active) return;
    event.stopImmediatePropagation();
    const { key } = event;
    if (key === 'Escape') {
      event.preventDefault();
      if (event.repeat) return;
      if (prompt.hidden) onClose();
      else dismissPrompt();
      return;
    }
    if (minimizing || (event.repeat && (key === 'Enter' || key === ' '))) {
      event.preventDefault();
      return;
    }
    if (!prompt.hidden && key === 'Tab') {
      event.preventDefault();
      prompt.classList.add('using-keys');
      const index = promptButtons.indexOf(document.activeElement);
      const next = event.shiftKey ? (index <= 0 ? promptButtons.length - 1 : index - 1)
        : (index + 1) % promptButtons.length;
      promptButtons[next].focus({ preventScroll: true });
      return;
    }
    if (!interactive || !prompt.hidden) return;
    if (key === 'Tab') {
      event.preventDefault();
      const target = document.activeElement === close ? rows[painter.selection.index] : close;
      target?.focus({ preventScroll: true });
    } else if (rows.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      select((painter.selection.index + step + rows.length) % rows.length, true);
    }
  }, true);

  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'click', 'dblclick', 'wheel']) {
    root.addEventListener(type, (event) => {
      if (type === 'pointermove' && smoke.available) smoke.pointer(event.clientX, event.clientY);
      event.stopPropagation();
    });
  }

  function setPose(amount, nextInteractive, frameAmount = 0, box) {
    if (!active) {
      previousFocus = document.activeElement;
      root.classList.remove('crt-prewarm');
      prepare();
      active = true;
    }
    if (smoke.available) {
      smoke.setActive(amount > 0);
      smoke.setOpacity(motion.matches ? amount : clamp((amount - .35) / .65, 0, 1));
    }
    if (amount !== lastAmount) {
      if (amount > 0) geometry.paint(motion.matches ? 1 : amount, box);
      root.style.opacity = motion.matches ? amount : (amount > 0 ? 1 : 0);
      close.style.opacity = amount;
      lastAmount = amount;
    }
    if (frameAmount !== lastBezel) {
      // Overscan hides the bright rim at first. Only the softer edge
      // appears until the camera nears the glass. No shader redraw.
      const inset = 12 * (1 - frameAmount);
      bezel.style.opacity = frameAmount;
      bezel.style.transform = !motion.matches && frameAmount > 0 && frameAmount < 1
        ? `scale(${1 + 2*inset/geometry.width},${1 + 2*inset/geometry.height})`
        : 'none';
      lastBezel = frameAmount;
    }
    if (interactive === nextInteractive) return;
    interactive = nextInteractive;
    root.classList.toggle('crt-interactive', interactive);
    menu.inert = !interactive || !prompt.hidden;
    close.inert = !interactive || !prompt.hidden;
    if (interactive) {
      root.removeAttribute('aria-hidden');
      // crt-focus enables interaction only once the camera is at rest.
      select(0, true);
    } else {
      if (painter.selection.index >= 0) rows[painter.selection.index].tabIndex = -1;
      rows[0].tabIndex = 0;
      painter.selection.clear();
      dismissPrompt(false);
      root.setAttribute('aria-hidden', 'true');
    }
  }

  function hide() {
    if (!active) return;
    const restoreFocus = root.contains(document.activeElement) || document.activeElement === document.body;
    setPose(0, false);
    if (smoke.available) smoke.setActive(false);
    active = false;
    if (restoreFocus && previousFocus?.isConnected && previousFocus !== document.body) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
  }

  return {
    ready: painter.ready,
    canvas: painter.canvas,
    previews: painter.previews,
    get revision() { return painter.revision; },
    setPose,
    resize: prepare,
    warm,
    showPrompt,
    hide,
  };
}
