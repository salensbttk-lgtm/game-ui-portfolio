// Use the same Three.js edge rules as the main thread, including the
// threshold and vertex welding. Only cloned position/index data crosses over.
import {BufferAttribute, BufferGeometry, EdgesGeometry} from '../vendor/three-0.164.1/three.module.js';
self.onmessage = ({data:{id,positions,indices}}) => {
  const source = new BufferGeometry();
  source.setAttribute('position',new BufferAttribute(positions,3));
  if (indices) source.setIndex(new BufferAttribute(indices,1));
  const lines = new EdgesGeometry(source,28).attributes.position.array;
  self.postMessage({id,lines},[lines.buffer]);
};
