"""Build the web GLB while preserving the source model and retained mesh data."""
import json, struct
from pathlib import Path
here = Path(__file__).resolve().parent
data = (here.parent / 'portfolio-scene.glb').read_bytes()
length, tag = struct.unpack_from('<II', data, 12)
doc = json.loads(data[20:20 + length])
raw = memoryview(data)[28 + length:]
assert len(doc['buffers']) == 1 and not doc.get('animations') and not doc.get('skins')

def runtime_nodes(indices):
    # Match index.html's scene filter. The old tower still sets the rig's
    # normalization bounds, and the album parts are extracted before filtering.
    removed = {
        'wooden_table_02', '长方形鼠标垫', 'keyboard', '键盘_铭牌贴图',
        '背景_后墙', '墙面_灰色洞洞板',
    }
    return [
        i for i in indices
        if (name := doc['nodes'][i].get('name', '')) not in removed
        and not name.startswith(('keyboard_', '洞洞板_', '纸张_', '耳机_'))
    ]

def compact(key, ids):
    order = sorted(ids)
    old = doc[key]
    doc[key] = [old[i] for i in order]
    return {i: j for j, i in enumerate(order)}

nodes, protected, gallery = set(), set(), set()
def walk(i, category):
    nodes.add(i)
    node = doc['nodes'][i]
    name = node.get('name','')
    if name.startswith('光碟盒_'):
        category = 'album'
    elif name in ('复古机箱','wooden_table_02','长方形鼠标垫','keyboard','键盘_铭牌贴图','背景_后墙','墙面_灰色洞洞板') or name.startswith(('keyboard_','洞洞板_','纸张_','耳机_')):
        category = 'retired'
    if 'mesh' in node:
        target = protected if category == 'keep' else gallery if category == 'album' else set()
        target.update(p['material'] for p in doc['meshes'][node['mesh']]['primitives'] if 'material' in p)
    if 'children' in node:
        node['children'] = runtime_nodes(node['children'])
        for child in node['children']:
            walk(child, category)
for scene in doc['scenes']:
    if 'nodes' in scene:
        scene['nodes'] = runtime_nodes(scene['nodes'])
        for i in scene['nodes']:
            walk(i, 'keep')

node_ids = compact('nodes', nodes)
for obj in doc['scenes'] + doc['nodes']:
    field = 'nodes' if 'nodes' in obj else 'children'
    if field in obj:
        obj[field] = [node_ids[i] for i in obj[field]]
mesh_ids = compact('meshes', {node['mesh'] for node in doc['nodes'] if 'mesh' in node})
for node in doc['nodes']:
    if 'mesh' in node:
        node['mesh'] = mesh_ids[node['mesh']]
primitives = [p for mesh in doc['meshes'] for p in mesh['primitives']]
material_ids = compact('materials', {p['material'] for p in primitives if 'material' in p})
protected = protected.intersection(material_ids)
gallery = gallery.intersection(material_ids)

def accessor_refs(primitive):
    yield from primitive['attributes'].values()
    if 'indices' in primitive:
        yield primitive['indices']
    for target in primitive.get('targets', []):
        yield from target.values()

accessor_ids = compact('accessors', {i for p in primitives for i in accessor_refs(p)})
for primitive in primitives:
    if 'material' in primitive:
        primitive['material'] = material_ids[primitive['material']]
    if 'indices' in primitive:
        primitive['indices'] = accessor_ids[primitive['indices']]
    for attributes in [primitive['attributes'], *primitive.get('targets', [])]:
        for field, index in attributes.items():
            attributes[field] = accessor_ids[index]

needed=set()
def textures(tree, action):
    for k,v in list(tree.items()):
        if isinstance(v,dict):
            if k.endswith('Texture') and 'index' in v: action(tree,k,v)
            else: textures(v,action)
for old_id, new_id in material_ids.items():
    mat = doc['materials'][new_id]
    def filter_texture(parent,key,v):
        # Gallery disc side/face materials retain any original non-albedo maps.
        m=mat.get('name','')
        disc=old_id in gallery and ('盘面' in m or '银灰光碟' in m)
        if m=='屏幕_橙黄作品集页面' and key=='emissiveTexture':
            del parent[key]  # Replaced by the shared dynamic CRT texture.
        elif old_id in protected or (disc and key!='baseColorTexture'): needed.add(v['index'])
        else: del parent[key]
    textures(mat,filter_texture)
tx=compact('textures',needed)
for m in doc['materials']: textures(m,lambda p,k,v:v.update(index=tx[v['index']]))
assert not any(t.get('extensions') for t in doc['textures'])
im=compact('images',{t['source'] for t in doc['textures']})
for t in doc['textures']: t['source']=im[t['source']]
assert all('sparse' not in a for a in doc['accessors'])
refs=doc['accessors']+doc['images']
bv=compact('bufferViews',{v['bufferView'] for v in refs if 'bufferView' in v})
for v in refs:
    if 'bufferView' in v:v['bufferView']=bv[v['bufferView']]
out=bytearray()
for v in doc['bufferViews']:
    pos=v.get('byteOffset',0); block=raw[pos:pos+v['byteLength']]
    out+=bytes((-len(out))%4);v['byteOffset']=len(out);out+=block
doc['buffers'][0]['byteLength']=len(out);out+=bytes((-len(out))%4)
meta=json.dumps(doc,separators=(',',':'),ensure_ascii=False).encode();meta+=b' '*((-len(meta))%4)
result=struct.pack('<4sIIII',b'glTF',2,28+len(meta)+len(out),len(meta),0x4e4f534a)+meta+struct.pack('<II',len(out),0x004e4942)+out
(here/'rig.glb').write_bytes(result)
print('Original',len(data),'runtime',len(result),'textures',len(tx),'images',len(im))
