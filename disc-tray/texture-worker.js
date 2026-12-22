// Only opaque WebP artwork is sent here. The original alpha-bearing materials
// stay on the native loader to preserve edge colours under transparency.
self.onmessage = async ({data: {id, blob}}) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    const {width, height} = bitmap;
    const surface = new OffscreenCanvas(width, height);
    const context = surface.getContext('2d', {alpha:false, willReadFrequently:true});
    // Same orientation as TextureLoader's default flipY, without flipping on upload.
    context.setTransform(1, 0, 0, -1, 0, height);
    context.drawImage(bitmap, 0, 0);
    const {data} = context.getImageData(0, 0, width, height);
    self.postMessage({id, width, height, bytes:data.buffer}, [data.buffer]);
  } catch {
    self.postMessage({id});
  } finally {
    bitmap?.close();
  }
};
