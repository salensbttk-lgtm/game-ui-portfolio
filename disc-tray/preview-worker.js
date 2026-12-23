// Use the original palette for both the worker and the compatibility path.
export function quantize(pixels,BAYER8){
  const {width:w,height:h}=pixels;
  const rgb = pixels.data;
  // Meter the crop once. Reserve more headroom for bright covers, using
  // the same threshold for all three channels to keep neutral tones neutral.
  let sum = 0;
  for (let p=0; p<rgb.length; p+=4) sum += .213*rgb[p]+.715*rgb[p+1]+.072*rgb[p+2];
  const exposure = Math.min(1, Math.max(0, (sum/(w*h)-105)/90));
  const peak = 193 - 34*exposure;
  const levels = 8;
  const palette = new Uint8Array(levels+1);
  for (let i=0; i<=levels; i++) {
    const x = i/levels;
    palette[i] = Math.round(peak*x**(1+.10*exposure));
  }
  for (let y=0,p=0; y<h; y++) {
    for (let x=0; x<w; x++,p+=4) {
      const threshold = (BAYER8[(y&7)*8+(x&7)]+.5)/64;
      for (let c=p; c<p+3; c++) rgb[c] = palette[Math.floor(rgb[c]*levels/255+threshold)];
    }
  }
  return pixels;
}

if(typeof document==='undefined'){
  self.onmessage=({data:{image,bayer}})=>{
    try{
      const {width,height}=image;
      const ctx=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0);
      const pixels=quantize(ctx.getImageData(0,0,width,height),bayer);
      self.postMessage(pixels,[pixels.data.buffer]);
    }catch{self.postMessage(null);}
    finally{image.close();}
  };
}
