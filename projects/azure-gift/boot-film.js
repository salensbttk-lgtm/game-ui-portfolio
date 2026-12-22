export const BOOT_FILM_DURATION=1.2;
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
// Same media-time progression as the offline renderer; never use wall-clock elapsed time.
export function bootFilmFrame(time){
 const t=Math.max(0,Math.min(1,(time-.12)/1));
 const p=t>0?.002+.998*(1-(1-t)**3):0;
 const open=smooth(.8,1,p),feather=.08+(.002-.08)*open;
 if(open===0)return {open,mask:'none'};
 const outer=Math.min(1,open+feather)*50,inner=Math.max(0,open-feather)*50;
 const mask=open===1?'linear-gradient(transparent,transparent)':`linear-gradient(to bottom,#000 ${50-outer}%,transparent ${50-inner}%,transparent ${50+inner}%,#000 ${50+outer}%)`;
 return {open,mask};
}
