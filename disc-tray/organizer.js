import * as THREE from 'three';
import { RoundedBoxGeometry } from './RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { styleAlbumCase } from './album.js?v=20261222-r11';

// Ownership is determined by reachability. Some desk/tower GLB primitives share resources with retained models.
export function gpuResources(root) {
  const refs=new Set();
  root.traverse(o=>{
    if(o.geometry) refs.add(o.geometry);
    for(const m of [].concat(o.material||[])) {
      refs.add(m);
      for(const val of Object.values(m)) if(val?.isTexture) refs.add(val);
    }
  });
  return refs;
}

export async function buildOrganizer(root,resources,finishBody,bindRipple,yieldFrame){
  const albums=[],sizes=[],body=new THREE.Group(),pivot=new THREE.Group(),v=new THREE.Vector3();
  const DISC_COUNT=5;
  // Remove unused 6th album meshes from the GLB root so they do not float in the scene.
  for(const extra of root.children.filter(o=>o.name.startsWith('光碟盒_06_')))extra.removeFromParent();
  // Isolate the real album assemblies before the GLB material cleanup runs.
  for(let i=0;i<DISC_COUNT;i++){
    if (i && yieldFrame) await yieldFrame();
    const prefix='光碟盒_'+String(i+1).padStart(2,'0')+'_';
    const parts=root.children.filter(o=>o.name.startsWith(prefix)),shell=parts.find(o=>o.name.endsWith('外壳'));
    if(!shell||!parts.some(o=>o.name.endsWith('光盘')))throw Error('Incomplete gallery album '+prefix);
    const local=new THREE.Group();local.name=prefix+'完整套组';
    local.position.copy(shell.position);local.quaternion.copy(shell.quaternion);local.scale.copy(shell.scale);
    root.add(local);root.updateMatrixWorld(true);
    for(const obj of parts){
      if(obj.name.endsWith('光盘'))obj.traverse(o=>{if(o.isMesh)o.material=o.material.clone()});
      local.attach(obj);
    }
    const {trays}=styleAlbumCase(local,resources,i);
    for(const obsolete of trays)obsolete.removeFromParent();
    local.removeFromParent();local.position.set(0,0,0);local.rotation.set(Math.PI/2,0,0);local.scale.setScalar(1);
    const box=new THREE.Box3().setFromObject(local,true),center=box.getCenter(v);
    local.position.set(-center.x,-box.min.y,-center.z);
    sizes.push(box.getSize(new THREE.Vector3()));albums.push(local);body.add(local);
  }

  const innerWidth=Math.max(...sizes.map(s=>s.x))+.012;
  const pocket=Math.max(...sizes.map(s=>s.z))+.009, rib=.082, pitch=pocket+rib, cap=.052, wall=.041;
  const floor=.060;
  // The six identical upright discs share one centerline, measured above the slot floor.
  const disc=albums[0].userData.caseParts.discs[0];
  disc.updateWorldMatrix(true,false);
  if(!disc.geometry.boundingBox)disc.geometry.computeBoundingBox();
  const lip=disc.geometry.boundingBox.getCenter(v).applyMatrix4(disc.matrixWorld).y;
  const w=innerWidth+wall*2,d=2*cap+DISC_COUNT*pocket+(DISC_COUNT-1)*rib;
  albums.forEach((a,i)=>{a.position.y+=floor;a.position.z+=((DISC_COUNT-1)/2-i)*pitch;});
  const albumHeight=Math.max(...sizes.map(s=>s.y));
  const frontH=lip,backH=.80*albumHeight;
  const slope=(frontH-backH)/d;
  const rimHeight=z=>frontH+slope*(z-d/2);
  const pieces=[],walls=[];
  let vertexCount=0;
  function block(width,height,depth,x,bottom,z,radius,topSlope=0){
    const g=new RoundedBoxGeometry(width,height,depth,1,radius);
    const pos=g.attributes.position,norm=g.attributes.normal;
    if(topSlope){
      // The rounded box has a lower and an upper bevel ring. Shear only the
      // upper ring, keeping the floor flat and the outside walls vertical.
      for(let i=0;i<pos.count;i++){
        if(pos.getY(i)<=0)continue;
        pos.setY(i,pos.getY(i)+topSlope*pos.getZ(i));
        v.fromBufferAttribute(norm,i);
        v.z-=topSlope*v.y; // inverse transpose of the shear
        v.normalize();norm.setXYZ(i,v.x,v.y,v.z);
      }
    }
    g.translate(x,bottom+height/2,z);
    g.computeBoundingBox();
    walls.push({box:g.boundingBox,start:vertexCount,end:vertexCount+pos.count});
    vertexCount+=pos.count;pieces.push(g);
  }
  block(w,floor,d,0,0,0,.009);
  for(const sign of [-1,1]){
    block(wall,rimHeight(0),d,sign*(w-wall)/2,floor,0,.007,slope);
    block(innerWidth,sign>0?frontH:backH,cap,0,floor,sign*(d-cap)/2,.007);
  }
  for(let i=0;i<DISC_COUNT-1;i++){
    const z=((DISC_COUNT-2)/2-i)*pitch;
    block(innerWidth,rimHeight(z),rib,0,floor,z,.008,slope);
  }
  const mat=new THREE.MeshStandardMaterial({color:0xaba79e,roughness:.8,metalness:.025});
  mat.name='收纳盒_风化机箱灰';
  // A single atlas/draw for the housing. Only the outward front and side faces carry factory markings.
  // Keep the original 128 texels per front-wall height; the extra band is bare plastic.
  const markingHeight=128;
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=2*markingHeight;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(768,128);let seed=1981;
  for(let i=0;i<pixels.data.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;const shade=236+(seed>>>28);
    pixels.data.set([shade,shade,shade,255],i);
  }
  ctx.putImageData(pixels,0,0);ctx.putImageData(pixels,0,markingHeight);
  ctx.translate(0,canvas.height-markingHeight);ctx.fillStyle='#676966';ctx.font='bold 12px monospace';
  ctx.fillText('DISC ARCHIVE',270,86);ctx.font='9px monospace';ctx.fillText('5-SLOT  /  01—05',270,100);
  ctx.fillRect(270,66,222,1);ctx.font='bold 10px monospace';ctx.textAlign='center';
  for(let i=0;i<DISC_COUNT;i++){const x=512+(cap+pocket/2+i*pitch)/d*256;ctx.fillText(String(i+1).padStart(2,'0'),x,95);ctx.fillRect(x,64,1,12);}
  mat.map=new THREE.CanvasTexture(canvas);mat.map.colorSpace=THREE.SRGBColorSpace;mat.map.anisotropy=4;
  const geom=mergeGeometries(pieces);pieces.forEach(g=>g.dispose());
  const pos=geom.attributes.position,norm=geom.attributes.normal,uv=geom.attributes.uv;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const front=z>d/2-.009 && norm.getZ(i)>.95 && y>=floor-.00001;
    const side=Math.abs(x)>w/2-.009 && Math.abs(norm.getX(i))>.95 && y>=floor-.00001;
    const panel=front?1:side?2:0;
    const u=front?x/w+.5:side?.5-z/d:uv.getX(i);
    uv.setXY(i,(panel+.005+.99*u)/3,THREE.MathUtils.clamp((y-floor)/frontH,.005,1.995)*markingHeight/canvas.height);
  }
  const base=new THREE.Mesh(geom,finishBody(mat,'tower'));
  base.name='六槽收纳盒_底板与槽壁';body.add(base);
  const bound=new Set([base.material]);
  for(let idx=0;idx<albums.length;idx++)albums[idx].traverse(o=>{
    if(!o.isMesh)return;
    for(const m of [].concat(o.material))if(!bound.has(m)){bindRipple(m,10+idx);bound.add(m);}
  });
  // Merge only equal-material insert surfaces belonging to the same movable album.
  for(const album of albums){
    const tray=album.userData.caseParts.tray;
    const printed=tray.children.filter(o=>o.isMesh&&o.material.map);
    if(printed.length<2||!printed.every(o=>o.material===printed[0].material))continue;
    const parts=printed.map(o=>{
      o.updateMatrix();
      const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
      return g.applyMatrix4(o.matrix);
    });
    const insert=new THREE.Mesh(mergeGeometries(parts),printed[0].material);
    insert.name='内托印刷面';tray.add(insert);
    for(const o of printed)o.removeFromParent();
    for(const g of parts)g.dispose();
  }
  // Cache all picking geometry once in the common, unscaled holder coordinates.
  body.updateMatrixWorld(true);
  const slots=albums.map((album,i)=>({album,index:i,restY:album.position.y,
    restBox:new THREE.Box3().setFromObject(album,true),box:new THREE.Box3(),offset:0,proxies:[]}));
  for(const slot of slots)slot.box.copy(slot.restBox);
  base.geometry.computeBoundingBox();
  const baseBox=base.geometry.boundingBox;
  const travel=.32*disc.geometry.boundingBox.clone().applyMatrix4(disc.matrixWorld).getSize(v).y;
  // Convert original gallery units to the existing rig units once, independently of the adjustable tower preset.
  const unit=4.3;body.scale.setScalar(unit);pivot.add(body);pivot.name='光碟收纳盒';
  Object.assign(pivot.userData,{footWidth:w*unit,footDepth:d*unit,partHeight:(floor+albumHeight)*unit});
  const localRay=new THREE.Ray(),hit=new THREE.Vector3(),inv=new THREE.Matrix4(),bounds=new THREE.Box3();
  function refreshBounds(worldBox){
    bounds.copy(baseBox);for(const slot of slots)bounds.union(slot.box);
    worldBox.copy(bounds).applyMatrix4(body.matrixWorld);
  }
  const triA=new THREE.Vector3(),triB=new THREE.Vector3(),triC=new THREE.Vector3();
  function pick(ray){
    localRay.copy(ray).applyMatrix4(inv.copy(body.matrixWorld).invert());
    let nearest=Infinity,index=-1;
    for(const slot of slots)if(localRay.intersectBox(slot.box,hit)){
      const dist=hit.distanceToSquared(localRay.origin);
      if(dist<nearest){nearest=dist;index=slot.index;}
    }
    if(index<0)return -1;
    // The bounding box includes empty air above a sloping rim. Refine only
    // candidate walls, using their triangle ranges in the already merged mesh.
    for(const wall of walls){
      if(!localRay.intersectBox(wall.box,hit) || hit.distanceToSquared(localRay.origin)>nearest)continue;
      for(let i=wall.start;i<wall.end;i+=3){
        triA.fromBufferAttribute(pos,i);triB.fromBufferAttribute(pos,i+1);triC.fromBufferAttribute(pos,i+2);
        if(localRay.intersectTriangle(triA,triB,triC,false,hit) && hit.distanceToSquared(localRay.origin)<=nearest)return -1;
      }
    }
    return index;
  }
  function advance(target,dt,worldBox){
    let moved=false;const blend=-Math.expm1(-13*dt);
    for(const slot of slots){
      const end=slot.index===target?travel:0;
      if(slot.offset===end)continue;
      const next=slot.offset+(end-slot.offset)*blend;
      slot.offset=Math.abs(end-next)<.0001?end:next;
      slot.album.position.y=slot.restY+slot.offset;
      slot.box.min.y=slot.restBox.min.y+slot.offset;slot.box.max.y=slot.restBox.max.y+slot.offset;
      slot.album.updateWorldMatrix(false,true);
      for(const proxy of slot.proxies){
        proxy.matrix.copy(slot.album.matrixWorld);proxy.matrixWorld.copy(proxy.matrix);
      }
      moved=true;
    }
    if(moved)refreshBounds(worldBox);
  }
  return {pivot,albums,slots,base,body,travel,pick,advance,refreshBounds};
}

// Cache scan geometry in each independently moving source node’s own coordinates.
// Shell geometry is shared by all five sleeves. Cache the untransformed outline.
const scans=new WeakMap(), edges=new WeakMap();
export function organizerScan(node,gridMaterial,lineMaterial){
  if(!scans.has(node)){
    const solid=[],lines=[],inverse=node.matrixWorld.clone().invert();
    node.traverseVisible(o=>{
      if(!o.isMesh)return;
      const layer=o.userData.caseLayer;if(layer>0)return;
      const matrix=new THREE.Matrix4().multiplyMatrices(inverse,o.matrixWorld);
      if(layer===undefined){
        const g=o.geometry.clone();
        if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
        for(const key of Object.keys(g.attributes))if(key!=='position'&&key!=='normal')g.deleteAttribute(key);
        g.applyMatrix4(matrix);solid.push(g);
      }
      if(layer===0 || o.material.name.includes('盘面')){
        if(!edges.has(o.geometry))edges.set(o.geometry,new THREE.EdgesGeometry(o.geometry,35));
        lines.push(edges.get(o.geometry).clone().applyMatrix4(matrix));
      }
    });
    scans.set(node,[mergeGeometries(solid),lines.length?mergeGeometries(lines):null]);
    for(const g of [...solid,...lines])g.dispose();
  }
  const [grid,outline]=scans.get(node);
  const surface=new THREE.Mesh(grid,gridMaterial);
  surface.renderOrder=1;surface.matrixAutoUpdate=false;
  if(!outline)return [surface];
  const rim=new THREE.LineSegments(outline,lineMaterial);
  rim.renderOrder=3;rim.matrixAutoUpdate=false;
  return [surface,rim];
}
