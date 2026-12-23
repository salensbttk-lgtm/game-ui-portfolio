import * as T from 'three';
import { DISC_GALLERY_FOV, ease, galleryDistance, wrapIndex, hoverWobble } from './disc-tray/gallery-layout.js';

// Three r164 compileAsync polls every material immediately, even when
// multiple materials use the same program. A WebKit status read can wait
// behind texture uploads. Link in batches, then check older programs in
// submission order, with one shared frame budget for the home page and tray.
export function createProgramQueue(renderer){
  const pending=[];
  let frame=0;
  let tail=Promise.resolve();
  function check(){
    frame=0;
    const now=performance.now();
    for(let n=0; n<5 && pending.length && performance.now()-now<1.5; n++){
      const job=pending[0];
      if(now<job.after)break;
      const program=job.programs[job.index];
      if(renderer.info.programs.includes(program)){
        if(!program.isReady())break;
        // Three caches both uniforms and vertex attributes on this call.
        // Pay this once per program, before its first visible draw.
        program.getUniforms();
      }
      if(++job.index===job.programs.length){pending.shift();job.resolve();}
    }
    if(pending.length)frame=requestAnimationFrame(check);
  }
  return (group,camera,lighting)=>{
    if(!renderer.extensions.has('KHR_parallel_shader_compile'))
      return renderer.compileAsync(group,camera,lighting);
    const list=renderer.info.programs, first=list.length;
    renderer.compile(group,camera,lighting);
    // A later sample can reuse an earlier program that's still linking.
    if(first===list.length)return tail;
    const programs=list.slice(first);
    tail=new Promise(resolve=>pending.push({programs,index:0,after:performance.now()+80,resolve}));
    if(!frame)frame=requestAnimationFrame(check);
    return tail;
  };
}

// Camera-space metres. The lens looks horizontally down -Z.
const baseRadius=7.5, frontDepth=5.5, discDiameter=1.18;
const duration = .88;
const extractionEnd = .32;
const front = new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0), Math.PI/2);
const V = () => new T.Vector3();
const pose = () => ({position:V(), rotation:new T.Quaternion(), scale:V()});
function copyPose(to, from) {
  to.position.copy(from.position); to.rotation.copy(from.rotation); to.scale.copy(from.scale);
}
function mixPose(to, from, end, amount) {
  to.position.lerpVectors(from.position,end.position,amount);
  to.rotation.slerpQuaternions(from.rotation,end.rotation,amount);
  to.scale.lerpVectors(from.scale,end.scale,amount);
}

// Geometry is shared with the actual hardware. Only hard edges are cached separately.
// The moving paper contributes its live vertex buffer and uses a UV grid on its folded surface.
const preparedEdges = new WeakMap();
function outlineFor(source) {
  const lines = preparedEdges.get(source);
  if (!lines) return new T.EdgesGeometry(source,28);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(lines,3));
  return geometry;
}

// Do not transfer the live rig buffers. Small pieces and unsupported worker
// environments keep the synchronous path, including a direct early click.
function queueOutlines(rig,paper) {
  const unique = new Set();
  rig.traverseVisible(o=>{
    const p = o.geometry?.attributes.position;
    if (o.isMesh && o !== paper?.mesh && p?.count >= 350 && p.itemSize === 3 &&
        !p.isInterleavedBufferAttribute && !p.normalized) unique.add(o.geometry);
  });
  const pending = [...unique];
  if (!pending.length || !window.Worker) return;
  let worker, timer;
  const close = () => { clearTimeout(timer); worker?.terminate(); };
  try {
    worker = new Worker(new URL('./disc-tray/outline-worker.min.js?v=20261222-r11',import.meta.url),{type:'module'});
    timer = setTimeout(close,8000);
    worker.onerror = close;
    let remaining = pending.length;
    worker.onmessage = ({data:{id,lines}}) => {
      preparedEdges.set(pending[id],lines);
      if (!--remaining) close();
    };
    pending.forEach(({attributes,index},id)=>{
      worker.postMessage({id,positions:attributes.position.array,indices:index?.array});
    });
  } catch { close(); }
}

function buildScan(rig, albums, paper) {
  const scene = new T.Scene(), pairs = [], cache = new Map();
  const uniforms={solidLimit:{value:0},wireLimit:{value:0}};
  const solids=[],variants=new WeakMap();
  // Switch only hardware materials. Their original compile hooks (ink, glass,
  // paper grain, ripple) and live uniforms still drive the surviving surface.
  function clipped(source){
    if(Array.isArray(source))return source.map(clipped);
    if(variants.has(source))return variants.get(source);
    const mat=source.clone();
    if(source.isShaderMaterial)mat.uniforms=source.uniforms;
    mat.onBeforeCompile=(shader,webgl)=>{
      source.onBeforeCompile.call(mat,shader,webgl);
      if(shader.uniforms.uHomeNight)shader.uniforms.uHomeNight={value:1};
      shader.uniforms.solidLimit=uniforms.solidLimit;
      const main=/void\s+main\s*\(\s*\)\s*\{/;
      shader.vertexShader='varying float scanWorldY;\n'+shader.vertexShader.replace(main,
        '$&\nscanWorldY=(modelMatrix*vec4(position,1.)).y;');
      shader.fragmentShader='varying float scanWorldY; uniform float solidLimit;\n'+shader.fragmentShader.replace(main,
        '$&\nif(scanWorldY>solidLimit)discard;');
    };
    mat.customProgramCacheKey=()=>source.customProgramCacheKey()+'-height-cut';
    variants.set(source,mat);return mat;
  }
  const vertexShader = `
    varying float wy;
    void main(){
      vec4 world=modelMatrix*vec4(position,1.);
      wy=world.y;
      gl_Position=projectionMatrix*viewMatrix*world;
    }`;
  const head = 'uniform float solidLimit,wireLimit; varying float wy;\n';
  const depth = new T.ShaderMaterial({uniforms,vertexShader,colorWrite:false,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2,side:T.DoubleSide,
    fragmentShader:head+'void main(){if(wy>wireLimit)discard;gl_FragColor=vec4(0.);}'});
  const surface = new T.ShaderMaterial({uniforms,vertexShader:vertexShader.replace('void main()', 'varying vec3 wp; varying vec3 n; void main()').replace('wy=world.y;', 'wy=world.y; wp=world.xyz; n=mat3(modelMatrix)*normal;'),
    side:T.DoubleSide, transparent:true,depthWrite:false, forceSinglePass:true,
    fragmentShader:head+`varying vec3 wp,n;
    void main(){
      if(wy<=solidLimit || wy>wireLimit)discard;
      vec3 p=wp*2.4, g=abs(fract(p+.5)-.5)/max(fwidth(p),vec3(.0001));
      vec3 w=pow(abs(normalize(n)),vec3(6.));
      vec3 line=1.-smoothstep(vec3(.25),vec3(.85),min(g.yzx,g.zxy));
      float grid=dot(line,w)/max(dot(w,vec3(1.)),.0001);
      float band=1.-smoothstep(0.,max(.012,1.4*fwidth(wy)),min(wy-solidLimit,wireLimit-wy));
      gl_FragColor=vec4(vec3(1.),max(grid*.55,band));
    }`});
  const line = new T.ShaderMaterial({uniforms,vertexShader,transparent:true,depthWrite:false,
    fragmentShader:head+'void main(){if(wy<=solidLimit || wy>wireLimit)discard;gl_FragColor=vec4(vec3(1.),.94);}'});
  const excluded = new Set(albums);
  const pendingEdges = [];
  function visit(o) {
    if(excluded.has(o))return;
    if(o.isMesh && o.layers.mask)solids.push({mesh:o,base:o.material,source:null,variant:null});
    if(o.parent===paper?.group && o!==paper.mesh)return;
    if(o.isMesh && o.layers.mask) {
      const shell = new T.Mesh(o.geometry,surface);
      shell.matrixAutoUpdate=false; shell.frustumCulled=false; shell.renderOrder=0;
      scene.add(shell);
      const item = {src:o,shell,rim:null};
      if(o!==paper?.mesh) pendingEdges.push(item);
      pairs.push(item);
    }
    for(const c of o.children)visit(c);
  }
  visit(rig);
  function attachEdge(item){
    const o = item.src;
    if(!cache.has(o.geometry)) cache.set(o.geometry,outlineFor(o.geometry));
    const rim = new T.LineSegments(cache.get(o.geometry),line);
    rim.matrixAutoUpdate=false; rim.renderOrder=1; scene.add(rim);
    item.rim = rim;
  }
  function stepEdges(budgetMs=6){
    const start=performance.now();
    while(pendingEdges.length && performance.now()-start<budgetMs) attachEdge(pendingEdges.pop());
    return pendingEdges.length===0;
  }
  function flushEdges(){
    while(pendingEdges.length) attachEdge(pendingEdges.pop());
  }
  const box=new T.Box3(), part=new T.Box3();
  let bottom=0,top=0;
  function capture(){
    flushEdges();
    box.makeEmpty();
    for(const item of pairs){
      const {src,shell,rim}=item;
      let shown=true;
      for(let o=src;o && o!==rig;o=o.parent) if(!o.visible){shown=false;break;}
      item.shown=shown;shell.visible=shown;shell.matrix.copy(src.matrixWorld);
      if(rim){rim.visible=shown;rim.matrix.copy(src.matrixWorld);}
      if(!shown)continue;
      if(src===paper?.mesh || !src.geometry.boundingBox)src.geometry.computeBoundingBox();
      part.copy(src.geometry.boundingBox).applyMatrix4(src.matrixWorld);
      item.low=part.min.y;item.high=part.max.y;box.union(part);
    }
    bottom=box.min.y-.08;top=box.max.y+.08;
    scene.updateMatrixWorld(true);
  }
  function setProgress(p){
    const band=.32*(top-bottom);
    uniforms.solidLimit.value=T.MathUtils.lerp(top,bottom-band,ease(p));
    uniforms.wireLimit.value=uniforms.solidLimit.value+band;
  }
  function enter(){
    capture();setProgress(0);
    for(const item of solids){
      if(item.source!==item.mesh.material){
        item.source=item.mesh.material;item.variant=clipped(item.source);
      }
      item.mesh.material=item.variant;
    }
  }
  function restore(){
    for(const {mesh,source,variant} of solids)if(mesh.material===variant)mesh.material=source;
  }
  function renderDepth(renderer,camera,hasSolidDepth=false){
    const low=uniforms.solidLimit.value,high=uniforms.wireLimit.value;
    for(const item of pairs){
      item.shell.visible=item.shown && item.low<=high && (!hasSolidDepth || item.high>low);
      if(item.rim)item.rim.visible=false;
    }
    scene.overrideMaterial=depth;
    renderer.render(scene,camera);
    scene.overrideMaterial=null;
  }
  function render(renderer,camera,hasSolidDepth=false){
    renderDepth(renderer,camera,hasSolidDepth);
    const low=uniforms.solidLimit.value,high=uniforms.wireLimit.value;
    for(const item of pairs){
      item.shell.visible=item.shown && item.low<=high && item.high>low;
      if(item.rim)item.rim.visible=item.shell.visible;
    }
    renderer.render(scene,camera);
  }
  function warm(preparePrograms,camera,enqueue,drawCut){
    const sample=pairs[0]?.shell;
    if(!sample)return;
    const depthSample=new T.Mesh(sample.geometry,depth);
    scene.add(depthSample);
    const ready=preparePrograms(scene,camera);
    scene.remove(depthSample);
    // Submit only a few clipping variants per frame. Keep the same light
    // environment and geometry as the live rig without changing its materials.
    const jobs=[ready];
    for(let first=0;first<solids.length;first+=6){
      const samples=new T.Group();
      for(const {mesh,base} of solids.slice(first,first+6))
        samples.add(new T.Mesh(mesh.geometry,clipped(base)));
      const linked=enqueue(()=>preparePrograms(samples,camera,rig.parent));
      jobs.push(linked.then(()=>enqueue(()=>drawCut(samples))));
    }
    return Promise.all(jobs);
  }
  return {capture,enter,restore,setProgress,render,renderDepth,warm,stepEdges,flushEdges,
    get hasSolid(){return uniforms.solidLimit.value>bottom;},
    get hasWire(){return uniforms.solidLimit.value<top && uniforms.wireLimit.value>bottom;},
    get shadow(){return T.MathUtils.smoothstep(uniforms.solidLimit.value,bottom,bottom+.14*(top-bottom));}
  };
}

// Each album has its own shadow amount. Gallery variants share textures and GPU
// programs, while the tray keeps its original materials and compile hooks.
function makeGalleryFinish(album,repeatCoverage){
  const shade={value:0}, variants=new Map(), bindings=[];
  function variant(original){
    if(variants.has(original))return variants.get(original);
    const material=original.clone();
    material.onBeforeCompile=(shader,renderer)=>{
      original.onBeforeCompile(shader,renderer);
      shader.uniforms.uSlotShade=shade;
      shader.uniforms.uArcCoverage=repeatCoverage;
      shader.fragmentShader='uniform float uSlotShade, uArcCoverage;\n'+shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          // All layers use the same subpixel coverage so glass and inserts disappear together.
          ${shader.instancing?'if(uArcCoverage<1. && fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>=uArcCoverage)discard;':''}`).replace(
        '#include <opaque_fragment>', `
          float shadeAmount=${shader.instancing?'1.0':'uSlotShade'};
          float slotLuma=dot(outgoingLight,vec3(.2126,.7152,.0722));
          outgoingLight=mix(outgoingLight,vec3(slotLuma),.83*shadeAmount)*(1.0-.54*shadeAmount);
          #ifdef STANDARD
            // A grazing reflection keeps the dark molded back and bevels legible.
            float grazing=1.0-clamp(dot(normal,normalize(vViewPosition)),0.0,1.0);
            float upper=.5+.5*dot(normal,vec3(.60,.80,0.));
            outgoingLight+=vec3(.004+.052*grazing*grazing*upper)*shadeAmount;
          #endif
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey=()=>original.customProgramCacheKey()+'-gallery-front-arc';
    variants.set(original,material);
    return material;
  }
  album.traverseVisible(mesh=>{
    if(!mesh.isMesh)return;
    const home=mesh.material;
    bindings.push({mesh,home,gallery:Array.isArray(home)?home.map(variant):variant(home)});
  });
  return {shade,bindings};
}

function createRadialDissolve(cards,batches,lens) {
  const uniforms = { radialOrigin:{value:V()}, radialShell:{value:new T.Vector2()} };
  const common = 'uniform vec3 radialOrigin; uniform vec2 radialShell; varying vec3 radialPoint;';
  const edgeScene = new T.Scene(), edges = new Map();
  const edgeMaterial = new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, toneMapped:false,
    vertexShader:common+`attribute mat4 edgePose;
      void main(){
        vec4 p=edgePose*vec4(position,1.);
        radialPoint=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:common+`void main(){
      float d=distance(radialPoint,radialOrigin);
      if(d<radialShell.x || d>radialShell.y)discard;
      gl_FragColor=vec4(1.,1.,1.,.92);
    }`
  });

  const surfaceMaterials = new Map(), printMaterials = new Map();
  function radialMaterial(source, structure) {
    if(Array.isArray(source))return source.map(material=>radialMaterial(material,structure));
    const cache=structure?surfaceMaterials:printMaterials;
    if(cache.has(source))return cache.get(source);
    const material=source.clone();
    material.onBeforeCompile=(shader,renderer)=>{
      source.onBeforeCompile.call(material,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=common+' varying vec3 radialNormal;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',`#include <project_vertex>
        vec4 wavePosition=vec4(transformed,1.);
        vec3 waveNormal=normal;
        #ifdef USE_INSTANCING
          wavePosition=instanceMatrix*wavePosition;
          waveNormal=mat3(instanceMatrix)*waveNormal;
        #endif
        radialPoint=(modelMatrix*wavePosition).xyz;
        radialNormal=mat3(modelMatrix)*waveNormal;`);
      shader.fragmentShader=common+' varying vec3 radialNormal;\n'+shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
        float radialDistance=distance(radialPoint,radialOrigin);
        ${structure?`
          float radAA=max(.007,1.35*fwidth(radialDistance));
          vec3 gridPos=radialPoint*7.;
          vec3 gridDist=abs(fract(gridPos+.5)-.5)/max(fwidth(gridPos),vec3(.0001));
          if(radialDistance<radialShell.x)discard;
          if(radialDistance<=radialShell.y){
            vec3 weight=pow(abs(normalize(radialNormal)),vec3(6.));
            vec3 lines=1.-smoothstep(vec3(.19),vec3(.80),min(gridDist.yzx,gridDist.zxy));
            float grid=dot(lines,weight)/max(dot(weight,vec3(1.)),.0001);
            float boundary=1.-smoothstep(0.,radAA,min(radialDistance-radialShell.x,radialShell.y-radialDistance));
            float coverage=max(grid*.78,boundary);
            ${source.transparent?'if(coverage<.04)discard; gl_FragColor=vec4(vec3(1.),coverage);':
              'float threshold=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))); if(coverage<=threshold)discard; gl_FragColor=vec4(1.);'}
            return;
          }`:'if(radialDistance<=radialShell.y)discard;'}`);
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+(structure?'-radial-structure':'-radial-print');
    cache.set(source,material);
    return material;
  }
  for(const batch of batches){
    batch.waveMaterial=radialMaterial(batch.material,batch.layer===0);
    if(batch.layer===0 && !edges.has(batch.geometry))edges.set(batch.geometry,{count:0});
  }

  const pending=[...edges.keys()];
  function makeEdges(source) {
    const entry=edges.get(source);
    const outline=outlineFor(source);
    const geometry=new T.InstancedBufferGeometry();
    geometry.setAttribute('position',outline.getAttribute('position'));
    geometry.instanceCount=entry.count;
    if(entry.poses)geometry.setAttribute('edgePose',entry.poses);
    const line=new T.LineSegments(geometry,edgeMaterial);
    line.frustumCulled=false;
    line.visible=false;
    edgeScene.add(line);
    entry.line=line;
  }
  function prepareEdges(budget=4) {
    const began=performance.now();
    while(pending.length && performance.now()-began<budget)makeEdges(pending.pop());
    return pending.length===0;
  }

  const live=[], instances=[], center=uniforms.radialOrigin.value, bounds=new T.Box3(), world=new T.Matrix4();
  let furthest=0, band=0;
  function distanceRange(geometry,transform) {
    bounds.copy(geometry.boundingBox).applyMatrix4(transform);
    const {min,max}=bounds;
    const near=bounds.distanceToPoint(center);
    const depth=Math.max(Math.abs(min.z-center.z),Math.abs(max.z-center.z));
    const far=Math.hypot(Math.max(Math.abs(min.x-center.x),Math.abs(max.x-center.x)),
      Math.max(Math.abs(min.y-center.y),Math.abs(max.y-center.y)),depth);
    // The gallery lens is at the origin. Bound the part of each box that can
    // contribute to the visible wave, including partially clipped edge slots.
    const halfWidth=-min.z/lens.projectionMatrix.elements[0];
    const halfHeight=-min.z/lens.projectionMatrix.elements[5];
    const left=Math.max(min.x,-halfWidth), right=Math.min(max.x,halfWidth);
    const bottom=Math.max(min.y,-halfHeight), top=Math.min(max.y,halfHeight);
    const visibleFar=left<=right && bottom<=top?Math.hypot(
      Math.max(Math.abs(left-center.x),Math.abs(right-center.x)),
      Math.max(Math.abs(bottom-center.y),Math.abs(top-center.y)),depth):0;
    return {near,far,visibleFar};
  }
  function addEdge(batch,transform,range) {
    if(batch.layer!==0)return;
    const entry=edges.get(batch.geometry);
    let attr=entry.poses;
    if(!attr || attr.count===entry.count){
      const array=new Float32Array(16*Math.max(8,entry.count*2));
      if(attr)array.set(attr.array);
      attr=new T.InstancedBufferAttribute(array,16).setUsage(T.DynamicDrawUsage);
      entry.poses=attr;
      if(entry.line){
        const old=entry.line.geometry;
        // A previously drawn InstancedBufferGeometry caches its instance capacity.
        const geometry=new T.InstancedBufferGeometry();
        geometry.setAttribute('position',old.getAttribute('position'));
        geometry.setAttribute('edgePose',attr);
        entry.line.geometry=geometry;
        old.dispose();
      }
    }
    attr.array.set(transform.elements,16*entry.count++);
    entry.near=Math.min(entry.near,range.near);
    entry.far=Math.max(entry.far,range.far);
  }
  function begin(origin,hero) {
    center.copy(origin);
    furthest=0;
    for(const entry of edges.values()) { entry.count=0;entry.near=Infinity;entry.far=0; }
    const kept=new Set(hero.parts.discs);
    for(const card of cards){
      for(const batch of card.batches){
        const mesh=batch.source;
        if(!mesh.visible)continue;
        const preserve=kept.has(mesh);
        const range=preserve?null:distanceRange(batch.geometry,mesh.matrixWorld);
        live.push({mesh,material:mesh.material,range});
        if(preserve){mesh.visible=false;continue;}
        mesh.material=batch.waveMaterial;
        addEdge(batch,mesh.matrixWorld,range);
        furthest=Math.max(furthest,range.visibleFar);
      }
    }
    for(const batch of batches){
      const mesh=batch.mesh;
      if(!mesh?.visible)continue;
      let far=0;
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,world);
        const range=distanceRange(batch.geometry,world);
        addEdge(batch,world,range);
        far=Math.max(far,range.far);
        furthest=Math.max(furthest,range.visibleFar);
      }
      instances.push({mesh,material:mesh.material,far});
      mesh.material=batch.waveMaterial;
    }
    for(const entry of edges.values()){
      if(entry.line)entry.line.geometry.instanceCount=entry.count;
      if(entry.count)entry.poses.needsUpdate=true;
    }
    band=Math.max(.36,furthest*.16);
  }
  function setProgress(progress) {
    const distance=(furthest+band+.02)*ease(progress);
    const inner=distance-band;
    uniforms.radialShell.value.set(inner,distance);
    for(const {mesh,range} of live)mesh.visible=progress<1 && !!range && inner<range.far;
    for(const {mesh,far} of instances)mesh.visible=progress<1 && inner<far;
    const active=progress>0 && progress<1;
    let hasEdges=false;
    for(const entry of edges.values()){
      if(!entry.line)continue;
      entry.line.visible=active && entry.count>0 && entry.near<=distance && entry.far>=inner;
      hasEdges ||= entry.line.visible;
    }
    return hasEdges;
  }
  function restore() {
    for(const {mesh,material} of [...live,...instances]){
      mesh.material=material;
      mesh.visible=true;
    }
    live.length=instances.length=0;
    for(const entry of edges.values())if(entry.line)entry.line.visible=false;
  }
  function warmSamples(sampleCard) {
    const group=new T.Group();
    for(const batch of sampleCard.batches){
      const solid=new T.Mesh(batch.geometry,batch.waveMaterial);
      solid.frustumCulled=false;
      group.add(solid);
      const instance=new T.InstancedMesh(batch.geometry,batch.waveMaterial,1);
      instance.setMatrixAt(0,new T.Matrix4());
      instance.frustumCulled=false;
      group.add(instance);
    }
    const outline=edges.values().next().value?.line;
    if(outline){
      const line=new T.LineSegments(new T.InstancedBufferGeometry(),edgeMaterial);
      line.geometry.setAttribute('position',outline.geometry.getAttribute('position').clone());
      line.geometry.setAttribute('edgePose',new T.InstancedBufferAttribute(new Float32Array(new T.Matrix4().elements),16));
      line.geometry.instanceCount=1;
      line.frustumCulled=false;
      group.add(line);
    }
    return group;
  }
  return {begin,setProgress,restore,prepareEdges,warmSamples,
    renderEdges(renderer,lens){renderer.render(edgeScene,lens);}};
}

const insertionEnd = 2.50;
const waveEnd = .74;
const flightStart = .76;
const alignedAt = 1.86;
const intakeEnd = 2.44;
const phase = (time,from,to) => ease((time-from)/(to-from));

// Local XZ measures distance from the spindle. Transform the groove direction
// to view space so a pure spin cannot rotate the reflections with the print.
function addDiscOptics(shader){
  const varyings='varying vec3 vDiscSurface, vDiscRadial;\n';
  shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    vDiscSurface = vec3(position.xz / .430, normal.y);
    vDiscRadial = mat3(modelViewMatrix) * vec3(position.x, 0., position.z);`);
  shader.fragmentShader=varyings+`
    float discLine(float x, float width) {
      return 1.0 - smoothstep(0.0, width, abs(x));
    }
    // A broad RGB response to wavelengths in micrometres. An elongated
    // source spreads the diffraction orders across the grooves.
    vec3 discSpectrum(float wavelength) {
      vec3 d = (wavelength - vec3(.620,.539,.451)) * vec3(17.,19.,18.);
      return exp2(-d*d);
    }
    vec3 discLobe(vec3 sum, vec3 radial, vec3 tangent, float slope) {
      float offAxis = dot(sum,tangent);
      float path = 1.60 * abs(dot(sum,radial) + slope*offAxis);
      float beam = exp2(-45.0 * offAxis * offAxis);
      return beam * (discSpectrum(path) + .74 * discSpectrum(.5*path) + .44 * discSpectrum(path/3.0));
    }
  `+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
    float radius = length(vDiscSurface.xy);
    float pixel = max(.001, length(vec2(dFdx(radius),dFdy(radius))));
    vec3 eye = normalize(vViewPosition);
    float facing = saturate(dot(normal,eye));
    vec3 silver = vec3(.85,.96,1.12);
    vec3 reflected = reflect(-eye,normal);
    // Roll off the small, very bright panels in the existing studio map.
    vec3 room = reflectedLight.indirectSpecular * 3.4;
    room /= 1.0 + 4.6*room;
    vec3 ceiling = mix(vec3(.084,.08,.076),vec3(.068,.092,.126),
                       smoothstep(-.6,.8,reflected.y));
    vec3 radial = normalize(vDiscRadial);
    float glint = dot(radial,normalize(vec3(.66,.75,.20)));
    if (vDiscSurface.z < -.999 && radius > .267) {
      vec3 tangent = cross(normal,radial);
      float strip = dot(reflected,normalize(vec3(-.52,.75,.155)));
      vec3 studio = ceiling + room*silver + silver*(.052*exp2(-85.*strip*strip) + .15*exp2(-920.*strip*strip));
      float data = smoothstep(.347-pixel,.347+pixel,radius)
                 * (1.0-smoothstep(.957-pixel,.957+pixel,radius));
      vec3 light = normalize(vec3(.8,.5,.3));
      #if NUM_SPOT_LIGHTS > 0
        light = normalize(spotLights[0].position + vViewPosition);
      #endif
      vec3 fillDir = normalize(vec3(.59,-.075,.8));
      float key = smoothstep(-.03,.26,dot(normal,light));
      vec3 bands = key * discLobe(eye+light,radial,tangent,1.09)
                 + .29 * saturate(dot(normal,fillDir)) * discLobe(eye+fillDir,radial,tangent,-1.29);
      // Long reflections from light scattered across the annular track groups.
      vec3 panel = eye + normalize(vec3(-.24,.87,.42));
      float fan = dot(panel,tangent);
      float spread = max(.065,dot(panel,panel)-pow2(dot(panel,normal)));
      float slope = fan*fan/spread;
      studio += silver * (.28*exp2(-7.5*slope) + .64*exp2(-128.*slope)) * (.36+.64*facing);
      studio *= .58 + .42*data;
      // Filter fine track groups below pixel resolution to avoid shimmer.
      float rings = sin(365.*radius + 1.1*sin(47.*radius)) * (1.0-smoothstep(.005,.012,pixel));
      float edge = discLine(radius-.333,pixel+.006) + discLine(radius-.961,pixel+.003);
      studio *= 1.0 + .056*rings*data - .68*edge;
      float polish = .06 + .62*exp2(-10.*glint*glint);
      studio += silver * polish * (discLine(radius-.31,pixel+.005) + discLine(radius-.977,pixel+.004));
      float diffracted = max3(bands)*data*facing;
      reflectedLight.indirectSpecular = studio * (1.0-.78*diffracted) + bands * data * 1.18 * facing;
    } else if (radius <= .267 && vDiscSurface.z < 0.) {
      // Clear moulded polycarbonate around the actual through-hole. Blend
      // directly over the scene already in the framebuffer, without a capture.
      float bead = discLine(radius-.133,pixel+.004) + discLine(radius-.171,pixel+.004)
                 + discLine(radius-.253,pixel+.01);
      float fresnel = pow4(1.0-facing);
      float flash = exp2(-24.*glint*glint) + .5*exp2(-42.*pow2(glint-.77));
      reflectedLight.indirectSpecular = room + .44*ceiling + silver * ((.076+.91*flash)*bead
                  + .23*fresnel + .17*flash);
      diffuseColor.a = saturate(.33 + .42*bead + .5*fresnel + .35*flash);
    } else if (vDiscSurface.z <= 0.) {
      reflectedLight.indirectSpecular = 1.6*room+.68*ceiling+silver*.58*exp2(-19.*glint*glint);
    }`);
}

function createDiscFlight(cards,gallery,lens,camera,slot,ambient,key,reduced) {
  const world = new T.Scene();
  world.environment=gallery.environment;
  const fill=ambient.clone(), light=key.clone();
  world.add(fill,light,light.target);

  const plane={value:new T.Vector4(0,0,0,1)};
  const materials=new Map();
  function clipped(source,back) {
    if(Array.isArray(source))return source.map(m=>clipped(m,back));
    if(materials.has(source))return materials.get(source);
    const material=source.clone();
    // The two complementary shells form a closed disc. Cull the hidden
    // surface so the printed side never shows through the clear collar.
    material.side=T.FrontSide;
    if(back){
      material.transparent=true;
      material.metalness=.89;
      material.roughness=.14;
      material.color.set('#e1e6eb');
    }
    material.onBeforeCompile=(shader,renderer)=>{
      source.onBeforeCompile.call(material,shader,renderer);
      if(back)addDiscOptics(shader);
      shader.uniforms.intakePlane=plane;
      shader.vertexShader='uniform vec4 intakePlane; varying float intakeSide;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',`#include <project_vertex>
        intakeSide=dot(intakePlane,modelMatrix*vec4(transformed,1.));`);
      shader.fragmentShader='varying float intakeSide;\n'+shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
        if(intakeSide<0.)discard;`);
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+'-intake-plane'+(back?'-optical-back':'');
    materials.set(source,material);
    return material;
  }
  const matrix=new T.Matrix4(), inverse=new T.Matrix4(), box=new T.Box3(), bounds=new T.Box3();
  const models=cards.map(card=>{
    const core=card.parts.core;
    inverse.copy(core.matrixWorld).invert();
    bounds.makeEmpty();
    const disc=new T.Group();
    disc.matrixAutoUpdate=false;
    for(const src of card.parts.discs){
      const binding=card.finish.bindings.find(item=>item.mesh===src);
      if(!binding)continue;
      matrix.multiplyMatrices(inverse,src.matrixWorld);
      bounds.union(box.copy(src.geometry.boundingBox).applyMatrix4(matrix));
      const mesh=new T.Mesh(src.geometry,clipped(binding.gallery,src===card.parts.discBack));
      mesh.matrixAutoUpdate=false;
      mesh.matrix.copy(matrix);
      disc.add(mesh);
    }
    const hub=bounds.getCenter(V()), size=bounds.getSize(V());
    for(const mesh of disc.children)mesh.matrix.setPosition(V().setFromMatrixPosition(mesh.matrix).sub(hub));
    return {disc,hub,radius:.5*Math.max(size.x,size.z),thickness:size.y};
  });

  const viewStart=V(), viewRotation=new T.Quaternion(), viewBasis=new T.Matrix4(), invViewBasis=new T.Matrix4();
  const cameraEnd=V(), gaze=V(), desiredRotation=new T.Quaternion(), look=new T.Matrix4();
  const galleryStart=pose(), worldStart=pose(), rotation=new T.Quaternion(), bank=new T.Quaternion(), spin=new T.Quaternion();
  const flipAxis=V(), discNormal=V().set(0,1,0), axisSide=V(), axisUp=V(), outward=V();
  const mouth=V(), approach=V(), inner=V(), controlA=V(), controlB=V(), position=V();
  const galleryEyeToWorld=new T.Matrix4(), correction=new T.Matrix4(), resize=new T.Matrix4();
  const sample=V(), uniformScale=V(), slotRotation=new T.Quaternion();
  const galleryLight=V(), galleryAim=V(), closeLight=V();
  let active=null, scale=1, fittedRadius=0, slotWidth=0, projectionScale=1;
  let inWorld=false, discVisible=false;
  function begin(card) {
    active=models[card.index];
    lens.updateMatrixWorld();
    camera.updateMatrixWorld();
    viewStart.copy(camera.position);
    viewRotation.copy(camera.quaternion);
    viewBasis.makeRotationFromQuaternion(viewRotation);
    invViewBasis.copy(viewBasis).transpose();
    projectionScale=0;

    matrix.makeTranslation(active.hub.x,active.hub.y,active.hub.z).premultiply(card.parts.core.matrixWorld);
    matrix.decompose(galleryStart.position,galleryStart.rotation,galleryStart.scale);
    galleryEyeToWorld.multiplyMatrices(camera.matrixWorld,lens.matrixWorldInverse);
    galleryLight.copy(key.position).applyMatrix4(galleryEyeToWorld);
    galleryAim.copy(key.target.position).applyMatrix4(galleryEyeToWorld);
    lens.getWorldQuaternion(bank).invert();
    worldStart.rotation.copy(viewRotation).multiply(bank).multiply(galleryStart.rotation);
    worldStart.scale.copy(galleryStart.scale);
    flipAxis.set(.78,.59,-.13).normalize().applyQuaternion(bank.copy(galleryStart.rotation).invert());

    slot.mesh.updateWorldMatrix(true,false);
    const fixture=slot.mesh.matrixWorld;
    mouth.copy(slot.center).applyMatrix4(fixture);
    axisSide.set(1,0,0).transformDirection(fixture);
    axisUp.set(0,1,0).transformDirection(fixture);
    outward.set(0,0,-1).transformDirection(fixture);
    slotRotation.setFromRotationMatrix(matrix.makeBasis(axisSide,axisUp,sample.copy(outward).negate()));
    slotWidth=slot.width*sample.setFromMatrixColumn(fixture,0).length();
    const slotHeight=slot.height*sample.setFromMatrixColumn(fixture,1).length();
    scale=Math.min(.95*slotWidth/(2*active.radius),.72*slotHeight/active.thickness);
    fittedRadius=scale*active.radius;
    approach.copy(mouth).addScaledVector(outward,fittedRadius+.025);
    inner.copy(mouth).addScaledVector(outward,-fittedRadius-.04);
    controlB.copy(approach).addScaledVector(outward,1.25);
    closeLight.copy(mouth).addScaledVector(outward,2.2).addScaledVector(axisUp,2.4).addScaledVector(axisSide,.65);
    gallery.add(active.disc);
    setTime(0);
  }

  function setRotation(base,alignment,time) {
    const turn=T.MathUtils.clamp((time-.58)/(.84),0,1);
    const c=Math.cos(Math.PI*turn);
    // The original turn eases through the back face without ever stopping there.
    const rolled=(.14*(1-c)+(.86/3)*(1-c*c*c))/(2*(.14+.86/3));
    const tilt=reduced.matches?0:2*Math.PI*rolled;
    const revolutions=reduced.matches?0:.64*rolled+.36*ease(turn)+.18*phase(time,1.38,intakeEnd);
    rotation.copy(base).slerp(slotRotation,alignment)
      .multiply(bank.setFromAxisAngle(flipAxis,tilt))
      .multiply(spin.setFromAxisAngle(discNormal,-2*Math.PI*revolutions));
  }
  function applyCamera(time) {
    const travel=phase(time,flightStart,insertionEnd);
    const tanHalf=Math.tan(T.MathUtils.degToRad(camera.fov/2))/camera.zoom;
    const distance=Math.max(1.63,slotWidth*1.9/(2*tanHalf*camera.aspect*.88));
    cameraEnd.copy(mouth).addScaledVector(outward,distance)
      .addScaledVector(axisUp,distance*.27).addScaledVector(axisSide,-distance*.16);
    camera.position.lerpVectors(viewStart,cameraEnd,travel);
    gaze.copy(position).lerp(mouth,phase(time,1.14,1.85)).addScaledVector(axisUp,.07*travel);
    desiredRotation.setFromRotationMatrix(look.lookAt(camera.position,gaze,camera.up));
    camera.quaternion.slerpQuaternions(viewRotation,desiredRotation,phase(time,flightStart,1.44));
    camera.updateMatrixWorld();
  }

  function setTime(time) {
    const focalRatio=lens.projectionMatrix.elements[5]/camera.projectionMatrix.elements[5];
    if(focalRatio!==projectionScale){
      projectionScale=focalRatio;
      worldStart.position.copy(galleryStart.position).applyMatrix4(lens.matrixWorldInverse);
      worldStart.position.x*=focalRatio;
      worldStart.position.y*=focalRatio;
      worldStart.position.applyMatrix4(viewBasis).add(viewStart);
      controlA.copy(worldStart.position).lerp(approach,.29).addScaledVector(axisUp,.95);
    }
    const mesh=active.disc;
    inWorld=time>=flightStart;
    discVisible=time<intakeEnd;
    mesh.visible=discVisible;
    const parent=inWorld?world:gallery;
    if(mesh.parent!==parent)parent.add(mesh);
    if(!inWorld){
      plane.value.set(0,0,0,1);
      setRotation(galleryStart.rotation,0,time);
      mesh.matrix.compose(galleryStart.position,rotation,galleryStart.scale);
      mesh.matrixWorldNeedsUpdate=true;
      return;
    }
    if(time<alignedAt){
      const t=phase(time,flightStart,alignedAt), u=1-t;
      position.copy(worldStart.position).multiplyScalar(u*u*u)
        .addScaledVector(controlA,3*u*u*t).addScaledVector(controlB,3*u*t*t)
        .addScaledVector(approach,t*t*t);
    }else{
      position.lerpVectors(approach,inner,phase(time,alignedAt,intakeEnd));
    }
    const alignment=phase(time,1.02,alignedAt);
    setRotation(worldStart.rotation,alignment,time);
    uniformScale.copy(worldStart.scale).lerp(sample.setScalar(scale),phase(time,flightStart,1.81));
    mesh.matrix.compose(V0,rotation,uniformScale);
    // Match the gallery's projected footprint on the first world-rendered frame.
    const spread=T.MathUtils.lerp(projectionScale,1,phase(time,flightStart,1.11));
    correction.copy(viewBasis).multiply(resize.makeScale(spread,spread,1)).multiply(invViewBasis);
    mesh.matrix.premultiply(correction).setPosition(position);
    mesh.matrixWorldNeedsUpdate=true;

    if(time>=alignedAt)plane.value.set(outward.x,outward.y,outward.z,-outward.dot(mouth));
    else plane.value.set(0,0,0,1);
    const lit=phase(time,flightStart,1.58);
    light.position.copy(galleryLight).lerp(closeLight,lit);
    light.target.position.copy(galleryAim).lerp(mouth,lit);
    light.intensity=T.MathUtils.lerp(key.intensity,24,lit);
    fill.intensity=T.MathUtils.lerp(ambient.intensity,.46,lit);
    world.environmentIntensity=T.MathUtils.lerp(gallery.environmentIntensity,.32,lit);
    applyCamera(time);
  }
  const V0=V();
  function restore() {
    active.disc.removeFromParent();
    active=null;
    inWorld=discVisible=false;
  }
  function warmSamples() {
    const group=new T.Group();
    for(const source of models[0].disc.children){
      const sampleMesh=new T.Mesh(source.geometry,source.material);
      sampleMesh.frustumCulled=false;
      group.add(sampleMesh);
    }
    return group;
  }
  return {begin,setTime,restore,warmSamples,world,
    get worldVisible(){return inWorld && discVisible;},
    render(renderer){renderer.render(world,camera);}};
}

export const DISC_COPY=[
  { title:'嫦娥 · 金秋追月', sub1:'围绕嫦娥展开的中秋角色活动，涵盖主界面、召唤与兑换。', sub2:'月夜深蓝配国风纹样，用暖金高亮自然托出奖励与操作。',
    tl1:'DISC 01 // MC-001', tl2:'MOON CHASER · EVENT UI', br1:'VISUAL DIRECTION · HUD', br2:'CLICK DISC TO LAUNCH ↗',
    m1:'01 / 05 · 中秋角色活动界面', m2:'滚动或滑动切换光盘 · 点击光盘打开' },
  { title:'猪猪消除战', sub1:'以“小猪全球冒险”为主题的 3D 立体三消休闲全套界面。', sub2:'圆润玩具质感配明亮轻快 UI，热闹画面里一眼看清目标。',
    tl1:'DISC 02 // MP-002', tl2:'MATCH PIGGY · 3D MATCH', br1:'GAME UI · CASUAL HUD', br2:'CLICK DISC TO LAUNCH ↗',
    m1:'02 / 05 · 3D 休闲三消界面', m2:'滚动或滑动切换光盘 · 点击光盘打开' },
  { title:'钻石充值', sub1:'夏日棋牌商业化活动，串联周周卡、甜心好礼与翻牌玩法。', sub2:'避开红金厚重感，用清透冰蓝和票券排版让档位清爽好懂。',
    tl1:'DISC 03 // DT-003', tl2:'DIAMOND TOP-UP · UI', br1:'MONETIZATION · MOTION', br2:'CLICK DISC TO LAUNCH ↗',
    m1:'03 / 05 · 夏日商业化活动界面', m2:'滚动或滑动切换光盘 · 点击光盘打开' },
  { title:'商业化活动设计', sub1:'涵盖日常促销、开局礼包与限时抢购的 6 套商业化弹窗。', sub2:'共用宝箱档位结构，切换电音、国潮与波普画风保持新鲜。',
    tl1:'DISC 04 // EO-004', tl2:'EVENTS & OFFERS · UI', br1:'LIVE-OPS · PACKAGING', br2:'CLICK DISC TO LAUNCH ↗',
    m1:'04 / 05 · 商业化促销弹窗合集', m2:'滚动或滑动切换光盘 · 点击光盘打开' },
  { title:'每日充值', sub1:'面向日常留存的星月累充抽奖，含星辰与月光双阶藏宝阁。', sub2:'用星云弧阵替代生硬方格转盘，赋予每日充值轻盈仪式感。',
    tl1:'DISC 05 // DT-005', tl2:'DAILY TOP-UP · VAULT', br1:'DAILY LOOP · UX FLOW', br2:'CLICK DISC TO LAUNCH ↗',
    m1:'05 / 05 · 星月每日充值界面', m2:'滚动或滑动切换光盘 · 点击光盘打开' }
];

export function createDiscShowcase({renderer,preparePrograms,camera,organizer,rig,paper,environment,xrayShell,xrayBack,pulseRange,onPulse,beamUV,beamWidth,stage,canvas,hud,slot,onSeat,onMode,onRestore,onInsertStart=()=>{},onProject}) {
  queueOutlines(rig,paper);
  const {albums,slots,body}=organizer, scene=new T.Scene();
  const lens=new T.PerspectiveCamera(DISC_GALLERY_FOV,1,camera.near,camera.far);
  scene.environment=environment;
  const ambient=new T.HemisphereLight(0xd8d8d8,0x404040,.18);
  const key=new T.SpotLight(0xffffff,1,0,.52,.70,2);
  scene.add(ambient,key,key.target);
  key.target.position.set(0,0,-frontDepth);

  key.intensity=58*discDiameter*discDiameter;
  const ray=new T.Raycaster(), ndc=new T.Vector2(), pointer=new T.Vector2();
  const matrix=new T.Matrix4(), inverse=new T.Matrix4(), temp=V(), ea=new T.Euler();
  const localRay=new T.Ray(), hit=V();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const repeatCoverage={value:0};
  const cards=albums.map((album,index)=>{
    const parts=album.userData.caseParts,bounds=new T.Box3(),part=new T.Box3(),shape=new T.Box3();
    const sleeveBox=new T.Box3(),insertBox=new T.Box3();
    album.updateWorldMatrix(true,true);
    inverse.copy(album.matrixWorld).invert();
    album.traverseVisible(o=>{
      if(!o.isMesh)return;
      if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
      matrix.multiplyMatrices(inverse,o.matrixWorld);
      part.copy(o.geometry.boundingBox).applyMatrix4(matrix);shape.union(part);
      let parent=o;
      while(parent!==album && parent!==parts.core)parent=parent.parent;
      (parent===parts.core?insertBox:sleeveBox).union(part);
      if(parts.discs.includes(o))bounds.union(part);
    });
    const size=bounds.getSize(V());
    // Local +Y is the printed face, +Z points down the upright cover.
    const anchorTL=V().set(
      T.MathUtils.lerp(shape.min.x,shape.max.x,.25),shape.max.y,
      T.MathUtils.lerp(shape.min.z,shape.max.z,.24));
    const anchorBR=V().set(
      T.MathUtils.lerp(shape.min.x,shape.max.x,.66),shape.max.y,
      T.MathUtils.lerp(shape.min.z,shape.max.z,.97));
    const anchorLeft=V().set(shape.min.x,shape.max.y,(shape.min.z+shape.max.z)*.5);
    const anchorRight=V().set(shape.max.x,shape.max.y,(shape.min.z+shape.max.z)*.5);
    const center=sleeveBox.getCenter(V());
    // Cache each box separately: only the insert moves during hover.
    const corners=[sleeveBox,insertBox].flatMap(box=>Array.from({length:8},(_,i)=>
      V().set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z).sub(center)));
    return {album,index,parts,shape,anchorTL,anchorBR,anchorLeft,anchorRight,corners,boxCenter:shape.getCenter(V()),halfSize:shape.getSize(V()).multiplyScalar(.5),
      sleeveSize:sleeveBox.getSize(V()),
      slot:0,angle:0,lift:0,finish:makeGalleryFinish(album,repeatCoverage),center,diameter:Math.max(size.x,size.z),
      saved:new T.Matrix4(),home:pose(),clearOfTray:pose(),start:pose(),current:pose(),target:pose(),
      slide:0,coreX:parts.core.position.x,sortZ:0};
  });
  const reference=cards[0], displayScale=discDiameter/reference.diameter;
  const spineThickness=reference.sleeveSize.y*displayScale;
  const coverWidth=reference.sleeveSize.x*displayScale;
  const gap=.13*coverWidth, arcStep=coverWidth+gap;
  const beamFeather=1.8*spineThickness;
  const halfFovTan=Math.tan(T.MathUtils.degToRad(DISC_GALLERY_FOV/2));
  const frontPlane=frontDepth-spineThickness/2;
  const gallerySize=.88;
  const heightZoom=gallerySize*.70*2*frontPlane*halfFovTan/(reference.sleeveSize.z*displayScale);
  const widthZoom=gallerySize*.76*2*frontPlane*halfFovTan/(reference.sleeveSize.x*displayScale);
  let radius=baseRadius,slotAngle=arcStep/radius;
  let scan,mode='home',progress=0,entry=0,elapsed=0,selected=0,target=0,offset=0,hover=null,wobbleAt=0;
  let insertion=null, scanProgress=0, scannerVisibility=1, waveEdges=false;
  const chrome=hud.querySelector('[data-gallery-chrome]');
  let pointerPresent=false, lastPick=0, wheel=0,lastWheel=0, previousFocus=null;
  const arc=cards.slice();
  const ordered=cards.slice(),back=hud.querySelector('[data-return]'), prev=hud.querySelector('[data-prev]'),next=hud.querySelector('[data-next]');
  const heroTitle=hud.querySelector('[data-hero-title]'), heroSub1=hud.querySelector('[data-hero-sub1]'), heroSub2=hud.querySelector('[data-hero-sub2]');
  const meta1=hud.querySelector('[data-meta-1]'), meta2=hud.querySelector('[data-meta-2]');
  const leaderTL=hud.querySelector('[data-leader-tl]'), pinTL=leaderTL.querySelector('[data-pin-tl]'), pathTL=leaderTL.querySelector('path');
  const leaderBR=hud.querySelector('[data-leader-br]'), pinBR=leaderBR.querySelector('[data-pin-br]'), pathBR=leaderBR.querySelector('path');
  const calloutTL=hud.querySelector('[data-callout-tl]'), tl1=hud.querySelector('[data-tl-1]'), tl2=hud.querySelector('[data-tl-2]');
  const calloutBR=hud.querySelector('[data-callout-br]'), br1=hud.querySelector('[data-br-1]'), br2=hud.querySelector('[data-br-2]');
  let mouseNormX=0, mouseNormY=0, mouseSwayX=0, mouseSwayY=0;
  const up=V(),axis=new T.Vector3(0,1,0),tilt=new T.Quaternion();
  function prepare(){if(!scan)scan=buildScan(rig,albums,paper);}
  // Use spare frames while the loader is still visible. A moving pointer
  // must never starve the first gallery frame. Only one task per frame.
  const pendingWarmups=[];
  function warmStep(){
    const a4=paper?.phase;
    const busy=document.hidden || (mode==='home' && (a4==='in' || (a4==='waiting' && paper.age>1.35)));
    if(!busy){
      try{pendingWarmups.shift()();}
      catch(error){console.warn('Skipped an optional disc warm-up',error);}
    }
    if(pendingWarmups.length)requestAnimationFrame(warmStep);
    else pendingFrame=false;
  }
  let pendingFrame=false;
  function whenIdle(task){
    pendingWarmups.push(task);
    if(!pendingFrame){pendingFrame=true;requestAnimationFrame(warmStep);}
  }
  // Capture the steady-state variants before the opening swaps in its
  // temporary construction shaders. Neither pass edits the displayed rig.
  let warming=false;
  function prewarm(){
    if(warming || mode!=='home')return;
    warming=true;
    prepare();
    whenIdle(warmGallery);
  }
  function enqueue(task){
    return new Promise((resolve,reject)=>whenIdle(()=>{
      try{resolve(task());}catch(error){reject(error);}
    }));
  }
  // Each group is an offscreen sample, never a displayed album. Shallow
  // mesh copies retain the exact geometry and materials for the trial draw.
  function compileBatches(group,view,lighting){
    const jobs=[];
    for(let first=0;first<group.children.length;first+=4){
      const batch=new T.Group();
      for(const mesh of group.children.slice(first,first+4))batch.add(mesh.clone(false));
      jobs.push(enqueue(()=>preparePrograms(batch,view,lighting)));
    }
    return Promise.all(jobs);
  }
  async function warmGallery(){
    if(mode!=='home')return;
    await new Promise(resolve => {
      function pump() {
        if (mode !== 'home' || scan.stepEdges(3)) { resolve(); return; }
        whenIdle(pump);
      }
      pump();
    });
    if(mode!=='home')return;
    const group=new T.Group();
    group.position.z=-5;
    for(const {mesh,gallery} of cards[0].finish.bindings){
      const sample=new T.Mesh(mesh.geometry,gallery);
      sample.frustumCulled=false;
      group.add(sample);
      const instance=new T.InstancedMesh(mesh.geometry,gallery,1);
      instance.setMatrixAt(0,matrix.identity());group.add(instance);
    }
    const release=()=>{for(const sample of group.children)if(sample.isInstancedMesh)sample.dispose();};
    // Rendering the outline alone leaves the solid cutaway programs cold.
    // Draw shallow copies under the same lights as the rig. Never swap
    // materials on the visible model or advance the actual gallery clock.
    const lightScene=new T.Scene(), home=rig.parent;
    lightScene.environment=home.environment;
    lightScene.environmentIntensity=home.environmentIntensity;
    home.traverseVisible(node=>{if(node.isLight)lightScene.add(node.clone(false));});
    const preview=new T.WebGLRenderTarget(4,4,{colorSpace:renderer.outputColorSpace});
    preview.isXRRenderTarget=true;
    function drawCut(batch){
      if(mode!=='home')return;
      for(const item of batch.children)item.frustumCulled=false;
      lightScene.add(batch);
      const previous=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(preview);
        renderer.clear();
        renderer.render(lightScene,camera);
      }finally{
        renderer.setRenderTarget(previous);
        lightScene.remove(batch);
      }
    }
    try {
      const scanReady=scan.warm(preparePrograms,camera,enqueue,drawCut);
      const albumReady=compileBatches(group,lens,scene);
      // The case uses a solid wireframe mesh in the scanner, unlike the
      // line segments around the sleeves on the home screen.
      const scanner=new T.Scene();
      const backSample=new T.Mesh(group.children[0].geometry,xrayBack);
      backSample.frustumCulled=false;
      scanner.add(backSample);
      const scannerReady=enqueue(()=>preparePrograms(scanner,lens));
      await Promise.all([scanReady,albumReady,scannerReady]);
      if(mode==='home'){
        const previous=renderer.getRenderTarget();
        try{
          renderer.setRenderTarget(preview);
          renderer.clear();
          renderer.render(scanner,lens);
        }finally{renderer.setRenderTarget(previous);}
      }
    }catch(error){
      release();console.warn('Gallery warm-up skipped',error);return;
    }finally{
      preview.dispose();
      whenIdle(warmInsertion);
    }
    // Metal can defer vertex-buffer upload and pipeline creation until an actual draw.
    // Exercise the scan and one representative case in a tiny display-format target.
    whenIdle(() => {
      if(mode!=='home'){
        release();
        return;
      }
      const target=new T.WebGLRenderTarget(4,4,{colorSpace:renderer.outputColorSpace});
      target.isXRRenderTarget=true;
      const prior=renderer.getRenderTarget();
      scene.add(group);
      try {
        renderer.setRenderTarget(target);renderer.clear();scan.capture();scan.setProgress(.5);scan.render(renderer,camera);
        renderer.clear();renderer.render(scene,lens);
      } finally {
        renderer.setRenderTarget(prior);scene.remove(group);target.dispose();
        release();
      }
    });
  }
  const projected=V(), projectedL=V(), projectedR=V();
  let labelIndex=-1, reveal=0, prevPathTL='', prevPathBR='';

  function applyDiscCopy(idx){
    const c=DISC_COPY[idx]??DISC_COPY[0];
    heroTitle.textContent=c.title;
    heroSub1.textContent=c.sub1;
    heroSub2.textContent=c.sub2;
    tl1.dataset.label=c.tl1; tl2.dataset.label=c.tl2;
    br1.dataset.label=c.br1; br2.dataset.label=c.br2;
    tl1.textContent=''; tl2.textContent='';
    br1.textContent=''; br2.textContent='';
    meta1.textContent=c.m1; meta2.textContent=c.m2;
  }

  function updateLabel(dt){
    const ready=mode==='gallery' && Math.abs(offset-target)<.045;
    const show=ready && labelIndex===selected;
    const previous=reveal;
    reveal=T.MathUtils.clamp(reveal+(show?dt/.34:-dt/.16),0,1);
    if(reveal===0 && ready && labelIndex!==selected){
      labelIndex=selected;
      applyDiscCopy(selected);
    }
    const t=ease(reveal);
    if(reveal!==previous){
      leaderTL.style.opacity=t;
      leaderBR.style.opacity=t;
      const textOp=ease((reveal-.38)/.62);
      calloutTL.style.opacity=textOp;
      calloutBR.style.opacity=textOp;
      pinTL.setAttribute('transform',`scale(${t})`);
      pinBR.setAttribute('transform',`scale(${t})`);
      pathTL.style.strokeDashoffset=1-t;
      pathBR.style.strokeDashoffset=1-t;
    }
    const activeCard=cards[labelIndex>=0?labelIndex:selected];
    if(!activeCard)return;
    const w=innerWidth,h=innerHeight;
    // Position left/right 3-dot pixel chevrons cleanly on both flanks of the hero disc
    projectedL.copy(activeCard.anchorLeft).applyMatrix4(activeCard.album.matrixWorld).project(lens);
    projectedR.copy(activeCard.anchorRight).applyMatrix4(activeCard.album.matrixWorld).project(lens);
    const lx=Math.max(28,(projectedL.x+1)*w*.5-30);
    const rx=Math.min(w-28,(projectedR.x+1)*w*.5+30);
    const cy=(1-(projectedL.y+projectedR.y)*.5)*h*.5;
    prev.style.transform=`translate3d(${lx.toFixed(1)}px,${(cy-h*.5).toFixed(1)}px,0)`;
    next.style.transform=`translate3d(${rx.toFixed(1)}px,${(cy-h*.5).toFixed(1)}px,0)`;

    if(!t || labelIndex<0)return;
    // 1. Top-Left 45-deg callout (sways in 1:1 lockstep with hero disc)
    projected.copy(activeCard.anchorTL).applyMatrix4(activeCard.album.matrixWorld).project(lens);
    const x1=(projected.x+1)*w*.5, y1=(1-projected.y)*h*.5;
    const riseTL=Math.max(22,Math.min(44,h*.052));
    const runTL=Math.max(108,Math.min(182,w*.125));
    leaderTL.setAttribute('transform',`translate(${x1.toFixed(2)} ${y1.toFixed(2)})`);
    const dTL=`M0 0 l${(-riseTL).toFixed(1)} ${(-riseTL).toFixed(1)} h${(-runTL).toFixed(1)}`;
    if(prevPathTL!==dTL){pathTL.setAttribute('d',dTL);prevPathTL=dTL;}
    calloutTL.style.transform=`translate3d(${Math.max(12,x1-riseTL-runTL).toFixed(1)}px,${(y1-riseTL-38).toFixed(1)}px,0)`;

    // 2. Bottom-Right 45-deg callout (extended downward for cleaner separation below disc frame)
    projected.copy(activeCard.anchorBR).applyMatrix4(activeCard.album.matrixWorld).project(lens);
    const x2=(projected.x+1)*w*.5, y2=(1-projected.y)*h*.5;
    const dropBR=Math.max(46,Math.min(76,h*.092));
    const runBR=Math.max(128,Math.min(208,w*.142));
    leaderBR.setAttribute('transform',`translate(${x2.toFixed(2)} ${y2.toFixed(2)})`);
    const dBR=`M0 0 l${dropBR.toFixed(1)} ${dropBR.toFixed(1)} h${runBR.toFixed(1)}`;
    if(prevPathBR!==dBR){pathBR.setAttribute('d',dBR);prevPathBR=dBR;}
    calloutBR.style.transform=`translate3d(${Math.min(w-184,x2+dropBR+6).toFixed(1)}px,${(y2+dropBR-38).toFixed(1)}px,0)`;
  }
  function go(delta){
    if(mode!=='gallery'||!delta)return;
    target+=delta;selected=wrapIndex(target);applyDiscCopy(selected);hover=null;lastWheel=performance.now();
  }
  function select(index){
    if (Number.isInteger(index) && index >= 0 && index < cards.length) go(galleryDistance(index-selected));
  }
  function open(index){
    if(mode!=='home'||index<0||index>=cards.length)return false;
    prepare();previousFocus=document.activeElement;
    mode='entering';progress=0;offset=target=selected=index;
    applyDiscCopy(index);
    labelIndex=-1;reveal=0;leaderTL.style.opacity=leaderBR.style.opacity=calloutTL.style.opacity=calloutBR.style.opacity=0;
    elapsed=0;lastPick=0;hover=null;pointerPresent=false;armed=false;wheel=0;
    rig.updateWorldMatrix(true,true);camera.updateMatrixWorld();scan.enter();
    up.set(0,1,0).transformDirection(body.matrixWorld).transformDirection(camera.matrixWorldInverse);
    const trayScale=temp.setFromMatrixColumn(body.matrixWorld,1).length();
    const rimY=organizer.base.geometry.boundingBox.max.y;
    for(const c of cards){
      const a=c.album,slot=slots[c.index];
      c.homeVisible=a.visible;
      c.saved.copy(a.matrix);matrix.multiplyMatrices(camera.matrixWorldInverse,a.matrixWorld);
      matrix.decompose(c.start.position,c.start.rotation,c.start.scale);
      copyPose(c.current,c.start);
      a.position.y=slot.restY; a.updateMatrix();
      matrix.multiplyMatrices(body.matrixWorld,a.matrix).premultiply(camera.matrixWorldInverse);
      matrix.decompose(c.home.position,c.home.rotation,c.home.scale);
      copyPose(c.clearOfTray,c.home);
      c.clearOfTray.position.addScaledVector(up,(rimY-slot.restBox.min.y+.025)*trayScale);
      for(const binding of c.finish.bindings)binding.mesh.material=binding.gallery;
      scene.add(a);a.matrixAutoUpdate=false;c.slide=0;
    }
    hud.hidden=false;hud.inert=false;stage.classList.add('disc-mode');
    onMode(true);back.focus({preventScroll:true});return true;
  }
  function close(){
    if(mode==='inserting'||mode==='inserted'){
      insertion.changedAt=performance.now();
      mode='returningToGallery';
      return;
    }
    if(mode!=='gallery'&&mode!=='entering')return;
    mode='returning';entry=Math.max(progress,.001);hover=null;pointerPresent=false;
    for(const c of cards){
      copyPose(c.start,c.current);
    }
  }
  function finish(){
    for(const c of cards){
      for(const binding of c.finish.bindings)binding.mesh.material=binding.home;
      const a=c.album; body.add(a);a.visible=c.homeVisible;a.matrixAutoUpdate=true;
      c.saved.decompose(a.position,a.quaternion,a.scale);a.position.y=slots[c.index].restY;a.updateMatrix();
      c.parts.core.position.x=c.coreX;
    }
    scan.restore();
    for(const batch of batches)if(batch.mesh)batch.mesh.visible=false;
    mode='home';progress=0;hud.inert=true;hud.hidden=true;stage.classList.remove('disc-mode','disc-hit');
    onRestore();onMode(false,previousFocus);
  }
  // Exit the inserted state without showing the backwards flight or gallery.
  function returnHome(){
    if(mode!=='inserted')return;
    releaseInsertion();
    scanProgress=0;
    finish();
  }
  const clickHit=V(), preciseHits=[];
  function pick(x,y,outHit){
    ndc.set(2*x/innerWidth-1,1-2*y/innerHeight);ray.setFromCamera(ndc,lens);
    let nearest=Infinity,sequence=null;
    function test(card,world,position,slide){
      localRay.copy(ray.ray).applyMatrix4(inverse.copy(world).invert());
      pickBox.copy(card.shape);pickBox.max.x+=slide;
      if(!localRay.intersectBox(pickBox,hit))return;
      const d=hit.applyMatrix4(world).distanceToSquared(ray.ray.origin);
      if(d<nearest){nearest=d;sequence=position;if(outHit)outHit.copy(hit);}
    }
    for(const c of cards)test(c,c.album.matrixWorld,Math.round(offset+c.slot),c.parts.core.position.x-c.coreX);
    for(let i=0;i<repeatCount;i++){
      const r=repeats[i];if(r.visible && repeatCoverage.value>.01)test(r.card,r.world,r.sequence,0);
    }
    return sequence;
  }
  const pickBox=new T.Box3(), pressed=new T.Vector2();let armed=false;
  canvas.addEventListener('pointermove',e=>{
    if(mode!=='gallery')return;
    pointer.set(e.clientX,e.clientY);pointerPresent=e.pointerType!=='touch';
    mouseNormX=T.MathUtils.clamp((e.clientX/innerWidth)*2-1,-1,1);
    mouseNormY=T.MathUtils.clamp((e.clientY/innerHeight)*2-1,-1,1);
    if(armed && pressed.distanceTo(pointer)>=6)armed=false;
  });
  canvas.addEventListener('pointerleave',()=>{pointerPresent=false;mouseNormX=0;mouseNormY=0;hover=null;armed=false;stage.classList.remove('disc-hit');});
  canvas.addEventListener('pointercancel',()=>{armed=false;});
  canvas.addEventListener('pointerdown',e=>{
    armed=mode==='gallery'&&e.isPrimary&&e.button===0;if(armed)pressed.set(e.clientX,e.clientY);
  });
  canvas.addEventListener('pointerup',e=>{
    if(!armed||mode!=='gallery')return;
    armed=false;if(pressed.distanceTo(pointer.set(e.clientX,e.clientY))>=6)return;
    const i=pick(e.clientX,e.clientY,clickHit);
    if(i===target && Math.abs(offset-target)<.035 && slot){
      const card=cards[selected];
      preciseHits.length=0;
      const entryHit=ray.intersectObjects(card.clickMeshes,false,preciseHits)[0];
      if(entryHit){
        onPulse(e.clientX,e.clientY,entryHit.point,selected);
        beginInsertion(card,entryHit.point);
        return;
      }
    }
    onPulse(e.clientX,e.clientY,i!==null?clickHit:null,i!==null?wrapIndex(i):-1);
    if(i!==null)go(i-target);
  });
  stage.addEventListener('wheel',e=>{
    if(mode==='home')return;
    e.preventDefault();if(mode!=='gallery')return;
    const now=performance.now();if(now-lastWheel>180)wheel=0;
    lastWheel=now;const d=Math.abs(e.deltaY)>=Math.abs(e.deltaX)?e.deltaY:e.deltaX;
    wheel+=d*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
    if(Math.abs(wheel)>65){go(Math.sign(wheel));wheel=0;}
  },{passive:false});
  back.addEventListener('click',close);prev.addEventListener('click',()=>go(-1));next.addEventListener('click',()=>go(1));
  window.addEventListener('keydown',e=>{
    if(mode==='home'||e.altKey||e.metaKey||e.ctrlKey)return;
    if(e.key==='Escape'){if(!e.repeat)close();}
    else if(e.key==='ArrowLeft')go(-1);else if(e.key==='ArrowRight')go(1);else return;
    e.preventDefault();
  });
  // Orient the print normal radially in locate(). In the local tangent frame
  // the centre is upright; each flank has a different lean and breathing phase.
  function poseCover(c,slot,rotation,extent,slide,wobble=0){
    const side = ease(Math.abs(slot));
    const pitch = side * ((slot < 0 ? .032 : -.044) + c.pitchDrift);
    const roll = side * ((slot < 0 ? -.082 : .052) + c.rollDrift);
    rotation.setFromEuler(ea.set(pitch,0,roll,'YXZ')).multiply(front);
    if(wobble)rotation.premultiply(tilt.setFromAxisAngle(axis,wobble));
    extent.leftAngle=Infinity;extent.rightAngle=-Infinity;
    for(let i=0;i<c.corners.length;i++){
      temp.copy(c.corners[i]);
      if(i>=8)temp.x+=slide;
      temp.multiply(c.target.scale).applyQuaternion(rotation);
      const angle=Math.atan2(temp.x,radius+temp.z);
      extent.leftAngle=Math.min(extent.leftAngle,angle);
      extent.rightAngle=Math.max(extent.rightAngle,angle);
    }
  }
  function separation(a,b){
    return a.rightAngle-b.leftAngle+gap/radius;
  }
  function packFrontArc(){
    arc.sort((a,b)=>a.slot-b.slot);
    const right=arc.findIndex(c=>c.slot>0), left=right-1;
    const spacing=separation(arc[left],arc[right]);
    arc[left].angle=arc[left].slot*spacing;
    arc[right].angle=arc[right].slot*spacing;
    for(let i=left-1;i>=0;i--)arc[i].angle=arc[i+1].angle-separation(arc[i],arc[i+1]);
    for(let i=right+1;i<arc.length;i++)arc[i].angle=arc[i-1].angle+separation(arc[i-1],arc[i]);
  }

  // Only instance transforms are uploaded for the outer closed cases.
  // Geometry, print textures and gallery materials all come from the real albums.
  const batches=[],repeats=[],outerPose=pose(),radial=new T.Quaternion();
  let repeatCount=0,capacity=0;
  for(const c of cards){
    c.album.updateWorldMatrix(true,true);
    inverse.copy(c.album.matrixWorld).invert();
    c.clickMeshes=c.finish.bindings.map(binding=>binding.mesh).filter(mesh=>(mesh.userData.caseLayer??0)<2);
    c.batches=c.finish.bindings.map(({mesh,gallery})=>{
      const batch={source:mesh,geometry:mesh.geometry,material:gallery,layer:mesh.userData.caseLayer??0,
        local:new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),mesh:null};
      batches.push(batch);return batch;
    });
  }
  function sizeBatches(needed){
    if(needed<=capacity)return;
    capacity=needed;
    for(const b of batches){
      if(b.mesh){scene.remove(b.mesh);b.mesh.dispose();}
      const mesh=b.mesh=new T.InstancedMesh(b.geometry,b.material,capacity);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count=0;mesh.frustumCulled=false;mesh.renderOrder=5+b.layer;scene.add(mesh);
    }
  }
  function locate(out,c,angle){
    out.rotation.premultiply(radial.setFromAxisAngle(axis,angle));
    out.position.set(radius*Math.sin(angle),c.lift,-frontDepth-radius*(1-Math.cos(angle)))
      .sub(temp.copy(c.center).multiply(out.scale).applyQuaternion(out.rotation));
  }
  // Test the closed box against its side of the frustum before uploading it.
  function outsideScreen(r,sign){
    const e=r.world.elements, sx=sign*lens.projectionMatrix.elements[0];
    const x=sx*e[0]+e[2],y=sx*e[4]+e[6],z=sx*e[8]+e[10];
    const mid=r.card.boxCenter,half=r.card.halfSize;
    return x*mid.x+y*mid.y+z*mid.z+sx*e[12]+e[14]>
      Math.abs(x)*half.x+Math.abs(y)*half.y+Math.abs(z)*half.z;
  }
  function updateRepeats(limit){
    repeatCount=0;
    for(const sign of [-1,1]){
      let outside=0;
      const edge=sign<0?arc[0]:arc[arc.length-1];
      let neighbor=edge;
      for(let n=1;Math.abs(neighbor.angle)<limit;n++){
        const seq=Math.round(offset+edge.slot)+sign*n,c=cards[wrapIndex(seq)];
        const r=repeats[repeatCount]??(repeats[repeatCount]={world:new T.Matrix4()});
        r.card=c;r.sequence=seq;
        outerPose.scale.copy(c.target.scale);
        poseCover(c,seq-offset,outerPose.rotation,r,0);
        r.angle=sign<0?neighbor.angle-separation(r,neighbor):neighbor.angle+separation(neighbor,r);
        if(Math.abs(r.angle)>limit)break;
        neighbor=r;
        locate(outerPose,c,r.angle);r.world.compose(outerPose.position,outerPose.rotation,outerPose.scale);
        r.visible=!outsideScreen(r,sign);repeatCount++;
        if(!r.visible && ++outside===2)break;
      }
    }
    sizeBatches(Math.ceil(repeatCount/cards.length)+2);
    for(const b of batches)b.mesh.count=0;
    // Both sides are already in radial order. Submit far to near for the glass.
    let left=0;while(left<repeatCount && repeats[left].angle<0)left++;
    let l=left-1,r=repeatCount-1;
    while(l>=0 || r>=left){
      const item=(r<left || (l>=0 && -repeats[l].angle>repeats[r].angle))?repeats[l--]:repeats[r--];
      if(!item.visible)continue;
      for(const b of item.card.batches){
        b.mesh.setMatrixAt(b.mesh.count++,matrix.multiplyMatrices(item.world,b.local));
      }
    }
    for(const b of batches){
      b.mesh.visible=b.mesh.count>0 && repeatCoverage.value>0;
      if(b.mesh.visible)b.mesh.instanceMatrix.needsUpdate=true;
    }
  }
  const dissolve=createRadialDissolve(cards,batches,lens);
  const flight=createDiscFlight(cards,scene,lens,camera,slot,ambient,key,reduced);
  let insertionWarmed=false;
  function warmInsertion(){
    if(insertionWarmed)return;
    if(!dissolve.prepareEdges(insertion?2:4)){whenIdle(warmInsertion);return;}
    if(insertion)return;
    insertionWarmed=true;
    const samples=dissolve.warmSamples(cards[0]);
    const discSamples=flight.warmSamples();
    const warmScene=new T.Scene(), warmKey=key.clone();
    warmScene.environment=scene.environment;
    warmScene.environmentIntensity=scene.environmentIntensity;
    warmScene.add(ambient.clone(),warmKey,warmKey.target,samples);
    samples.position.z=-frontDepth;
    function disposeSamples(){
      for(const mesh of samples.children){
        if(mesh.isInstancedMesh)mesh.dispose();
        if(mesh.isLineSegments)mesh.geometry.dispose();
      }
    }
    Promise.all([compileBatches(samples,lens,scene),compileBatches(discSamples,camera,flight.world)])
      .then(()=>whenIdle(()=>{
        if(insertion){disposeSamples();return;}
        const previous=renderer.getRenderTarget();
        const target=new T.WebGLRenderTarget(4,4,{colorSpace:renderer.outputColorSpace});
        target.isXRRenderTarget=true;
        // Prepare actual vertex buffers and Metal pipelines as well as WebGL programs.
        discSamples.position.set(0,0,-frontDepth).applyMatrix4(camera.matrixWorld);
        flight.world.add(discSamples);
        try {
          renderer.setRenderTarget(target);renderer.clear();renderer.render(warmScene,lens);
          renderer.clear();renderer.render(flight.world,camera);
        } finally {
          flight.world.remove(discSamples);
          renderer.setRenderTarget(previous);target.dispose();disposeSamples();
        }
      }),disposeSamples);
  }


  function beginInsertion(card,origin){
    mode='inserting';
    insertion={card,time:0,changedAt:performance.now()};
    chrome.inert=true;
    back.focus({preventScroll:true});
    stage.classList.remove('disc-hit');
    onSeat(true);
    rig.updateWorldMatrix(true,true);
    scan.capture();
    flight.begin(card);
    dissolve.begin(origin,card);
    waveEdges=dissolve.setProgress(0);
    onInsertStart(card.index);
  }
  function updateInsertion(dt){
    const state=insertion;
    if(state.changedAt!==null){
      dt=Math.min(dt,(performance.now()-state.changedAt)/1000);
      state.changedAt=null;
    }
    if(mode==='inserting')state.time=Math.min(insertionEnd,state.time+dt);
    if(mode==='returningToGallery')state.time=Math.max(0,state.time-dt*1.52);
    const time=state.time;
    scanProgress=1-T.MathUtils.clamp((time-.10)/.85,0,1);
    scan.setProgress(scanProgress);
    waveEdges=dissolve.setProgress(T.MathUtils.clamp(time/waveEnd,0,1));
    flight.setTime(time);
    const hudVisibility=String(1-phase(time,.07,.32));
    if(hud.style.getPropertyValue('--disc-chrome-visibility')!==hudVisibility)
      hud.style.setProperty('--disc-chrome-visibility',hudVisibility);
    scannerVisibility=1-phase(time,.075,.34);
    if(mode==='inserting' && time===insertionEnd){
      mode='inserted';
      onProject(state.card.index);
    }else if(mode==='returningToGallery' && time===0){
      releaseInsertion();
      scan.capture();
      scan.setProgress(1);
      mode='gallery';
      if(!insertionWarmed)whenIdle(warmInsertion);
    }
  }
  function releaseInsertion(){
    flight.restore();
    dissolve.restore();
    onSeat(false);
    rig.updateWorldMatrix(true,true);
    hud.style.removeProperty('--disc-chrome-visibility');
    chrome.inert=false;
    scannerVisibility=1;
    waveEdges=false;
    hover=null;lastPick=0;armed=false;
    insertion=null;
  }
  function updateLens(framing) {
    const aspect=camera.aspect;
    const fov=T.MathUtils.lerp(camera.fov,DISC_GALLERY_FOV,framing);
    const zoom=T.MathUtils.lerp(camera.zoom,Math.min(heightZoom,widthZoom*aspect),framing);
    if(beamUV.z===0 || lens.aspect!==aspect || lens.fov!==fov || lens.zoom!==zoom){
      lens.aspect=aspect;lens.fov=fov;lens.zoom=zoom;lens.updateProjectionMatrix();
      // Frame the source near the upper-right edge in both portrait and landscape.
      // Keep its throw constant so resizing does not change cover exposure.
      const slope=Math.min(1.65,.88*aspect);
      const rise=2.30*discDiameter/Math.hypot(1,slope);
      key.position.set(rise*slope,rise,-frontDepth+1.32*discDiameter);
      temp.copy(key.position).project(lens);
      beamUV.x=.5+.5*temp.x;beamUV.y=.5+.5*temp.y;
      temp.copy(key.target.position).project(lens);
      beamUV.z=.5+.5*temp.x;beamUV.w=.5+.5*temp.y;
      const dx=(beamUV.x-beamUV.z)*aspect,dy=beamUV.y-beamUV.w;
      const norm=Math.hypot(dx,dy),filmScale=lens.zoom/(2*Math.tan(T.MathUtils.degToRad(fov/2))*frontPlane);
      beamWidth.value=.5*filmScale*displayScale*(reference.sleeveSize.x*Math.abs(dy)+reference.sleeveSize.z*Math.abs(dx))/norm
        +filmScale*beamFeather;
    }
  }
  function tick(dt,insertionDelta=dt) {
    if(mode==='home')return;
    if(insertion){updateLens(1);updateInsertion(insertionDelta);return;}
    elapsed+=dt;
    const step=dt/(reduced.matches ? .18 : duration);
    if(mode==='entering')progress=Math.min(1,progress+step);
    if(mode==='returning'){
      progress=Math.max(0,progress-step);if(progress===0){finish();return;}
    }
    scanProgress=progress;
    scan.setProgress(scanProgress);
    const p=ease(progress), aspect=camera.aspect;
    scene.environmentIntensity=T.MathUtils.lerp(.65,.12,p);
    ambient.intensity=T.MathUtils.lerp(1.15,.18,p);
    const framing=ease((progress-extractionEnd)/(1-extractionEnd));
    updateLens(framing);
    const horizontalTan=aspect*halfFovTan/Math.min(heightZoom,widthZoom*aspect);
    // Make even ultra-wide viewports intersect the near arc before its tangent.
    radius=Math.max(baseRadius,1.25*frontDepth*horizontalTan*(horizontalTan+Math.hypot(1,horizontalTan)));
    slotAngle=arcStep/radius;
    const farDepth=frontDepth+reference.sleeveSize.x*displayScale/2;
    const visibleAngle=Math.asin(Math.min(1,horizontalTan*(1+farDepth/radius)/Math.hypot(1,horizontalTan)))-Math.atan(horizontalTan);
    const reel=1-Math.exp(-dt*8);
    if(mode!=='returning'){
      offset+=reduced.matches?target-offset:T.MathUtils.clamp((target-offset)*reel,-5*dt,5*dt);
    }
    if(Math.abs(target-offset)<.0001)offset=target;
    if(mode==='gallery' && pointerPresent && performance.now()-lastWheel>180 && Math.abs(offset-target)<.06 && elapsed-lastPick>.05){
      const found=pick(pointer.x,pointer.y);if(found!==hover){hover=found;wobbleAt=elapsed;}
      lastPick=elapsed;
    }
    stage.classList.toggle('disc-hit',mode==='gallery'&&hover!==null);
    const swayLerp=1-Math.exp(-5.5*dt);
    const swayGate=mode==='gallery'&&!reduced.matches?1:0;
    mouseSwayX+=(mouseNormX*swayGate-mouseSwayX)*swayLerp;
    mouseSwayY+=(mouseNormY*swayGate-mouseSwayY)*swayLerp;
    for(const c of cards){
      const end=c.target;
      const slot=c.slot=galleryDistance(c.index-offset);
      const side=ease(Math.abs(slot));
      const active=mode==='gallery' && hover===target && c.index===selected && Math.abs(offset-target)<.045;
      c.slide=T.MathUtils.clamp(c.slide+(active?dt/.55:-dt/.24),0,1);
      c.parts.core.position.x=c.coreX+.33*ease(c.slide);
      c.finish.shade.value=p*T.MathUtils.smoothstep(Math.abs(slot),0,1.2);

      const phase=elapsed*2*Math.PI/(3.8+.18*c.index)+.83*c.index;
      const motion=reduced.matches?0:1, individual=Math.sin(2.4*c.index+.3);
      const swayW=1-.32*side;
      c.pitchDrift=.008*individual+.013*motion*Math.sin(phase+.7)-mouseSwayY*.095*swayW;
      c.rollDrift=-.012*individual+.016*motion*Math.sin(phase-.4)-mouseSwayX*.042*swayW;
      c.lift=.026*motion*Math.sin(phase)*(.4+.6*side)-mouseSwayY*.032*swayW;
      end.scale.setScalar(discDiameter/c.diameter);
      const wobble=(active?hoverWobble(elapsed-wobbleAt,reduced.matches):0)+mouseSwayX*.115*swayW;
      poseCover(c,slot,end.rotation,c,c.parts.core.position.x-c.coreX,wobble);
    }
    packFrontArc();
    repeatCoverage.value=ease((progress-.65)/.35);
    updateRepeats(visibleAngle+2*slotAngle);
    for(const c of cards){
      const a=c.album,end=c.target;
      a.visible=true;
      locate(end,c,c.angle);
      // Stay on the slot axis until the entire sleeve clears the highest rim.
      if(mode==='returning'){
        if(entry<=extractionEnd){
          mixPose(c.current,c.start,c.home,ease(1-progress/entry));
        }else if(progress<=extractionEnd){
          mixPose(c.current,c.home,c.clearOfTray,ease(progress/extractionEnd));
        }else{
          const t=ease((entry-progress)/(entry-extractionEnd));
          mixPose(c.current,c.start,c.clearOfTray,t);
          c.current.position.addScaledVector(up,.85*entry*Math.sin(Math.PI*t));
        }
      }else if(progress<=extractionEnd){
        mixPose(c.current,c.start,c.clearOfTray,ease(progress/extractionEnd));
      }else{
        const t=ease((progress-extractionEnd)/(1-extractionEnd));
        mixPose(c.current,c.clearOfTray,end,t);
        c.current.position.addScaledVector(up,1.05*Math.sin(Math.PI*t));
      }
      a.matrix.compose(c.current.position,c.current.rotation,c.current.scale);
      a.matrixWorldNeedsUpdate=true;
      c.sortZ=temp.copy(c.center).applyMatrix4(a.matrix).z;
    }
    ordered.sort((a,b)=>a.sortZ-b.sortZ);
    ordered.forEach((c,i)=>{for(const mesh of c.album.userData.transparentMeshes)mesh.renderOrder=20+5*i+(mesh.userData.caseLayer??0);});
    scene.updateMatrixWorld(true);
    if(mode==='entering'&&progress===1)mode='gallery';
    updateLabel(dt);
  }
  // The X-ray uses the same camera space as the colour pass. The sleeve is
  // rigid, but the disc and printed insert have independent, live matrices.
  const xScene=new T.Scene(),proxyPool=[],projectedMatrix=new T.Matrix4();
  // Test each oriented sleeve/insert, including its tilted silhouette at the
  // frame corners. The two boxes can separate horizontally when pulled out.
  const xy=new Float64Array(16);
  function boxHitsFrame(rect,c,first,slide){
    const right=rect.left+rect.width,bottom=rect.top+rect.height;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for(let i=0;i<8;i++){
      temp.copy(c.corners[first+i]).add(c.center);
      temp.x+=slide;temp.applyMatrix4(projectedMatrix);
      const x=xy[2*i]=(temp.x+1)*innerWidth*.5,y=xy[2*i+1]=(1-temp.y)*innerHeight*.5;
      if(x>=rect.left && x<=right && y>=rect.top && y<=bottom)return true;
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    }
    if(r<rect.left || l>right || b<rect.top || t>bottom)return false;
    for(let i=0;i<8;i++)for(let bit=1;bit<=4;bit*=2){
      if(i&bit)continue;
      const j=i|bit, nx=xy[2*j+1]-xy[2*i+1],ny=xy[2*i]-xy[2*j];
      let lo=Infinity,hi=-Infinity;
      for(let k=0;k<8;k++){
        const v=nx*xy[2*k]+ny*xy[2*k+1];lo=Math.min(lo,v);hi=Math.max(hi,v);
      }
      const a=nx*rect.left+ny*rect.top,dx=nx*rect.width,dy=ny*rect.height;
      if(hi<a+Math.min(0,dx)+Math.min(0,dy) || lo>a+Math.max(0,dx)+Math.max(0,dy))return false;
    }
    return true;
  }
  function renderDiscXRay(rect,drawScissor){
    let usedProxies=0;
    let minY=Infinity,maxY=-Infinity;
    function visit(c,world,live){
      projectedMatrix.multiplyMatrices(lens.projectionMatrix,world);
      const slide=live?c.parts.core.position.x-c.coreX:0;
      if(!boxHitsFrame(rect,c,0,0) && !boxHitsFrame(rect,c,8,slide))return;
      const e=world.elements;
      for(let i=0;i<c.corners.length;i++){
        temp.copy(c.corners[i]).add(c.center);
        const y=e[1]*(temp.x+(i>=8?slide:0))+e[5]*temp.y+e[9]*temp.z+e[13];
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
      for(const batch of c.batches){
        if(batch.layer>0 || (live && !batch.source.visible))continue; // omit coincident overlays and consumed surfaces
        let pair=proxyPool[usedProxies++];
        if(!pair){
          pair=[new T.Mesh(batch.geometry,xrayShell),new T.Mesh(batch.geometry,xrayBack)];
          pair.forEach((m,i)=>{m.matrixAutoUpdate=false;m.renderOrder=i+1;xScene.add(m);});
          proxyPool.push(pair);
        }
        if(live)matrix.copy(batch.source.matrixWorld);
        else matrix.multiplyMatrices(world,batch.local);
        for(const mesh of pair){
          mesh.visible=true;mesh.geometry=batch.geometry;mesh.matrix.copy(matrix);mesh.matrixWorldNeedsUpdate=true;
        }
      }
    }
    for(const c of cards)visit(c,c.album.matrixWorld,true);
    if(repeatCoverage.value>.01)for(let i=0;i<repeatCount;i++){
      const r=repeats[i];if(r.visible)visit(r.card,r.world,false);
    }
    if(!usedProxies)return;
    for(let i=usedProxies;i<proxyPool.length;i++)for(const mesh of proxyPool[i])mesh.visible=false;
    pulseRange.set(maxY,minY);
    drawScissor(xScene,lens);
  }
  return {open,close,returnHome,select,tick,prewarm, get active(){return mode!=='home';},get phase(){return mode;},
    get progress(){return scanProgress;},get hasSolid(){return scan.hasSolid;},
    get hasWire(){return scanProgress>0 && scanProgress<1 && scan.hasWire;},
    get groundShadow(){return scan.shadow;},get scannerVisibility(){return scannerVisibility;},
    get worldDiscVisible(){return flight.worldVisible;},
    renderScan(hasSolidDepth){scan.render(renderer,camera,hasSolidDepth);},
    renderHardwareDepth(){scan.renderDepth(renderer,camera);},
    renderWorldDisc(){flight.render(renderer);},
    discAt(x,y){const seq=pick(x,y);return seq===null?null:wrapIndex(seq);},renderDiscXRay,
    renderAlbums(){
      if(insertion && insertion.time>=flightStart)return;
      if(progress>extractionEnd)renderer.clearDepth();
      renderer.render(scene,lens);
      if(waveEdges)dissolve.renderEdges(renderer,lens);
    }
  };
}
