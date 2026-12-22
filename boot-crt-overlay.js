// Keep the startup bezel, matte rim and recessed glass in sync with stiffCrtEffect.js.
// The loader and the monitor menu share one static surface. The shader,
// aperture, CSS-pixel lighting and resolution budget match the detail pages.
(() => {
  if (window.__MOBILE_LITE__) return;
  const CRT_DEFAULTS = Object.freeze({
    layoutWidth: 1000, layoutHeight: 1000,
    curvature: 0.07, curveFactor: 0.1, barrelFit: 1 / (1 + 2 * 0.1 * 0.07),
    frameRadius: 90, rimWidth: 8, rimFadeEnd: 16,
    shadowOpacity: 0.59, shadowEnd: 74,
    scanlines: 0.22, scanlineSize: 3.25,
  });
  const EDGE_STEPS = 32, CORNER_STEPS = 16;
  const QUADRANT_SEGMENTS = EDGE_STEPS + CORNER_STEPS;

  function normalizeDiagAspect(width, height) {
    const x = Math.max(1, width) / Math.max(1, height), scale = Math.hypot(x, 1) / Math.SQRT2;
    return [x / scale, 1 / scale];
  }
  function barrelWarpUv(u, v, params = CRT_DEFAULTS) {
    const k = params.curvature * params.curveFactor;
    const x = u * 2 - 1, y = v * 2 - 1;
    const factor = (1 + k * (x * x + y * y)) * params.barrelFit;
    return [x * factor * 0.5 + 0.5, y * factor * 0.5 + 0.5];
  }
  function unwarpUv(u, v, params = CRT_DEFAULTS) {
    const x = u * 2 - 1, y = v * 2 - 1, warpedRadius = Math.hypot(x, y);
    if (!warpedRadius) return [0.5, 0.5];
    const k = params.curvature * params.curveFactor, target = warpedRadius / params.barrelFit;
    let radius = target;
    for (let i = 0; i < 6; i++) radius -= (radius + k * radius ** 3 - target) / (1 + 3 * k * radius ** 2);
    const factor = radius / warpedRadius;
    return [x * factor * 0.5 + 0.5, y * factor * 0.5 + 0.5];
  }
  function computeCrtGeometry(width, height, params = CRT_DEFAULTS) {
    const safeW = Math.max(1, Math.round(width)), safeH = Math.max(1, Math.round(height));
    const aspect = normalizeDiagAspect(safeW, safeH);
    const [wLeft] = barrelWarpUv(0, 0.5, params);
    const [, wTop] = barrelWarpUv(0.5, 0, params);
    const frameW = Math.max(64, (1 - 2 * wLeft) * params.layoutWidth);
    const frameH = Math.max(64, (1 - 2 * wTop) * params.layoutHeight);
    return {
      width: safeW, height: safeH, aspect,
      frameCenter: [params.layoutWidth * 0.5, params.layoutHeight * 0.5],
      frameHalf: [frameW * 0.5, frameH * 0.5],
      frameRadius: Math.min(params.frameRadius, frameW * 0.5, frameH * 0.5),
    };
  }
  function crtWindowPoints(geom, params = CRT_DEFAULTS) {
    const [cx, cy] = geom.frameCenter, [hw, hh] = geom.frameHalf, r = geom.frameRadius;
    const l = cx - hw, t = cy - hh, right = cx + hw, b = cy + hh, points = [];
    const add = (x, y) => points.push(unwarpUv(x / params.layoutWidth, y / params.layoutHeight, params));
    const edge = (x1, y1, x2, y2) => {
      for (let i = 0; i < EDGE_STEPS; i++) add(x1 + (x2 - x1) * i / EDGE_STEPS, y1 + (y2 - y1) * i / EDGE_STEPS);
    };
    const signedRoot = value => Math.abs(value) < 1e-12 ? 0 : Math.sign(value) * Math.cbrt(Math.abs(value));
    const arc = (x, y, start) => {
      for (let i = 0; i < CORNER_STEPS; i++) {
        const a = start + i * Math.PI / (2 * CORNER_STEPS);
        add(x + r * signedRoot(Math.cos(a)), y + r * signedRoot(Math.sin(a)));
      }
    };
    edge(l + r, t, right - r, t); arc(right - r, t + r, -Math.PI / 2);
    edge(right, t + r, right, b - r); arc(right - r, b - r, 0);
    edge(right - r, b, l + r, b); arc(l + r, b - r, Math.PI / 2);
    edge(l, b - r, l, t + r); arc(l + r, t + r, Math.PI);
    return points;
  }
  function buildCrtWindowClip(geom, params = CRT_DEFAULTS) {
    return `polygon(${crtWindowPoints(geom, params).map(([x, y]) => `${(x * 100).toFixed(5)}% ${(y * 100).toFixed(5)}%`).join(',')})`;
  }

  window.getCrtGlassClip = function getCrtGlassClip(width, height) {
    return buildCrtWindowClip(computeCrtGeometry(width, height));
  };
  window.getCrtGlassOutline = function getCrtGlassOutline(width, height) {
    return crtWindowPoints(computeCrtGeometry(width, height));
  };

  const VERT_SRC = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main(){vUv=vec2(aPos.x*.5+.5,.5-aPos.y*.5);gl_Position=vec4(aPos,0.,1.);}
  `;
  const FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;
    uniform vec2 uDims,uCssDims,uLayout;
    uniform vec2 uBoundary[${QUADRANT_SEGMENTS + 1}];
    uniform float uRimWidth,uRimFadeEnd,uShadowOpacity,uShadowEnd;
    uniform vec4 uFrame;
    uniform float uFrameRadius,uDpr,uCurve,uFit,uScanAmt,uScanSize;
    const float TAU=6.28318530718;
    vec2 warp(vec2 uv){
      vec2 c=uv*2.-1.;
      return c*(1.+uCurve*dot(c,c))*uFit*.5+.5;
    }
    float frameDistance(vec2 uv){
      vec2 q=abs(uv*uLayout-uFrame.xy)-uFrame.zw+uFrameRadius;
      vec2 positive=max(q,0.);
      vec2 cubed=positive*positive*positive;
      return pow(dot(cubed,cubed),1./6.)+min(max(q.x,q.y),0.)-uFrameRadius;
    }
    float glassDistanceCss(vec2 uv){
      vec2 p=abs(uv-.5)*uCssDims;
      float best=1.e20;
      for(int i=0;i<${QUADRANT_SEGMENTS};i++){
        vec2 a=uBoundary[i],edge=uBoundary[i+1]-a;
        float t=clamp(dot(p-a,edge)/max(dot(edge,edge),.0001),0.,1.);
        vec2 delta=a+t*edge-p;
        best=min(best,dot(delta,delta));
      }
      return sqrt(best);
    }
    void main(){
      vec2 warped=warp(vUv);
      float dist=frameDistance(warped);
      if(dist>=0.0){
        gl_FragColor=vec4(0.0,0.0,0.0,1.0);
        return;
      }
      float lowerBound=-dist*min(uCssDims.x/uLayout.x,uCssDims.y/uLayout.y)/(uFit*(1.+6.*uCurve));
      float inside=uShadowEnd;
      if(lowerBound<uShadowEnd)inside=glassDistanceCss(vUv);

      // The recessed shadow starts at its original opacity and only fades inward.
      float shadow=uShadowOpacity*(1.0-smoothstep(uRimFadeEnd,uShadowEnd,inside));
      float scanPx=max(uScanSize*uDpr,1.5);
      float scanAlpha=uScanAmt*.5*(1.-cos(TAU*warped.y*uDims.y/scanPx));
      vec4 glass=vec4(vec3(0.0),shadow+(1.0-shadow)*scanAlpha);

      // Crossfade premultiplied layers so the matte grey disappears with the solid rim.
      if(inside<uRimFadeEnd){
        float crest=uRimWidth*0.45;
        float profile=smoothstep(0.0,crest,inside)*exp((crest-inside)/10.5);
        vec4 rim=vec4(vec3(0.17*profile),1.0);
        glass=mix(rim,glass,smoothstep(uRimWidth,uRimFadeEnd,inside));
      }
      gl_FragColor=glass;
    }
  `;

  function compileGlProgram(gl) {
    const compile = (type, src) => {
      const sh = gl.createShader(type); if (!sh) return null; gl.shaderSource(sh, src); gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT_SRC), fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); return null; }
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return null; }
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    return { prog, buf };
  }

  function createOverlay(container) {
    const root = document.createElement('div');
    root.className = 'boot-crt-overlay';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="boot-crt-refresh-window"><div class="boot-crt-refresh-sweep"></div></div>
      <canvas class="boot-crt-canvas"></canvas>
    `;
    container.appendChild(root);

    const refreshWin = root.querySelector('.boot-crt-refresh-window');
    const canvas = root.querySelector('.boot-crt-canvas');
    const attrs = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
    const gl = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
    let compiled, uniforms;
    function prepareGlass() {
      compiled = gl ? compileGlProgram(gl) : null;
      if (!compiled) { showFallback(); return; }
      root.querySelector('svg')?.remove();
      const names = ['uDims','uCssDims','uLayout','uRimWidth','uRimFadeEnd','uShadowOpacity',
        'uShadowEnd','uFrame','uFrameRadius','uDpr','uCurve','uFit','uScanAmt','uScanSize'];
      uniforms = Object.fromEntries(names.map(name => [name,gl.getUniformLocation(compiled.prog,name)]));
      uniforms.uBoundary = gl.getUniformLocation(compiled.prog, 'uBoundary[0]');
    }
    // The same even-odd cutout as the article viewer. Its normalized outline
    // stays the same across viewport sizes, including during context recovery.
    function showFallback() {
      if (root.querySelector('svg')) return;
      const outline = crtWindowPoints(computeCrtGeometry(innerWidth,innerHeight));
      const path = 'M0 0H100V100H0Z M' + outline.map(([x,y]) => `${x*100},${y*100}`).join(' L') + 'Z';
      root.insertAdjacentHTML('beforeend', `<svg class="boot-crt-canvas" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path fill="black" fill-rule="evenodd" stroke="black" stroke-width="2" vector-effect="non-scaling-stroke" d="${path}"/>
      </svg>`);
    }
    function lost(event) {
      event.preventDefault();
      compiled = uniforms = null;
      showFallback();
    }
    function restored() {
      prepareGlass();
      render();
    }
    let rafId = 0, disposed = false;
    function render() {
      if (disposed) return;
      const w = Math.max(1, Math.round(window.innerWidth));
      const h = Math.max(1, Math.round(window.innerHeight));
      const geom = computeCrtGeometry(w, h);
      const clip = buildCrtWindowClip(geom);
      refreshWin.style.clipPath = clip;
      refreshWin.style.webkitClipPath = clip;
      if (!gl || !compiled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2), rawW = geom.width * dpr, rawH = geom.height * dpr;
      const cap = rawW * rawH > 6000000 ? Math.sqrt(6000000 / (rawW * rawH)) : 1;
      const pw = Math.max(1, Math.round(rawW * cap)), ph = Math.max(1, Math.round(rawH * cap));
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      gl.viewport(0, 0, pw, ph); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(compiled.prog);
      gl.uniform2f(uniforms.uDims, pw, ph); gl.uniform2f(uniforms.uCssDims, geom.width, geom.height);
      gl.uniform2f(uniforms.uLayout, CRT_DEFAULTS.layoutWidth, CRT_DEFAULTS.layoutHeight);
      const quadrant = crtWindowPoints(geom).slice(EDGE_STEPS / 2, EDGE_STEPS / 2 + QUADRANT_SEGMENTS + 1);
      gl.uniform2fv(uniforms.uBoundary, new Float32Array(quadrant.flatMap(([u, v]) => [
        Math.abs(u - 0.5) * geom.width, Math.abs(v - 0.5) * geom.height,
      ])));
      gl.uniform1f(uniforms.uRimWidth, CRT_DEFAULTS.rimWidth);
      gl.uniform1f(uniforms.uRimFadeEnd, CRT_DEFAULTS.rimFadeEnd);
      gl.uniform1f(uniforms.uShadowOpacity, CRT_DEFAULTS.shadowOpacity);
      gl.uniform1f(uniforms.uShadowEnd, CRT_DEFAULTS.shadowEnd);
      gl.uniform4f(uniforms.uFrame, ...geom.frameCenter, ...geom.frameHalf);
      gl.uniform1f(uniforms.uFrameRadius, geom.frameRadius); gl.uniform1f(uniforms.uDpr, pw / geom.width);
      gl.uniform1f(uniforms.uCurve, CRT_DEFAULTS.curvature * CRT_DEFAULTS.curveFactor); gl.uniform1f(uniforms.uFit, CRT_DEFAULTS.barrelFit);
      gl.uniform1f(uniforms.uScanAmt, CRT_DEFAULTS.scanlines);
      gl.uniform1f(uniforms.uScanSize, CRT_DEFAULTS.scanlineSize);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    const onResize = () => { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(render); };
    canvas.addEventListener('webglcontextlost',lost);
    canvas.addEventListener('webglcontextrestored',restored);
    prepareGlass();
    render();
    window.addEventListener('resize', onResize, { passive: true });

    function dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost',lost);
      canvas.removeEventListener('webglcontextrestored',restored);
      if (gl && compiled) {
        gl.deleteBuffer(compiled.buf);
        gl.deleteProgram(compiled.prog);
      }
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.width = canvas.height = 0;
      root.remove();
    }
    return { root, dispose };
  }

  // The startup cover may be skipped on return from a project. Give it
  // priority when present, then move the existing canvas without copying it.
  let loaderHost = null, menuHost = null, glass = null;
  function attachGlass() {
    const host = loaderHost || menuHost;
    if (!host) {
      glass?.dispose();
      glass = null;
    } else if (!glass) {
      glass = createOverlay(host);
    } else if (glass.root.parentNode !== host) {
      host.appendChild(glass.root);
    }
  }
  window.mountBootCrtOverlay = container => {
    loaderHost = container;
    attachGlass();
    return () => { loaderHost = null; attachGlass(); };
  };
  window.mountScreenCrtOverlay = container => {
    menuHost = container;
    attachGlass();
  };
})();
