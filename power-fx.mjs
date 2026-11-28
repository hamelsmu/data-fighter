import {loadArtImage} from './artwork.mjs';

// Pieces of the painted effects atlas, measured in its original 1536px-wide artwork.
// The last two values anchor the projectile head, charger or explosion center.
const cells = {
  orbCharge:[12,62,443,396,258,202],
  orbHit:[1036,32,493,449,240,233],
  cardCharge:[7,558,460,370,221,192],
  cardHit:[1037,526,496,460,253,234],
};
// The card turns edge-on on its middle cel. All three flames share a world scale,
// so changes in painted width affect the silhouette without shifting its head.
const flightCels = {
  orbFlight:[
    [31,1186,456,205,392,104],
    [530,1173,468,223,409,119],
    [1051,1181,449,214,392,109],
  ],
  cardFlight:[
    [13,1662,479,239,365,125],
    [521,1665,427,235,369,124],
    [1032,1662,468,244,349,120],
  ],
};
const turn = [0,1,2,1];
export function preloadPower(){
  return loadArtImage('./power-fx.webp')?.image;
}
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export function drawPower(ctx,name,x,y,{
  width=128,facing=1,time=0,progress=.5,alpha=1,rotation=0
}={}){
  const source=preloadPower();
  if(!source?.complete || !source.naturalWidth ||
     !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || width<=0)return false;
  const flight=Object.hasOwn(flightCels,name);
  const t=Number.isFinite(time)?time:0;
  const cel=flight?flightCels[name][turn[Math.floor(Math.abs(t)*15)%turn.length]]:cells[name];
  if(!Array.isArray(cel))return false;
  const [sx,sy,sw,sh,ox,oy]=cel;
  const p=clamp(progress,0,1), hit=name.endsWith('Hit');
  const srcScale=source.naturalWidth/1536;
  const scale=width/(flight?460:sw);
  ctx.save();
  ctx.translate(x,y);ctx.scale(facing<0?-1:1,1);
  ctx.globalAlpha*=clamp(alpha,0,1);
  let angle=rotation, stretchX=1, stretchY=1;
  if(flight){
    // Keep the ballistic center steady as its surrounding flame stretches.
    const beat=Math.sin(t*49);
    stretchX=1+.018*beat;
    stretchY=1+.035*Math.sin(t*39);
    angle+=name==='cardFlight'?.035*Math.sin(t*25):.015*beat;
  }else if(hit){
    angle+=(name==='cardHit'?1:-1)*p*.16;
    stretchX=1+.12*Math.sin(p*Math.PI);
    stretchY=.98+.11*Math.sin(p*Math.PI*.8);
  }else if(name==='orbCharge'){
    angle+=Math.sin(t*8)*.18;
    stretchX=1+.055*Math.sin(t*32);
    stretchY=1+.045*Math.cos(t*32);
  }else{
    angle+=Math.sin(t*12)*.04;
    stretchY=1+.024*Math.sin(t*29);
  }
  ctx.rotate(angle);
  ctx.scale(scale*stretchX,scale*stretchY);
  ctx.drawImage(source,sx*srcScale,sy*srcScale,sw*srcScale,sh*srcScale,-ox,-oy,sw,sh);
  ctx.restore();
  return true;
}
