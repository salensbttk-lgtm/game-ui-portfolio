// Port of the portfolio gallery's case01Sample, case01Tray and discArtwork.
import * as THREE from 'three';
// Dimensions are in the original case's local space. Disc radius is 0.430.
export const trayDimensions={width:.958,height:1.014,discRadius:.430,recessRadius:.443,floorY:.025,topY:.034};
function roundedRect(cx,cy,w,h,r){
 const p=new THREE.Shape(),x=cx-w/2,y=cy-h/2;
 p.moveTo(x+r,y);p.lineTo(x+w-r,y);p.quadraticCurveTo(x+w,y,x+w,y+r);p.lineTo(x+w,y+h-r);p.quadraticCurveTo(x+w,y+h,x+w-r,y+h);p.lineTo(x+r,y+h);p.quadraticCurveTo(x,y+h,x,y+h-r);p.lineTo(x,y+r);p.quadraticCurveTo(x,y,x+r,y);return p;
}
// Sample the user's original image directly. The perimeter crop excludes its backdrop.
// In the disc well use equal X/Z scale, keeping the photographed circular groove round.
function projectedUV(g){const p=g.attributes.position,uv=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){
 const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z),blend=THREE.MathUtils.smoothstep(r,.443,.507);
 const px=627+x*1058,py=615+z*THREE.MathUtils.lerp(1058,1040,blend);
 uv[2*i]=px/1254;uv[2*i+1]=1-py/1254;
 }g.setAttribute('uv',new THREE.BufferAttribute(uv,2));return g;}
export function createCase01Tray(map){
 const group=new THREE.Group();group.name='01_修正底座';
 const shape=roundedRect(0,0,.958,1.014,.075);
 const circle=new THREE.Path();for(let i=0;i<=96;i++){const a=-i/96*Math.PI*2;if(i===0)circle.moveTo(Math.cos(a)*.443,Math.sin(a)*.443);else circle.lineTo(Math.cos(a)*.443,Math.sin(a)*.443);}shape.holes.push(circle);
 // All four edge slots are the original photographed detail, without duplicate cutouts.
 const top=new THREE.ExtrudeGeometry(shape,{depth:.009,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.001,bevelThickness:.001,curveSegments:6});top.rotateX(-Math.PI/2);top.translate(0,.024,0);projectedUV(top);
 const plastic=new THREE.MeshStandardMaterial({map,color:0xffffff,roughness:.58,metalness:.03});
 group.add(new THREE.Mesh(top,plastic));
 const base=new THREE.ExtrudeGeometry(roundedRect(0,0,.958,1.014,.075),{depth:.012,bevelEnabled:false,curveSegments:8});base.rotateX(-Math.PI/2);base.translate(0,.012,0);group.add(new THREE.Mesh(base,new THREE.MeshStandardMaterial({color:0x666b6e,roughness:.6,metalness:0})));
 // Flat well: no center protrusion, hub exists only in the albedo image.
 const floor=new THREE.CircleGeometry(.443,96);floor.rotateX(-Math.PI/2);floor.translate(0,.025,0);projectedUV(floor);group.add(new THREE.Mesh(floor,plastic));
 return group;
}

// The printed hubs on the 1254px fronts are slightly off the outer rings.
// Measure them in image pixels, from the top left, independently of the 3D axis.
export const albumThemes=[
 {number:'01',hub:[624,631.7],name:'嫦娥 · 金秋追月',color:'#759eff'},
 {number:'02',hub:[627.4,623.2],name:'猪猪消除战',color:'#f780b4'},
 {number:'03',hub:[621.5,629.8],name:'钻石充值',color:'#65d6aa'},
 {number:'04',hub:[623.2,630.2],name:'商业化活动设计',color:'#62e2ee'},
 {number:'05',hub:[623.4,630.7],name:'每日充值',color:'#ca71ee'},
];

export function applyDiscArtwork(mesh,map,theme){
 if(!map)return;
 // Each plate in rig.glb shares geometry buffers; clone UV attribute per disc so hubs align independently.
 mesh.geometry=mesh.geometry.clone();
 mesh.geometry.setAttribute('uv',mesh.geometry.attributes.uv.clone());
 const {position,uv}=mesh.geometry.attributes;
 const [cx,cy]=theme.hub;
 for(let i=0;i<position.count;i++){
  const x=position.getX(i),z=position.getZ(i),r=Math.hypot(x,z);
  const t=THREE.MathUtils.smoothstep(r,.078,.423);
  // The real hole cuts just outside the thin printed ring at the spindle.
  const spindleScale=r>0?80/r:0;
  const px=THREE.MathUtils.lerp(cx,625.5,t)+x*Math.max(spindleScale,618/trayDimensions.discRadius);
  const py=THREE.MathUtils.lerp(cy,628,t)+z*Math.max(spindleScale,622/trayDimensions.discRadius);
  uv.setXY(i,px/map.image.width,1-py/map.image.height);
 }
 uv.needsUpdate=true;
 mesh.material.map=map;mesh.material.needsUpdate=true;
}

export function styleAlbumCase(root,resources,index){
 const {trayMap,printMap,rimMap,edgeUV,numberMap}=resources;
 const theme=albumThemes[index];
 const tintCode=`
 float pinkMask=smoothstep(.06,.20,diffuseColor.r-diffuseColor.g)*smoothstep(.02,.10,diffuseColor.b-diffuseColor.g);
 vec3 recolored=caseTheme*max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
 diffuseColor.rgb=mix(diffuseColor.rgb,recolored,pinkMask*caseRecolor);`;
 function themeMaterial(material,fullFace){
  material.onBeforeCompile=shader=>{
   shader.uniforms.caseTheme={value:new THREE.Color(theme.color)};
   shader.uniforms.caseRecolor={value:theme.color==='#f780b4'?0:1};
   shader.uniforms.caseNumber={value:index};shader.uniforms.caseNumbers={value:numberMap};
   shader.fragmentShader='uniform vec3 caseTheme; uniform float caseRecolor; uniform float caseNumber; uniform sampler2D caseNumbers;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
    ${tintCode}
    ${fullFace?`if(vMapUv.x > .69 && vMapUv.x < .88 && vMapUv.y > .45 && vMapUv.y < .56) discard;
    if(vMapUv.x > .065 && vMapUv.x < .124 && vMapUv.y > .91 && vMapUv.y < .96){
     vec2 numberUV=(vMapUv-vec2(.065,.91))/vec2(.059,.05);
     diffuseColor=texture2D(caseNumbers,vec2((numberUV.x+caseNumber)/5.,numberUV.y));
    }`:''}`);
  };
  material.caseNumberMap=numberMap;
  material.customProgramCacheKey=()=>fullFace?'album-print-themed-number-v1':'album-open-themed-v1';
  return material;
 }
 const covers=[],discs=[],trays=[];
 function project(mesh,w,h){const g=mesh.geometry.clone(),p=g.attributes.position,uv=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){uv[i*2]=p.getX(i)/w+.5;uv[i*2+1]=.5-p.getZ(i)/h;}g.setAttribute('uv',new THREE.BufferAttribute(uv,2));mesh.geometry=g;}
 root.traverse(o=>{if(!o.isMesh)return;let p=o;let name='';while(p){name+=p.name;p=p.parent;}
 if(name.includes('内部卡槽'))trays.push(o);else if(name.includes('外壳'))covers.push(o);else if(name.includes('光盘'))discs.push(o);
 });
 let discBack;
 for(const disc of discs){
  if(disc.material.name.includes('盘面'))applyDiscArtwork(disc,resources.discMaps?.[index],theme);
  else {
   // All five bodies have the same hub, data annulus and bevels. Only the
   // flight copy needs the optical finish, so keep the tray material simple.
   discBack=disc;
   resources.discBackGeometry??=disc.geometry;
   disc.geometry=resources.discBackGeometry;
   disc.material.color.set('#aeb2b5');
  }
 }
 // Slide the disc and its tray as one insert; leave the printed outer sleeve in place.
 const core=new THREE.Group();core.name='可滑出光盘与底座';root.add(core);root.updateMatrixWorld(true);
 for(const disc of discs)core.attach(disc);
 root.userData.discCore=core;
 for(const o of trays)o.visible=false;
 const correctedTray=resources.trayTemplate.clone(true);
 correctedTray.name=`光碟底座_${theme.number}`;
 const trayMaterials=new Map();correctedTray.traverse(o=>{if(o.isMesh){if(!trayMaterials.has(o.material))trayMaterials.set(o.material,o.material.clone());o.material=trayMaterials.get(o.material);}});
 core.add(correctedTray);
 const lid=new THREE.Group();root.add(lid);root.updateMatrixWorld(true);
 for(const o of covers){
 const isFace=o.material.name.includes('封面');
 const geometryKey=isFace?'faceGeometry':'shellGeometry';resources[geometryKey]??=o.geometry;o.geometry=resources[geometryKey];
 o.material=new THREE.MeshStandardMaterial({color:0x15181c,transparent:true,opacity:isFace?.65:.88,roughness:isFace?.27:.18,metalness:.08,depthWrite:false,side:THREE.FrontSide});o.userData.caseLayer=isFace?1:0;o.renderOrder=10+o.userData.caseLayer;o.castShadow=false;
 if(isFace){
  o.material.caseEdgeUV=edgeUV;o.material.caseRimMap=rimMap;
  o.material.onBeforeCompile=shader=>{
   shader.uniforms.caseEdgeUV={value:edgeUV};shader.uniforms.caseRimMap={value:rimMap};
   shader.vertexShader='varying vec2 vCaseRimUv;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    vCaseRimUv=vec2(position.x/1.02+.5,.5-position.z/1.1);`);
   shader.fragmentShader='uniform sampler2D caseEdgeUV; uniform sampler2D caseRimMap; varying vec2 vCaseRimUv;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 edge=texture2D(caseEdgeUV,vCaseRimUv).rg;
    float edgeMask=1.0-smoothstep(.65,1.0,edge.r);
    vec3 rimColor=texture2D(caseRimMap,vec2(edge.g,1.0-edge.r)).rgb;
    diffuseColor.rgb=mix(diffuseColor.rgb,rimColor,edgeMask);
    diffuseColor.a=mix(diffuseColor.a,.94,edgeMask);`);
  };
  o.material.customProgramCacheKey=()=> 'case01-textured-rim-v3';
 }
 lid.attach(o);
 if(isFace){
 if(!resources.printGeometry){const projected=new THREE.Mesh(o.geometry);project(projected,1.02,1.1);resources.printGeometry=projected.geometry;}
 const decal=new THREE.Mesh(resources.printGeometry,themeMaterial(new THREE.MeshStandardMaterial({map:printMap,transparent:true,alphaTest:.15,depthWrite:false,roughness:.54,metalness:0,polygonOffset:true,polygonOffsetFactor:-2,side:THREE.FrontSide}),true));
 decal.position.copy(o.position);decal.quaternion.copy(o.quaternion);decal.scale.copy(o.scale);decal.userData.caseLayer=2;decal.renderOrder=12;lid.add(decal);
 if(!resources.openGeometry){const geometry=new THREE.PlaneGeometry(.164,.071),uv=geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,.702+uv.getX(i)*.16,.47+uv.getY(i)*.071);resources.openGeometry=geometry;}
 const label=new THREE.Mesh(resources.openGeometry,themeMaterial(new THREE.MeshStandardMaterial({map:printMap,transparent:true,alphaTest:.15,depthWrite:false,roughness:.54,side:THREE.DoubleSide}),false));
 label.material.forceSinglePass=true;label.rotation.x=-Math.PI/2;label.position.set(.218,.099,.12);label.userData.caseLayer=3;label.renderOrder=13;lid.add(label);

}
 }
 root.userData.caseParts={root,lid,core,discs,discBack,tray:correctedTray};
 root.userData.transparentMeshes=[];root.traverse(o=>{if(o.isMesh&&o.material.transparent)root.userData.transparentMeshes.push(o);});root.userData.albumTheme=theme;return {lid,discs,trays};
}

const sortPosition=new THREE.Vector3();
export function sortCaseTransparency(groups,camera){
 for(const group of groups)group.userData.cameraDistance=group.getWorldPosition(sortPosition).distanceToSquared(camera.position);
 groups.sort((a,b)=>b.userData.cameraDistance-a.userData.cameraDistance).forEach((group,rank)=>{for(const mesh of group.userData.transparentMeshes??[])mesh.renderOrder=20+rank*5+(mesh.userData.caseLayer??0);});
}

// Decode the large opaque disc faces in a short-lived worker. Transfer buffers
// instead of live image elements, so the driver does not re-decode WebP at draw time.
function createAlbumLoader() {
 const loader = new THREE.TextureLoader();
 const pending = new Map();
 let worker, nextId = 0;
 function close() {
   worker?.terminate();
   worker = null;
   for (const resolve of pending.values()) resolve(null);
   pending.clear();
 }
 if (window.Worker && window.OffscreenCanvas && window.createImageBitmap) {
   try {
     worker = new Worker(new URL('./texture-worker.js',import.meta.url));
     worker.onerror = close;
     worker.onmessage = ({data}) => pending.get(data.id)?.(data);
   } catch { close(); }
 }
 async function load(url, opaque, retainOriginal = false) {
   if (opaque && worker) {
     try {
       const response = await fetch(url);
       if (!response.ok) throw Error('Artwork unavailable');
       const blob = await response.blob();
       if (worker) {
         const id = ++nextId;
         const result = await new Promise(resolve => {
           const timer = setTimeout(() => pending.get(id)?.(null), 4000);
           pending.set(id, data => { clearTimeout(timer); pending.delete(id); resolve(data); });
           worker.postMessage({id, blob});
         });
         if (result?.bytes) {
           const texture = new THREE.DataTexture(new Uint8Array(result.bytes),result.width,result.height);
           texture.minFilter = THREE.LinearMipmapLinearFilter;
           texture.magFilter = THREE.LinearFilter;
           texture.generateMipmaps = true;
           texture.needsUpdate = true;
           // The reader uses the original JPEG without a second network request.
           if (retainOriginal) texture.userData.printBlob = blob;
           return texture;
         }
       }
     } catch { /* A missing worker or bitmap decoder falls back to the original loader. */ }
   }
   return loader.loadAsync(url);
 }
 return {load,close};
}

export async function loadAlbumResources(renderer, paperURL, modelBuffer){
 const loader=createAlbumLoader(), url=n=>new URL('./assets/'+n,import.meta.url).href;
 const [maps,bytes,paperMap]=await Promise.all([
  Promise.all(['tray-original-user','print','rim-strip',...albumThemes.map(t=>'fronts/'+t.number)].map((n,i)=>loader.load(url(n+'.webp'), i===0 || i>=3))),
  modelBuffer(url('edge-uv.bin'), '?v=20261222-opt3', 512 * 512 * 2),
  paperURL ? loader.load(paperURL, true, true) : null
 ]).finally(loader.close);
 const [trayMap,printMap,rimMap,...discMaps]=maps;
 maps.forEach((t,i)=>{
  t.colorSpace=THREE.SRGBColorSpace;
  t.anisotropy=Math.min(i<3?4:8,renderer.capabilities.getMaxAnisotropy());
 });
 const edgeUV=new THREE.DataTexture(new Uint8Array(bytes),512,512,THREE.RGFormat);edgeUV.minFilter=THREE.LinearFilter;edgeUV.magFilter=THREE.LinearFilter;edgeUV.needsUpdate=true;
 // One tiny native text atlas for six numbers; the artwork itself stays shared and unedited.
 const canvas=document.createElement('canvas');canvas.width=albumThemes.length*128;canvas.height=128;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.font='bold 72px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
 albumThemes.forEach((theme,i)=>ctx.fillText(theme.number,i*128+64,64));
 const numberMap=new THREE.CanvasTexture(canvas);numberMap.colorSpace=THREE.SRGBColorSpace;
 return {paperMap,trayMap,printMap,rimMap,discMaps,edgeUV,numberMap,trayTemplate:createCase01Tray(trayMap)};
}
