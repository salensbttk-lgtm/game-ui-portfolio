import * as T from 'three';

const pushDuration = .85;
const pathDuration = .9;
const turnStart = .35;
const frontDuration = .10;
const frontLead = pathDuration * turnStart - frontDuration;
const fadeDuration = .10;
const sceneHandoff = .94;
const smooth = T.MathUtils.smoothstep;
const clipVertex = `
  varying vec2 vGlassUV;
  uniform vec4 uGlassFrame;
  uniform float uAlign;
  void main() {
    vGlassUV = uv;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    if (uAlign > 0.) {
      // Keep the original curvature until the handoff. At 1 the projection
      // has constant w, so texture interpolation matches the DOM canvas.
      vec2 targetXY = mix(uGlassFrame.xy, uGlassFrame.zw, uv);
      vec3 ndc = clip.xyz / clip.w;
      float weight = mix(clip.w, 1., uAlign);
      clip = vec4(mix(ndc.xy, targetXY, uAlign) * weight, ndc.z * weight, weight);
    }
    gl_Position = clip;
  }
`;
const clipFragment = `
  varying vec2 vGlassUV;
  uniform sampler2D uContent;
  uniform sampler2D uGlassMask;
  uniform float uOpacity;
  void main() {
    float aperture = texture2D(uGlassMask, vGlassUV).a;
    gl_FragColor = vec4(texture2D(uContent, vGlassUV).rgb, uOpacity * aperture);
    #include <colorspace_fragment>
  }
`;

function makeGlassMask() {
  const mask = document.createElement('canvas');
  const size = 512;
  mask.width = mask.height = size;
  const context = mask.getContext('2d');
  const outline = window.getCrtGlassOutline?.(size, size);
  context.beginPath();
  if (outline) {
    context.moveTo(outline[0][0]*size, outline[0][1]*size);
    for (const [x,y] of outline.slice(1)) context.lineTo(x*size,y*size);
    context.closePath();
  } else if (context.roundRect) {
    context.roundRect(0,0,size,size,size*.09);
  } else {
    context.rect(0,0,size,size);
  }
  context.fill();
  const texture = new T.CanvasTexture(mask);
  texture.flipY = false;
  texture.minFilter = T.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function glassAnchors(geometry) {
  const uv = geometry.attributes.uv, positions = geometry.attributes.position;
  if (!uv || !positions) return null;
  return [[0,0], [1,0], [0,1], [.5,.5]].map(([u,v]) => {
    let closest = 0, distance = Infinity;
    for (let i = 0; i < uv.count; i++) {
      const d = (uv.getX(i)-u) ** 2 + (uv.getY(i)-v) ** 2;
      if (d < distance) { closest = i; distance = d; }
    }
    return new T.Vector3().fromBufferAttribute(positions, closest);
  });
}

export function createCrtFocus({ camera, display, homeView, onMode }) {
  const texture = new T.CanvasTexture(display.canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.flipY = false;
  const tuningTexture = new T.CanvasTexture(display.previews.tuning);
  tuningTexture.colorSpace = T.SRGBColorSpace;
  tuningTexture.flipY = false;

  const uGlassFrame = {value:new T.Vector4()};
  const uAlign = {value:0}, uOpacity = {value:0};
  const transitionMaterial = new T.ShaderMaterial({
    uniforms:{uGlassFrame,uAlign,uOpacity,uContent:{value:texture},uGlassMask:{value:makeGlassMask()}},
    vertexShader:clipVertex, fragmentShader:clipFragment,
    transparent:true, depthTest:false, depthWrite:false, toneMapped:false
  });
  const transitionScene = new T.Scene();
  const sourcePosition = new T.Vector3(), sourceRotation = new T.Quaternion();
  const targetPosition = new T.Vector3(), targetRotation = new T.Quaternion();
  const backPosition = new T.Vector3(), backRotation = new T.Quaternion();
  const orbitCenter = new T.Vector3(), homeOffset = new T.Vector3();
  const look = new T.Matrix4(), normal = new T.Vector3(), tracking = new T.Quaternion();
  const corners = Array.from({length:4},()=>new T.Vector3());
  const horizontal = new T.Vector3(), up = new T.Vector3();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const warmCamera = new T.Camera();
  let plane, monitor, samples, proxy, fittedGlass, distanceRatio = 1;
  let phase = 'home', progress = 0, reversal = 0, elapsed = 0, revision = display.revision;
  let duration = pushDuration, warmed = false, needsApproachFrame = false;

  function attach(mesh, housing) {
    proxy?.removeFromParent();
    monitor = housing;
    samples = mesh?.isMesh ? glassAnchors(mesh.geometry) : null;
    if (!samples) { plane=proxy=null; return; }
    plane = mesh;
    warmed = false;
    proxy = new T.Mesh(mesh.geometry, transitionMaterial);
    proxy.matrixAutoUpdate = false;
    proxy.frustumCulled = false;
    transitionScene.add(proxy);
  }

  function viewportBox() {
    const w = window.innerWidth, h = window.innerHeight;
    const aspect = display.canvas.width / display.canvas.height;
    const width = Math.min(w * .96, h * .9 * aspect), height = width / aspect;
    const left = (w - width) / 2, top = (h - height) / 2;
    return {left,top,width,height};
  }

  function measureGlass() {
    plane.updateWorldMatrix(true, false);
    for (let i = 0; i < samples.length; i++) corners[i].copy(samples[i]).applyMatrix4(plane.matrixWorld);
    const [tl,tr,bl] = corners;
    horizontal.subVectors(tr,tl);
    up.subVectors(tl,bl);
    normal.crossVectors(horizontal,up).normalize();
  }

  function fit() {
    const w = window.innerWidth, h = window.innerHeight;
    fittedGlass = viewportBox();
    const {left,top,width,height} = fittedGlass;
    uGlassFrame.value.set(2*left/w-1, 1-2*top/h, 2*(left+width)/w-1, 1-2*(top+height)/h);

    measureGlass();
    const tl = corners[0], center = corners[3];
    const halfFov = Math.tan(T.MathUtils.degToRad(camera.getEffectiveFOV() * .5));
    const fitWidth = horizontal.length() / (2 * halfFov * camera.aspect * width/w);
    const fitHeight = up.length() / (2 * halfFov * height/h);
    const curvature = horizontal.subVectors(center,tl).dot(normal);
    targetPosition.copy(center).addScaledVector(normal, Math.max(fitWidth, fitHeight) - curvature);
    targetRotation.setFromRotationMatrix(look.lookAt(targetPosition,center,up.normalize()));
  }

  function present() {
    const handoffStart = 1 - fadeDuration/duration;
    uAlign.value = smooth(progress,.75,motion.matches ? .89 : handoffStart);
    uOpacity.value = smooth(progress,.43,.75);
    // Follow the camera in both directions. The rim starts before the
    // short content handoff, and changes neither the dolly nor its timing.
    const bezel = smooth(progress, .55, 1);
    display.setPose(smooth(progress,handoffStart,1),phase==='open',bezel,fittedGlass);
  }

  // The loader uploads the finished canvas before the first camera tick.
  // Record its revision now to avoid sending the same atlas again at reveal.
  display.ready.then(updateTexture, () => {}); // startup handles failure
  function updateTexture() {
    if (revision === display.revision) return;
    revision = display.revision;
    const signal = display.previews.changing ? tuningTexture : texture;
    signal.needsUpdate = true;
    transitionMaterial.uniforms.uContent.value = signal;
    if (plane) {
      for (const material of [].concat(plane.material)) {
        if (material.emissiveMap === texture || material.emissiveMap === tuningTexture)
          material.emissiveMap = signal;
      }
    }
  }

  function open() {
    if (phase !== 'home' || !plane || !plane.visible) return false;
    sourcePosition.copy(camera.position);
    sourceRotation.copy(camera.quaternion);
    duration = motion.matches ? .22 : pushDuration;
    fit();
    elapsed = progress = 0;
    needsApproachFrame = false;
    phase = 'entering';
    present();
    onMode(true);
    return true;
  }

  function getHomePose() {
    const home = homeView();
    backPosition.copy(home.position);
    backRotation.setFromRotationMatrix(look.lookAt(backPosition, home.target, camera.up));
  }

  // Fit the housing in the glass's coordinate system, including its live tilt.
  function frameMonitor() {
    measureGlass();
    const center = corners[3];
    sourceRotation.setFromRotationMatrix(look.lookAt(normal, new T.Vector3(), up));
    const view = new T.Matrix4().makeRotationFromQuaternion(sourceRotation).setPosition(center).invert();
    const bounds = new T.Box3(), box = new T.Box3(), relative = new T.Matrix4();
    monitor.updateWorldMatrix(true,true);
    monitor.traverseVisible(node => {
      if (!node.isMesh || node.userData.resumePaper) return;
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      relative.multiplyMatrices(view,node.matrixWorld);
      bounds.union(box.copy(node.geometry.boundingBox).applyMatrix4(relative));
    });
    const halfFov = Math.tan(T.MathUtils.degToRad(camera.getEffectiveFOV() * .5));
    const fitHeight = (bounds.max.y-bounds.min.y) / .90;
    const fitWidth = (bounds.max.x-bounds.min.x) / (camera.aspect * .98);
    // On a narrow screen share the side margins between the bezel and the
    // overhanging stickers. On desktop the glass stays exactly centred.
    const bias = (bounds.min.x+bounds.max.x) * .25 * smooth(fitWidth/fitHeight,.85,1);
    orbitCenter.set(bias,(bounds.min.y+bounds.max.y)*.5,0).applyQuaternion(sourceRotation).add(center);
    // Measure the home framing in camera space so the arc can land exactly on it.
    homeOffset.subVectors(backPosition,orbitCenter).applyQuaternion(backRotation.clone().invert());
    const distance = bounds.max.z + Math.max(fitWidth,fitHeight) / (2 * halfFov);
    distanceRatio = distance / homeOffset.z;
  }

  function returnFromProject() {
    display.hide();
    uAlign.value = uOpacity.value = 0;
    getHomePose();
    elapsed = progress = 0;
    if (!monitor || motion.matches) {
      phase = 'home';
      onMode(false);
      return;
    }
    phase = 'pullback';
    frameMonitor();
    onMode(true);
  }

  function beginReturn() {
    getHomePose();
    sourcePosition.copy(camera.position);
    sourceRotation.copy(camera.quaternion);
    reversal = progress;
    elapsed = 0;
    phase = 'returning';
  }

  function close() {
    if (phase !== 'entering' && phase !== 'open') return;
    beginReturn();
    present();
  }

  function aim(from, rotation, to, desired, t) {
    camera.position.lerpVectors(from,to,t);
    camera.quaternion.slerpQuaternions(rotation,desired,t);
    camera.updateMatrixWorld();
  }

  function advance(dt) {
    if (phase === 'open') return;
    updateTexture();
    if (phase === 'home') return;
    if (phase === 'pullback') {
      elapsed += Math.min(dt,.05);
      // Gain time only on the straight leg. Integrating the smoothstep
      // speed falloff brings the extra speed and acceleration to zero at the turn.
      const u = Math.min(1,elapsed / frontDuration);
      const lead = frontLead * u * (2 - u*u*(2-u));
      const t = Math.min(1,(elapsed + lead) / pathDuration);
      const zoom = 1 - (1-t)**2.4;
      const turn = T.MathUtils.smootherstep(t,turnStart,1);
      // A narrow screen can already start as far back as home. Leave
      // enough room to pull out front-on, then settle into the home pose.
      const ratio = T.MathUtils.lerp(Math.min(distanceRatio,.78),distanceRatio,turn);
      const scale = distanceRatio / (1 - zoom + zoom * ratio);
      camera.quaternion.slerpQuaternions(sourceRotation,backRotation,turn);
      // Reveal the case below the screen first. Pan sideways only as we turn.
      camera.position.set(homeOffset.x*turn,homeOffset.y*zoom,homeOffset.z)
        .multiplyScalar(scale).applyQuaternion(camera.quaternion).add(orbitCenter);
      camera.updateMatrixWorld();
      if (t === 1) {
        phase = 'home';
        onMode(false);
      }
      return;
    }
    elapsed += dt;
    if (phase === 'entering') {
      progress = Math.min(elapsed / duration, 1);
      camera.position.lerpVectors(sourcePosition,targetPosition,smooth(progress,0,1));
      tracking.setFromRotationMatrix(look.lookAt(camera.position,corners[3],up));
      camera.quaternion.slerpQuaternions(sourceRotation,tracking,smooth(progress,0,.69));
      camera.updateMatrixWorld();
      if (progress === 1) phase = 'open';
    } else {
      const returning = Math.min(elapsed / Math.max(.15,duration * reversal), 1);
      progress = reversal * (1-returning);
      aim(sourcePosition,sourceRotation,backPosition,backRotation,smooth(returning,0,1));
      if (returning === 1) {
        phase = 'home';
        uAlign.value = uOpacity.value = 0;
        onMode(false);
        display.hide();
        updateTexture();
        return;
      }
    }
    present();
  }

  function resize() {
    if (phase === 'home') return;
    if (phase === 'pullback') { frameMonitor(); return; }
    display.resize();
    fit();
    needsApproachFrame = phase === 'entering';
    if (phase === 'open') aim(targetPosition,targetRotation,targetPosition,targetRotation,1);
    present();
  }

  function render(renderer) {
    needsApproachFrame = false;
    if (uOpacity.value <= 0 || !proxy) return;
    plane.updateWorldMatrix(true,false);
    proxy.matrix.copy(plane.matrixWorld);
    proxy.matrixWorldNeedsUpdate = true;
    renderer.render(transitionScene,camera);
  }

  function warm(renderer) {
    if (!proxy || warmed || phase !== 'home') return;
    display.warm();
    // Exercise the backbuffer blend pipeline while the opaque loader is still up.
    // The small transparent draw changes neither the image nor the depth buffer.
    try {
      uAlign.value = 1;
      uGlassFrame.value.set(-.04,.04,.04,-.04);
      renderer.render(transitionScene,warmCamera);
      warmed = true;
    } finally {
      uAlign.value = 0;
    }
  }

  return {
    attach,open,close,returnFromProject,advance,resize,render,warm,texture,
    get active(){return phase!=='home';},
    // The glass is aligned by here. Finish the fade over the last 3D frame.
    get overlayOnly(){return phase==='open' || (phase==='entering' && progress>=sceneHandoff && !needsApproachFrame);},
    get phase(){return phase;},
    get progress(){return progress;},
    get screen(){return plane;}
  };
}
