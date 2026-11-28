import {loadArtImage} from './artwork.mjs';

// Painted cels. Rectangles and anchors are atlas pixels. The last two values
// give the dimensions the cel had before packing, to keep its animated size stable.
const moves={
  paper:{rate:8,frames:[[4,4,334,280,191,148,490],[1036,4,331,300,177,163,493]],width:490},
  drift:{rate:5,frames:[[348,4,334,263,174,139,514],[4,314,334,258,179,148,556]],width:540},
  quail:{rate:10,frames:[[692,4,334,288,182,148,534],[348,314,334,256,182,139,529]],width:534},
  route:{rate:8,frames:[[692,314,334,186,163,108,518],[348,624,334,203,167,117,476]],width:500},
  coffee:{rate:11,frames:[[1036,314,334,145,252,62,482],[692,624,334,123,247,57,451]],width:478},
  math:{rate:5,frames:[[4,624,334,238,219,112,496],[1036,624,334,203,222,97,521]],width:510},
  routeWave:{rate:12,frames:[[4,934,334,213,304,106,626],[348,934,334,236,310,125,630]],width:628},
  quailKick:{rate:12,frames:[[692,934,334,264,174,139,629],[1036,934,334,261,180,127,649]],width:638},
};
export function preloadAddon(){
  return loadArtImage('./addon-fx.webp')?.image;
}
// Coordinates are at torso (Ravioli), marked grid cell (wave), the demitasse
// (coffee), or the visual center. Facing mirrors the drawing around this pivot.
export function drawAddon(ctx,kind,x,y,{
  width=128,facing=1,time=0,progress=.5,alpha=1,rotation=0,phase='flight',cel
}={}){
  const sheet=preloadAddon();
  const key=kind==='routeLow'?'routeWave':kind;
  const move=moves[key];
  if(!move||!sheet?.complete||!sheet.naturalWidth||!Number.isFinite(width)||width<=0||
      !Number.isFinite(x)||!Number.isFinite(y))return false;
  // An explicit numbered cel lets a strike choose its high/low silhouette.
  const t=Number.isFinite(time)?time:0;
  const index=Number.isSafeInteger(cel)?Math.abs(cel)%2:Math.floor(Math.abs(t)*move.rate)%2;
  const [sx,sy,sw,sh,ox,oy,artWidth]=move.frames[index];
  const unit=width*artWidth/(move.width*sw);
  const p=Math.max(0,Math.min(1,progress));
  let angle=rotation,xStretch=1,yStretch=1;
  const pulse=Math.sin(t*move.rate*Math.PI);
  if(key==='paper')angle+=.055*pulse;
  if(key==='drift')angle+=.035*Math.cos(t*7);
  if(key==='math')angle+=.105*Math.sin(t*8);
  if(key==='coffee')angle+=.043*pulse;
  if(key==='routeWave')yStretch=1+.045*pulse;
  if(key==='quail')angle+=.025*Math.sin(t*14);
  if(phase==='hit'){
    xStretch+=.09*Math.sin(p*Math.PI);
    yStretch+=.1*p;
  }else if(phase==='charge'){
    xStretch+=.025*pulse;yStretch+=.025*pulse;
  }
  ctx.save();
  ctx.translate(x,y);ctx.scale(facing<0?-1:1,1);
  ctx.rotate(angle);ctx.scale(unit*xStretch,unit*yStretch);
  ctx.globalAlpha*=Math.min(1,Math.max(0,alpha));
  ctx.drawImage(sheet,sx,sy,sw,sh,-ox,-oy,sw,sh);
  ctx.restore();
  return true;
}
