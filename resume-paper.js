// Animated A4 sheet. Geometry is expressed in pc_monitor coordinates throughout.
import * as T from 'three';

const W=.71,H=W*1024/725;
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
const mix=(a,b,t)=>a+(b-a)*t;
const V=()=>new T.Vector3();

function paperGrain(){
  const n=128,bytes=new Uint8Array(n*n*4);let seed=412901;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=4*(y*n+x),h=125+32*(rand()-.5)+7*Math.sin(y*.94+2*Math.sin(x*.21));
    bytes[i]=bytes[i+1]=bytes[i+2]=h;bytes[i+3]=255;
  }
  const tex=new T.DataTexture(bytes,n,n);tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.repeat.set(3,4);tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;return tex;
}

function material(texture, hintGlint){
  const mat=new T.MeshStandardMaterial({map:texture,bumpMap:paperGrain(),bumpScale:.0014,
    roughness:.93,metalness:0,envMapIntensity:.24,side:T.DoubleSide});
  mat.onBeforeCompile=s=>{
    s.uniforms.uHintGlint=hintGlint;
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
      uniform float uHintGlint;
    `).replace('#include <map_fragment>',`#include <map_fragment>
      vec2 p=vMapUv;
      if(!gl_FrontFacing) diffuseColor.rgb=vec3(.77,.746,.691);
      float grain=texture2D(bumpMap,vBumpMapUv).r-.49;
      float border=min(min(p.x,1.-p.x),min(p.y,1.-p.y));
      diffuseColor.rgb*=1.+grain*.065-(1.-smoothstep(.0,.018,border))*.028;
    `).replace('#include <aomap_fragment>',`#include <aomap_fragment>
      // Thin stock scatters a little of the key through the fibres in the fold.
      #if NUM_DIR_LIGHTS > 0
      float wrap=.05*(1.-smoothstep(.05,.82,dot(normal,directionalLights[0].direction)));
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*wrap*directionalLights[0].color;
      #endif
    `).replace('#include <opaque_fragment>',`
      if(uHintGlint>0.){
        float rim=1.-smoothstep(.001,.027,border);
        vec3 tint=mix(vec3(0.453927, 0.869152, 0.000000),vec3(.86,1.,.75),1.-smoothstep(0.,.008,border));
        outgoingLight=mix(outgoingLight,tint,uHintGlint*rim);
      }
      #include <opaque_fragment>
    `).replace('#include <dithering_fragment>',`#include <dithering_fragment>
      // Tag matte paper in alpha (0.94) so the bloom extractor skips it while drawBody keeps it 100% opaque.
      gl_FragColor.a = .94;
    `);
  };
  mat.customProgramCacheKey=()=>'wind-resume-matte-v4';return mat;
}

// One small receiver contains the original bezel and glass triangles, in monitor space.
// Project the moving outline along the key light; the depth gap controls the penumbra.
function createPaperShadow(indices) {
  const outline = indices.map(() => V());
  // Store the signed distance to the moving outline and the nearest edge depth.
  // The CRT can interpolate both on its own triangles with one texture lookup.
  const resolution=32, distanceRange=.16;
  const pixels=new Uint8Array(resolution*resolution*4);
  const field=new T.DataTexture(pixels,resolution,resolution);
  field.minFilter=field.magFilter=T.LinearFilter;
  field.needsUpdate=true;
  const segments = indices.map(() => new T.Vector4());
  const uniforms = {
    field: {value: field}, lightSlope: {value: new T.Vector2()},
    extent: {value: new T.Vector4()}, depthRange: {value: new T.Vector2()}, opacity: {value: 0}
  };
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -0.5, polygonOffsetUnits: -1, uniforms,
    vertexShader: `
      varying vec3 receiver;
      void main() {
        receiver = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D field;
      uniform vec2 depthRange;
      uniform vec2 lightSlope;
      uniform vec4 extent;
      uniform float opacity;
      varying vec3 receiver;
      void main() {
        vec2 p = receiver.xy - lightSlope * receiver.z;
        if (any(lessThan(p, extent.xy)) || any(greaterThan(p, extent.zw))) discard;
        vec2 data = texture2D(field, (p - extent.xy) / (extent.zw - extent.xy)).rg;
        float distanceToEdge = (data.r - .5) * ${2*distanceRange};
        float edgeZ = mix(depthRange.x, depthRange.y, data.g);
        float gap = edgeZ - receiver.z;
        float blur = clamp(.008 + gap * .28, .008, .09);
        float coverage = 1. - smoothstep(-blur, blur, distanceToEdge);
        float density = mix(.39, .20, smoothstep(.012, .26, gap));
        gl_FragColor = vec4(0., 0., 0., opacity * coverage * density * smoothstep(-.01, .007, gap));
      }`
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), mat);
  mesh.name = '简历纸在 CRT 上的软影';
  mesh.visible = false;
  mesh.userData.resumePaper = true;
  mesh.raycast = () => {};
  const light = V(), target = V(), inverse = new T.Matrix4();
  let lastSyncMs = -Infinity;
  function sync(pos, group, key, opacity, isIdle = false) {
    mesh.visible = opacity > .001;
    if (!mesh.visible) return;
    // When paper is gently idling on CRT, 15fps shadow distance-field updates look identical while saving ~75% CPU
    if (isIdle) {
      const nowMs = performance.now();
      if (nowMs - lastSyncMs < 66) return;
      lastSyncMs = nowMs;
    } else {
      lastSyncMs = performance.now();
    }
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    key.getWorldPosition(light).applyMatrix4(inverse);
    key.target.getWorldPosition(target).applyMatrix4(inverse);
    light.sub(target).normalize();
    // Fade grazing/back lighting before the projection becomes singular.
    uniforms.opacity.value = opacity * smooth(.04, .22, light.z);
    mesh.visible = uniforms.opacity.value > .001;
    if (!mesh.visible) return;
    const slope = uniforms.lightSlope.value.set(light.x / light.z, light.y / light.z);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    let z0=Infinity, z1=-Infinity;
    indices.forEach((index, k) => {
      const v = outline[k].fromBufferAttribute(pos, index);
      v.x -= slope.x * v.z;
      v.y -= slope.y * v.z;
      x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y);
      x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
      z0=Math.min(z0,v.z); z1=Math.max(z1,v.z);
    });
    // Shared by all shadow fragments. Recompute each edge only once per frame.
    let previous=outline[outline.length-1];
    for (let i=0; i<outline.length; ++i) {
      const next=outline[i], dx=next.x-previous.x, dy=next.y-previous.y;
      segments[i].set(dx, dy, 1/Math.max(dx*dx+dy*dy, .000001), dy ? dx/dy : 0);
      previous=next;
    }
    x0-=.11; y0-=.11; x1+=.11; y1+=.11;
    uniforms.extent.value.set(x0,y0,x1,y1);
    uniforms.depthRange.value.set(z0,z1);
    const stepX=(x1-x0)/resolution, stepY=(y1-y0)/resolution;
    const depthScale=255/Math.max(.0001,z1-z0);
    for (let row=0; row<resolution; ++row) {
      const py=y0+(row+.5)*stepY;
      for (let col=0; col<resolution; ++col) {
        const px=x0+(col+.5)*stepX;
        let inside=false, nearest=Infinity, depth=z0, a=outline[outline.length-1];
        for (let i=0; i<outline.length; ++i) {
          const b=outline[i], e=segments[i], dx=px-a.x, dy=py-a.y;
          if ((a.y>py)!==(b.y>py) && dx<e.w*dy) inside=!inside;
          const t=clamp((dx*e.x+dy*e.y)*e.z);
          const ex=dx-t*e.x, ey=dy-t*e.y, d=ex*ex+ey*ey;
          if (d<nearest) {nearest=d; depth=mix(a.z,b.z,t);}
          a=b;
        }
        const offset=4*(row*resolution+col);
        pixels[offset]=Math.round(255*clamp(.5+(inside?-1:1)*Math.sqrt(nearest)/(2*distanceRange)));
        pixels[offset+1]=Math.round((depth-z0)*depthScale);
      }
    }
    field.needsUpdate=true;
  }
  return {mesh, sync};
}

const paperAngle = 27 * Math.PI / 180;
const paperCenter = new T.Vector2(-.89, .10);
const cornerRadius = .060;
const arcSegments = 32;
const surfaceGap = .014;
const hintDuration = .92, hintRise = .16, hintPeak = 1.50, hintBendWidth = .16;
const glintDuration = .45, glintRise = .16;
const tiltCos = Math.cos(paperAngle), tiltSin = Math.sin(paperAngle);
function hintAngle(time, from) {
  if(time>=hintDuration)return 0;
  if(time<hintRise){
    const rise=smooth(0,hintRise,time);
    // A new gust catches the sheet where it is. A small release lets it
    // flex again when the user clicks near the top of the previous lift.
    const release=.42*from*rise*(1-rise);
    return mix(from,hintPeak,rise)-release;
  }
  const gust=hintPeak*(1-smooth(hintRise,.39,time));
  const first=.46*smooth(.39,.50,time)*(1-smooth(.50,.62,time));
  const second=.18*smooth(.62,.71,time)*(1-smooth(.71,hintDuration,time));
  return gust+first+second;
}
function hintGlintAt(time, from) {
  if (time >= glintDuration) return 0;
  // Reclicks continue from the current tint and rise faster if it is already bright.
  const rise = glintRise * (1-from);
  if (time < rise) return mix(from,1,smooth(0,rise,time));
  return 1-smooth(rise,glintDuration,time);
}
function placedPoint(u, v) {
  const dx = (u-.5)*W, dy = (v-.5)*H;
  return new T.Vector2(paperCenter.x + tiltCos*dx + tiltSin*dy, paperCenter.y - tiltSin*dx + tiltCos*dy);
}

// Slice the rotated rectangle along the vertical rulings. Every facet ends at a
// tangent line; no triangle takes a shortcut from the bezel to the side wall.
function sheetGeometry(hingeX) {
  const corners=[placedPoint(0,0),placedPoint(1,0),placedPoint(1,1),placedPoint(0,1)];
  const arcLength=cornerRadius*Math.PI/2, sideTangent=hingeX-arcLength;
  const breaks=corners.map(p=>p.x).concat(hingeX,sideTangent).sort((a,b)=>a-b);
  const cuts=[breaks[0]], outlineCuts=[0];
  for (let n=1; n<breaks.length; n++) {
    const start=breaks[n-1], length=breaks[n]-start;
    if (length<1e-8) continue;
    const rounded=start>=sideTangent && start<hingeX;
    const steps=Math.ceil(length/(rounded ? arcLength/arcSegments : .020));
    for (let j=1; j<=steps; j++) {
      cuts.push(start+length*j/steps);
      if (j===steps || j%(rounded ? 8 : 4)===0) outlineCuts.push(cuts.length-1);
    }
  }
  const flatXY=[], uv=[], indices=[];
  cuts.forEach((x,i)=>{
    let lo=Infinity, hi=-Infinity;
    for (let k=0;k<4;k++) {
      const a=corners[k], b=corners[(k+1)%4];
      const t=(x-a.x)/(b.x-a.x);
      if(t < -1e-8 || t > 1+1e-8) continue;
      const y=mix(a.y,b.y,clamp(t));
      lo=Math.min(lo,y); hi=Math.max(hi,y);
    }
    for(const y of [lo,hi]) {
      flatXY.push(x,y);
      const dx=x-paperCenter.x, dy=y-paperCenter.y;
      uv.push(.5+(dx*tiltCos-dy*tiltSin)/W,.5+(dx*tiltSin+dy*tiltCos)/H);
    }
    if(i>0) {
      const a=2*i-2,b=2*i;
      if(i<cuts.length-1) indices.push(a,b,b+1);
      if(i>1) indices.push(a,b+1,a+1);
    }
  });
  const geometry=new T.BufferGeometry(), count=flatXY.length/2;
  for(const attr of ['position','normal']) {
    geometry.setAttribute(attr,new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage));
  }
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.setIndex(indices);
  const outline=outlineCuts.map(i=>2*i).concat(outlineCuts.slice(1,-1).reverse().map(i=>2*i+1));
  return {geometry,flatXY,outline};
}

function bake(monitor, screen, group, keyLight) {
  const inverse = monitor.matrixWorld.clone().invert();
  const bounds2 = new T.Box2().setFromPoints([placedPoint(0,0), placedPoint(0,1), placedPoint(1,0), placedPoint(1,1)]);
  const sweptFootprint = bounds2.clone();
  const light = keyLight.getWorldPosition(V()).sub(keyLight.target.getWorldPosition(V()))
    .transformDirection(group.matrixWorld.clone().invert());
  const slope = new T.Vector2(light.x, light.y).multiplyScalar(.52/Math.max(.24, light.z));
  // Include the cast shadow, edge excursion and penumbra on the adjacent CRT surfaces.
  const min = bounds2.min.clone().sub(slope), max = bounds2.max.clone().sub(slope);
  bounds2.expandByPoint(min).expandByPoint(max).expandByScalar(.18);
  const patch = new T.Box3(new T.Vector3(bounds2.min.x, bounds2.min.y, .27),
    new T.Vector3(bounds2.max.x, bounds2.max.y, .96));
  const receiver = [], tri = [V(), V(), V()], bounds = new T.Box3();
  let frontZ = -Infinity, leftSideX = Infinity;
  const section=[];
  const surfaces = new Set([screen]);
  monitor.traverse(o => { if (o.isMesh) surfaces.add(o); });
  for (const source of surfaces) {
    const geo = source.geometry, position = geo.attributes.position;
    const matrix = inverse.clone().multiply(source.matrixWorld);
    const count = geo.index?.count ?? position.count;
    const receivesShadow = source === screen || /^IBM_/.test(source.material.name);
    for (let j = 0; j < count; j += 3) {
      for (let k = 0; k < 3; ++k) {
        tri[k].fromBufferAttribute(position, geo.index ? geo.index.getX(j+k) : j+k).applyMatrix4(matrix);
      }
      bounds.setFromPoints(tri);
      if (bounds.min.x <= sweptFootprint.max.x && bounds.max.x >= sweptFootprint.min.x &&
          bounds.min.y <= sweptFootprint.max.y && bounds.max.y >= sweptFootprint.min.y) {
        // A triangle is bounded by its frontmost vertex, including its entire interior.
        frontZ = Math.max(frontZ, bounds.max.z);
        leftSideX = Math.min(leftSideX, bounds.min.x);
        for (const v of tri) section.push(v.x,v.z);
      }
      if (receivesShadow && bounds.intersectsBox(patch)) {
        for (const v of tri) receiver.push(v.x, v.y, v.z);
      }
    }
  }
  if (!receiver.length) throw Error('CRT contact surfaces unavailable');
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(receiver, 3));
  geo.computeBoundingSphere();
  if (!Number.isFinite(frontZ)) throw Error('CRT bezel support missing');
  // Separate each inscribed paper chord from all hardware vertices by a
  // supporting plane. The bound also covers the interiors of both triangle sets.
  let gap=.026;
  const halfStep=Math.PI/(4*arcSegments);
  for (let i=0;i<arcSegments;i++) {
    const angle=(2*i+1)*halfStep, nx=-Math.sin(angle), nz=Math.cos(angle);
    let support=-Infinity;
    for(let j=0;j<section.length;j+=2) support=Math.max(support,nx*section[j]+nz*section[j+1]);
    const chord=nx*(leftSideX+cornerRadius)+nz*(frontZ-cornerRadius)+cornerRadius*Math.cos(halfStep);
    gap=Math.max(gap,(support+surfaceGap+.0001-chord)/(nz-nx));
  }
  return {receiver:geo,safeZ:frontZ+gap,hingeX:leftSideX-gap+cornerRadius,occluders:[...surfaces]};

}

export function createResumePaper({desktop,renderer,camera,keyLight,button,reader,texturePromise}){
  const monitor=desktop.getObjectByName('pc_monitor'),screen=desktop.getObjectByName('screen');
  if(!monitor||!screen)throw Error('CRT monitor or screen missing');
  const group=new T.Group();group.name='简历纸挂点';group.userData.resumePaper=true;
  group.matrixAutoUpdate=false;group.matrix.multiplyMatrices(desktop.matrixWorld.clone().invert(),monitor.matrixWorld);
  group.matrixWorld.copy(monitor.matrixWorld);
  const {receiver,safeZ,hingeX,occluders}=bake(monitor,screen,group,keyLight);
  const {geometry:geo,flatXY,outline}=sheetGeometry(hingeX);
  const pos=geo.attributes.position,norm=geo.attributes.normal;
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial());
  mesh.name='寒风中的 A4 简历';mesh.userData.resumePaper=true;mesh.visible=false;mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  const shadow=createPaperShadow(outline);
  shadow.mesh.geometry.dispose();shadow.mesh.geometry=receiver;
  group.add(mesh,shadow.mesh);desktop.add(group);group.updateWorldMatrix(true,true);
  let phase='waiting',age=0,ready=false,wind=0;
  let hintStart=-Infinity, hintFrom=0, openingLift=0;
  let glintAge=Infinity, glintFrom=0;
  const hintGlint={value:0};
  const center=new T.Vector3(paperCenter.x,paperCenter.y,safeZ),p1=V(),p2=V(),path=V(),flat=V(),normal=V();
  const rot=new T.Quaternion(),euler=new T.Euler(),localStart=V(),ndc=V(),inv=new T.Matrix4(),cmp=new T.Matrix4();
  const ray=new T.Raycaster(),clickHits=[],clickNdc=new T.Vector2();
  const projected=new Float32Array(pos.count*2);
  function projectedAnchor(x,y,z,out){
    camera.updateMatrixWorld();group.updateWorldMatrix(true,false);
    ndc.copy(center).applyMatrix4(group.matrixWorld).project(camera);ndc.set(x,y,ndc.z).unproject(camera);
    out.copy(ndc).applyMatrix4(inv.copy(group.matrixWorld).invert());out.z+=z;return out;
  }
  function begin(){phase='in';age=0;mesh.visible=true;button.hidden=true;
    hintStart=-Infinity;hintFrom=0;openingLift=0;
    glintAge=Infinity;glintFrom=0;hintGlint.value=0;
    projectedAnchor(-1.72,1.35,.65,localStart);
  }
  function hintLift(){
    if(phase!=='stuck')return false;
    hintFrom=hintAngle(wind-hintStart,hintFrom);
    hintStart=wind;
    glintFrom=hintGlint.value;
    glintAge=0;
    return true;
  }
  const page=reader.querySelector('.resume-page'), closeButton=reader.querySelector('button');
  const peelTime=.17, arrivalAtReader=.53, handoff=.12;
  const printFrame=new T.Vector4(); // centre and half-extents in normalized device coordinates
  const frameCenter=V(), printCenter=V(), poseCenter=V(), poseScale=V(), groupScale=V();
  const poseRotation=new T.Quaternion(), printRotation=new T.Quaternion();
  const straighten=new T.Quaternion().setFromAxisAngle(V().set(0,0,1),paperAngle);
  const pivotOffset=new T.Matrix4().makeTranslation(-center.x,-center.y,-center.z);
  let scanVisibility=1;
  function measurePrint(){
    if(!reader.open)return;
    const r=page.getBoundingClientRect(), c=renderer.domElement.getBoundingClientRect();
    printFrame.set((r.left+r.width/2-c.left)*2/c.width-1,1-(r.top+r.height/2-c.top)*2/c.height,
      r.width/c.width,r.height/c.height);
  }
  window.addEventListener('resize', measurePrint);
  function showReader(shade,print){
    reader.style.setProperty('--shade',shade);
    reader.style.setProperty('--print',print);
  }
  // Fit the actual DOM rectangle on a plane perpendicular to the live camera.
  // The monitor's 27 degree placement is already baked into the vertex positions.
  function readerPose(travel, exit){
    camera.updateMatrixWorld();group.updateWorldMatrix(true,false);
    const depth=3, projection=camera.projectionMatrix.elements;
    const halfHeight=depth/projection[5], halfWidth=depth/projection[0];
    const scale=2*halfHeight*printFrame.w/H;
    printCenter.set((printFrame.x+2.4*exit)*halfWidth,
      (printFrame.y+.98*exit+.18*Math.sin(Math.PI*Math.min(1,exit)))*halfHeight,-depth-.28*exit)
      .applyMatrix4(camera.matrixWorld);
    frameCenter.copy(center).applyMatrix4(group.matrixWorld);
    group.matrixWorld.decompose(path,poseRotation,groupScale);
    printRotation.copy(camera.quaternion);
    if(exit>0){
      rot.setFromEuler(euler.set(-.52*Math.sin(exit*3),exit*5.8,-exit*1.45,'ZYX'));
      printRotation.multiply(rot);
    }
    printRotation.multiply(straighten);
    poseRotation.slerp(printRotation,travel);
    poseScale.copy(groupScale).lerp(flat.setScalar(scale),travel);
    poseCenter.lerpVectors(frameCenter,printCenter,travel);
    // A small upward arc as the sheet leaves the bezel; zero at both endpoints.
    poseCenter.addScaledVector(normal.setFromMatrixColumn(camera.matrixWorld,1),.62*Math.sin(Math.PI*travel));
    mesh.matrix.compose(poseCenter,poseRotation,poseScale).multiply(pivotOffset)
      .premultiply(inv.copy(group.matrixWorld).invert());
    mesh.matrixAutoUpdate=false;mesh.matrixWorldNeedsUpdate=true;
  }
  function closeReading(){
    if(phase!=='reading')return;
    measurePrint();phase='out';age=0;
    mesh.visible=true;readerPose(1,0);
  }
  closeButton.addEventListener('click',closeReading);
  reader.addEventListener('cancel',e=>{e.preventDefault();closeReading();});
  let backdropDown=false;
  reader.addEventListener('pointerdown',e=>{backdropDown=e.target===reader;});
  reader.addEventListener('click',e=>{if(backdropDown && e.target===reader)closeReading();});
  function renderShape(){
    const arriving = phase === 'in', opening = phase === 'opening', departing = phase === 'out';
    // A gust changes one curvature for the whole sheet. Each ruling remains straight.
    const gustTime = 2.2 * wind;
    const pressure = .5 - .5*Math.cos(1.48*gustTime + .48*Math.sin(.79*gustTime));
    const gust = smooth(.12,.97,pressure);
    // A small, faster pulse modulates the same curvature inside its original range.
    const flutter = 1 - .055*(.5 - .5*Math.cos(16*wind));
    let curvature = .09 + 1.40*gust*flutter;
    path.copy(center);
    rot.identity();
    let opacity = 1, wrap = 1;
    let lift = hintAngle(wind-hintStart,hintFrom);
    if (arriving) {
      const arrival=clamp(age/1.1);
      // Dock the sheet in front of the case before rolling the margin onto the side.
      const t = clamp(arrival/.82);
      wrap=smooth(.82,1,arrival);
      const s = smooth(0,1,t);
      p1.copy(localStart).lerp(center,.5); p1.y-=.97; p1.z+=1.12;
      p2.copy(center); p2.x-=.85; p2.y+=.61; p2.z+=1.02;
      path.copy(localStart).multiplyScalar((1-s)**3).addScaledVector(p1,3*(1-s)**2*s)
        .addScaledVector(p2,3*(1-s)*s*s).addScaledVector(center,s**3);
      path.y+=.30*Math.sin(t*3.3*Math.PI)*(1-s);
      path.z+=.31*Math.sin(Math.PI*t);
      const landing=smooth(.72,.94,t);
      curvature=mix(2.0+.65*Math.sin(7*t),curvature,landing);
      // A single short rebound, also expressed as curvature rather than vertex offsets.
      curvature+=.48*Math.sin(Math.PI*clamp((t-.87)/.11))**2;
      rot.setFromEuler(euler.set(.52*Math.sin(8*t)*(1-t),
        2*Math.PI*(1-s)+.67*Math.sin(9*t)*(1-s),-.65*Math.sin(6.5*t)*(1-t),'ZYX'));
      opacity=smooth(.77,.97,t);
    } else if (opening) {
      wrap=1-smooth(0,peelTime,age);
      lift=openingLift*wrap;
      curvature*=1-smooth(.08,arrivalAtReader,age);
      opacity=1-smooth(0,peelTime,age);
      readerPose(smooth(peelTime,arrivalAtReader,age),0);
      scanVisibility=1-smooth(0,.22,age);
      showReader(smooth(.06,arrivalAtReader,age),smooth(arrivalAtReader,arrivalAtReader+handoff,age));
    } else if (departing) {
      const flight=Math.max(0,age-handoff);
      const exit=flight*flight/(.32+flight);
      wrap=0;opacity=0;
      curvature=2.2*smooth(0,.52,flight);
      readerPose(1,exit);
      scanVisibility=smooth(handoff,.42,age);
      if(reader.open){
        showReader(1-scanVisibility,1-smooth(0,handoff,age));
        if(scanVisibility===1)reader.close();
      }
    }

    hintGlint.value=hintGlintAt(glintAge,glintFrom);
    const hintStrength=lift/hintPeak;
    // The new gust draws the free edge out even when the idle wind is strongest.
    curvature*=1-.75*hintStrength;
    const airborne=wrap===0 && arriving;
    const arcLength=cornerRadius*Math.PI/2;
    const bendCurvature=curvature+lift/hintBendWidth;
    let nearestZ=Infinity;
    for (let i=0;i<pos.count;i+=2) {
      const px=flatXY[2*i], d=px-hingeX;
      let angle,x,z;
      if(d>=0 && lift>0) {
        // Turn the free sheet through a short arc at the hinge, then follow
        // the wind curvature. The total turn stays below pi, so each free
        // ruling and every triangle between them stay forward of the case.
        const bend=Math.min(d,hintBendWidth), bendAngle=bendCurvature*bend;
        const tail=d-bend, halfTailAngle=curvature*tail/2;
        const tailChord=curvature ? 2*Math.sin(halfTailAngle)/curvature : tail;
        angle=bendAngle+2*halfTailAngle;
        x=hingeX+Math.sin(bendAngle)/bendCurvature+tailChord*Math.cos(bendAngle+halfTailAngle);
        z=2*Math.sin(bendAngle/2)**2/bendCurvature+tailChord*Math.sin(bendAngle+halfTailAngle);
      } else if(d>=0) {
        angle=curvature*d;
        x=hingeX+(curvature ? Math.sin(angle)/curvature : d);
        z=curvature ? 2*Math.sin(angle/2)**2/curvature : 0;
      } else {
        const bend=Math.min(-d,arcLength), tail=-d-bend;
        const k=wrap/cornerRadius;
        angle=k*bend;
        // The tail continues on the end tangent as the quarter circle opens.
        x=hingeX-(k ? Math.sin(angle)/k : bend)-tail*Math.cos(angle);
        z=-(k ? 2*Math.sin(angle/2)**2/k : 0)-tail*Math.sin(angle);
      }
      normal.set(-Math.sin(angle),0,Math.cos(angle));
      if(airborne) normal.applyQuaternion(rot);
      for(let j=i;j<=i+1;j++) {
        const y=flatXY[2*j+1];
        if(airborne) {
          flat.set(x-center.x,y-center.y,z).applyQuaternion(rot).add(path);
          pos.setXYZ(j,flat.x,flat.y,flat.z);
          nearestZ=Math.min(nearestZ,flat.z);
        } else pos.setXYZ(j,x,y,safeZ+z);
        norm.setXYZ(j,normal.x,normal.y,normal.z);
      }
    }
    if (nearestZ<safeZ) {
      const shift=safeZ-nearestZ;
      for (let i=0;i<pos.count;i++) pos.setZ(i,pos.getZ(i)+shift);
    }
    pos.needsUpdate=true;norm.needsUpdate=true;
    shadow.sync(pos, group, keyLight, opacity, phase==='stuck' && (wind-hintStart)>=hintDuration);
  }
  const clip=new T.Vector4();
  function beyondViewport(){
    camera.updateMatrixWorld();mesh.updateWorldMatrix(true,false);
    cmp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    // A common clip plane outside every deformed vertex proves the entire sheet is gone.
    let mask=63;
    for(let i=0;i<pos.count&&mask;i++){
      clip.set(pos.getX(i),pos.getY(i),pos.getZ(i),1).applyMatrix4(cmp);
      const {x,y,z,w}=clip;
      mask&=(x < -w?1:0)|(x>w?2:0)|(y < -w?4:0)|(y>w?8:0)|(z < -w?16:0)|(z>w?32:0);
    }
    return mask!==0;
  }
  function tick(dt){
    if(phase==='gone'||phase==='reading'||phase==='failed')return;
    age+=dt;wind+=dt;
    // Land on the peak at least once if a slow frame skips the rise.
    const glintPeak=glintRise*(1-glintFrom);
    glintAge=glintAge<glintPeak?Math.min(glintAge+dt,glintPeak):glintAge+dt;
    if(phase==='waiting'){if(ready&&age>=1.7)begin();else return;}
    if(phase==='in'&&age>=1.1){phase='stuck';age=0;}
    renderShape();
    if(phase==='opening'&&age>=arrivalAtReader+handoff){
      phase='reading';age=0;mesh.visible=false;openingLift=0;
    } else if(phase==='out'&&age>.42&&beyondViewport()){
      mesh.visible=false;mesh.matrix.identity();mesh.matrixWorldNeedsUpdate=true;
      phase='gone';button.hidden=false;
    }
  }
  function hover(px,py){
    if(phase!=='stuck')return false;
    // A folded sheet can overlap itself in projection. Test the union of its
    // projected strips so a visible side panel is still an interactive surface.
    const x=2*px/innerWidth-1, y=1-2*py/innerHeight;
    cmp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrixWorld);
    for(let i=0;i<pos.count;i++){
      ndc.fromBufferAttribute(pos,i).applyMatrix4(cmp);
      projected[2*i]=ndc.x;projected[2*i+1]=ndc.y;
    }
    const idx=geo.index.array;
    for(let i=0;i<idx.length;i+=3) {
      const a=2*idx[i],b=2*idx[i+1],c=2*idx[i+2];
      const ax=projected[a],ay=projected[a+1],bx=projected[b],by=projected[b+1],cx=projected[c],cy=projected[c+1];
      const ab=(bx-ax)*(y-ay)-(by-ay)*(x-ax),bc=(cx-bx)*(y-by)-(cy-by)*(x-bx),ca=(ax-cx)*(y-cy)-(ay-cy)*(x-cx);
      if(Math.abs(ab+bc+ca)>1e-10 && ((ab>=0&&bc>=0&&ca>=0)||(ab<=0&&bc<=0&&ca<=0))) return true;
    }
    return false;
  }
  function click(px,py){
    if(!hover(px,py))return false;
    ray.setFromCamera(clickNdc.set(2*px/innerWidth-1,1-2*py/innerHeight),camera);
    geo.computeBoundingSphere();if(geo.boundingBox)geo.computeBoundingBox();clickHits.length=0;
    T.Mesh.prototype.raycast.call(mesh,ray,clickHits);if(!clickHits.length)return false;
    const sheetDistance=Math.min(...clickHits.map(hit=>hit.distance));
    clickHits.length=0;
    ray.intersectObjects(occluders,false,clickHits);
    if(clickHits.length && clickHits[0].distance<sheetDistance-.0001) return false;
    return read();
  }
  function read(){
    if(!ready||reader.open)return false;
    // The visitor may reopen a project before the delayed sheet has landed.
    seatForStartup();
    if(phase!=='stuck'&&phase!=='gone')return false;
    const detached=phase==='gone';
    showReader(+detached,+detached);reader.showModal();measurePrint();
    openingLift=hintAngle(wind-hintStart,hintFrom);hintStart=-Infinity;hintFrom=0;
    glintAge=Infinity;hintGlint.value=0;
    phase=detached?'reading':'opening';age=0;button.hidden=true;return true;
  }
  button.addEventListener('click',()=>{if(phase==='gone')begin()});
  const textureReady=texturePromise.then(tex=>{
    if(!tex)throw Error('resume-a4.jpg missing');
    tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    const original=tex.userData.printBlob;
    const image=original ? new Image() : tex.image;
    if(original){
      const url=URL.createObjectURL(original);
      image.onload=image.onerror=()=>{
        URL.revokeObjectURL(url);
        image.onload=image.onerror=null;
      };
      image.src=url;
      delete tex.userData.printBlob;
    }
    image.alt='A4 简历';image.draggable=false;page.prepend(image);
    mesh.material.dispose();mesh.material=material(tex,hintGlint);
    ready=true;
    return true;
  }).catch(error=>{
    phase='failed';
    console.warn('resume paper unavailable',error);
    return false;
  });
  function seatForStartup(){
    if(!ready||(phase!=='waiting'&&phase!=='in'))return;
    phase='stuck';age=0;mesh.visible=true;button.hidden=true;
    renderShape();
  }
  // Reuse the normal arrival after the camera settles, without replaying a
  // sheet the visitor has already dismissed.
  function deferArrival(){
    if(phase!=='waiting' && phase!=='in' && phase!=='stuck')return;
    phase='waiting';age=0;
    mesh.visible=shadow.mesh.visible=false;
  }
  return {mesh,group,tick,click,read,hover,hintLift,textureReady,seatForStartup,deferArrival,
    get readingInteraction(){return reader.open},get scanVisibility(){return scanVisibility},get phase(){return phase},get age(){return age},get misses(){return ready ? 0 : undefined}};
}
