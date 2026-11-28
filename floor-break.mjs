import {loadArtImage} from './artwork.mjs';
import {VENUES} from './venues.mjs';

const roofByVenue=new Map(VENUES.map(venue=>[venue.id,venue.roof]));

const materials={
  aie:     {deck:'#778b9c', trim:'#accacf', beam:'#263945', edge:'#7a9aa4', stone:'#727d81', shade:'#37474d', bar:'#c38b55', light:'#ffd08b'},
  jupyter: {deck:'#bd793d', trim:'#f5ba73', beam:'#593c2c', edge:'#b48654', stone:'#91847a', shade:'#4d4443', bar:'#a07952', light:'#ffda93'},
  pydata:  {deck:'#c78766', trim:'#f6c197', beam:'#694d46', edge:'#c09472', stone:'#b9aa98', shade:'#63584d', bar:'#b1845d', light:'#ffdaa8'},
  council: {deck:'#88543c', trim:'#d8a06c', beam:'#354644', edge:'#b59962', stone:'#928077', shade:'#504444', bar:'#aa8360', light:'#ffdb94'}
};
const ink='#24282e';
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value));
const noise=n=>{const v=Math.sin(n*83.749+192.71)*43758.545;return v-Math.floor(v);};

function path(c,points){
  c.beginPath();c.moveTo(points[0],points[1]);
  for(let n=2;n<points.length;n+=2)c.lineTo(points[n],points[n+1]);
}
function shape(c,points,color,stroke,width=1){
  path(c,points);c.closePath();c.fillStyle=color;c.fill();
  if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
}
function line(c,points,color,width){
  path(c,points);c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function rect(c,x,y,w,h,fill){c.fillStyle=fill;c.fillRect(x,y,w,h);}

function railing(c,x,end,key,m){
  const space=155;
  for(let post=Math.floor(x/space)*space;post<end;post+=space){
    if(key==='council'){
      // Low cast-bronze balustrade matches the Oakland terrace.
      shape(c,[post,-13,post,-47,post+space,-47,post+space,-14],m.beam);
      for(let n=0;n<3;n++){
        const u=post+15+n*44;
        line(c,[u,-30,u+16,-43,u+36,-29,u+18,-17,u,-30],m.edge,2.7);
      }
    }else if(key==='pydata'){
      shape(c,[post,-15,post,-43,post+space,-43,post+space,-15],'rgba(150,196,198,.39)');
      line(c,[post+11,-19,post+31,-39,post+50,-39],m.trim,2);
      line(c,[post+122,-38,post+100,-17],m.edge,1.6);
    }else if(key==='jupyter'){
      line(c,[post+5,-17,post+space-3,-50],m.beam,4.6);
      line(c,[post+6,-50,post+space-3,-18],m.edge,3);
    }else{
      line(c,[post,-36,post+space,-36],m.edge,2.2);
      line(c,[post,-24,post+space,-24],m.edge,1.7);
    }
    shape(c,[post-4,-15,post-4,-61,post+3,-60,post+6,-15],m.beam,ink,1.5);
    line(c,[post+1,-55,post+2,-16],m.edge,2.2);
  }
  rect(c,x,-59,end-x,5.8,m.beam);rect(c,x,-60,end-x,2.4,m.trim);
}

function deck(c,x,end,key,m){
  const width=end-x;
  // The cutaway keeps the same walking surface as the painted upper venue.
  shape(c,[x,-15,end,-15,end,4,x,4],m.deck);
  const art=loadArtImage(roofByVenue.get(key));
  if(art?.ready){
    const {image}=art,w=image.naturalWidth,h=image.naturalHeight;
    c.save();c.beginPath();c.rect(x,-15,width,19);c.clip();
    for(let tile=Math.floor(x/640)*640;tile<end;tile+=640)
      c.drawImage(image,w*.14,h*.89,w*.72,h*.07,tile,-15,640,19);
    c.restore();
  }
  for(let u=Math.floor(x/113)*113;u<end;u+=113)line(c,[u,-15,u-22,3],m.shade,1.5);
  rect(c,x,2,width,8,m.deck);rect(c,x,1,width,2.8,m.trim);rect(c,x,9,width,3,ink);
  // Composite face: membrane, concrete, reinforcing run and soffit.
  const aggregate=c.createLinearGradient(0,12,0,56);
  aggregate.addColorStop(0,m.trim);aggregate.addColorStop(.11,m.stone);
  aggregate.addColorStop(.64,m.stone);aggregate.addColorStop(1,m.shade);
  rect(c,x,12,width,44,aggregate);rect(c,x,50,width,8,m.shade);
  for(let joint=Math.ceil(x/187)*187;joint<end;joint+=187){
    // Formwork seams distinguish intact bays before the body removes one.
    line(c,[joint-1,11,joint+1,32,joint,51],m.shade,2.8);
    line(c,[joint+2,13,joint+4,31,joint+3,47],m.trim,1.3);
  }
  rect(c,x,56,width,5,ink);rect(c,x,60,width,4,m.edge);rect(c,x,64,width,6,m.beam);
  for(let u=Math.floor(x/95)*95;u<end;u+=95){
    const seed=Math.floor(u/95),shade=noise(seed+14);
    shape(c,[u,49,u+12,47,u+25,51,u+37,45,u+47,46,u+47,52,u,53],m.shade);
    for(let n=0;n<5;n++){
      const a=u+7+noise(seed*19+n)*78,b=16+noise(seed*5+n+222)*27,s=1.8+noise(seed*2+n+316)*4.7;
      shape(c,[a,b,a+s*1.8,b-s*.3,a+s*1.4,b+s*.6,a+s*.3,b+s*.75],n%3?m.shade:m.trim);
    }
    if(shade>.35){
      line(c,[u+25,13,u+22,21,u+25,23,u+20,31],m.shade,1.5);
    }
  }
  // Exposed rolled steel runs beneath the slab. Ceiling lights hang below it.
  rect(c,x,70,width,6,m.beam);rect(c,x,75,width,3,m.edge);
  for(let u=Math.floor(x/198)*198;u<end;u+=198){
    shape(c,[u-14,76,u+46,76,u+38,85,u+12,89,u+9,101,u-2,101],m.beam,ink,1.8);
    line(c,[u+1,79,u+38,79,u+12,85],m.edge,2);
    if(Math.abs(Math.floor(u/198))%2===0){
      rect(c,u+77,76,3,12,m.beam);rect(c,u+115,76,3,12,m.beam);
      shape(c,[u+68,88,u+123,88,u+130,95,u+65,95],m.beam,ink,1.5);
      rect(c,u+69,94,55,3,m.light);
    }
  }
}

const seamY=[-78,-15,-2,11,19,30,38,48,59,68,77,90,110];
const seamSpread=[.94,.94,1.1,1,.91,.98,.79,.86,.67,.76,.60,.71,.66];
function seam(center,side,radius){
  return seamY.map((y,i)=>[center+side*(radius*seamSpread[i]+(i>1?noise(i*17+side)*8:0)),y]);
}
function brokenSide(c,cut,side,m){
  const points=cut.slice(2,11);
  for(let i=1;i<points.length;i++){
    const [x,y]=points[i],[px,py]=points[i-1],d=side*(i%3===0?15:8);
    shape(c,[px,py,x,y,x+d,y-2,px+d*1.15,py-2],i%3===0?m.trim:m.shade);
    line(c,[px,py,x,y],i<2?m.trim:ink,i<2?2.8:2);
  }
  // Rods project from two separate levels of the exposed aggregate.
  for(const i of [4,7]){
    const [x,y]=cut[i],d=-side;
    const rod=[x+side*5,y,x+d*13,y-1,x+d*24,y+(i===4?-8:5),x+d*36,y+(i===4?-9:7)];
    line(c,rod,ink,4.7);line(c,rod.map((v,k)=>k%2?v-1:v),m.bar,2.1);
  }
  const [x,y]=cut[3];
  line(c,[x,y,x+side*15,y+5,x+side*30,y+1,x+side*47,y+3,x+side*59,y],m.shade,2);
}

function fragments(c,x,age,m){
  if(age>=48)return;
  c.save();c.translate(x,0);c.globalAlpha*=clamp((48-age)/10,0,1);
  for(let i=0;i<17;i++){
    const side=i%2?1:-1,rand=noise(i+108),large=i<5;
    const dx=side*((large?53:24)+rand*67+age*(2.6+noise(i+204)*4.1));
    const upward=i<9?8.2+rand*6:i<13?1+rand*3:-1-rand*3;
    const dy=(i<9?7:53)-age*upward+age*age*.14;
    const w=i<2?47+rand*22:large?22+rand*15:5+rand*7,h=i<2?18+rand*10:large?12+rand*9:5+rand*4;
    c.save();c.translate(dx,dy);c.rotate(side*(rand*.65+age*(large?.045:.12)));
    shape(c,[-w,-h*.4,-w*.55,-h,w*.77,-h*.76,w,h*.28,w*.1,h,-w*.72,h*.66],m.stone,ink,large?2.5:1.6);
    shape(c,[-w,-h*.4,-w*.55,-h,w*.77,-h*.76,w*.42,-h*.26,-w*.72,0],i<3?m.deck:m.trim);
    shape(c,[-w*.71,h*.65,w*.11,h,w,h*.29,w*.63,-h*.12,w*.22,h*.26],m.shade);
    if(i<2){
      // A piece of the actual paving comes up with the slab. Its wearing
      // layer, concrete underside and trailing bent bar stay together.
      shape(c,[-w,-h*.43,-w*.76,-h*1.1,w*.79,-h*1.1,w*.92,-h*.71,-w*.66,-h*.38],m.deck,ink,1.7);
      line(c,[-w*.77,-h*1.1,w*.78,-h*1.1],m.trim,2.8);
      const rod=[w*.34,h*.62,w*.66,h*.91,w*1.12,h*.84,w*1.33,h*1.11];
      line(c,rod,ink,4.5);line(c,rod,m.bar,2.1);
    }else if(large)line(c,[-w*.74,-h*.44,w*.65,-h*.64],m.trim,2.5);
    c.restore();
  }
  c.restore();
}

// World coordinates; y marks the front walking edge of the upper deck. The
// caller retains the hole's world x after the original impact effect expires.
export function drawFloorCrossSection(c,{x=0,y,width=1280,venue='aie',breakX,age=0,reducedMotion=false,detail}){
  const key=Object.hasOwn(materials,venue)?venue:'aie',m=materials[key],end=x+width;
  const broken=Number.isFinite(breakX),radius=150*(reducedMotion?1:.64+.36*clamp(age/5,0,1));
  c.save();c.translate(0,y);c.lineJoin='round';c.lineCap='round';
  const bounds=broken?[[-1,x],[1,end]]:[[0,x]];
  for(const [side,outer] of bounds){
    const cut=side?seam(breakX,side,radius):null;
    if(cut && (side<0 && cut[0][0]<=x-35 || side>0 && cut[0][0]>=end+35))continue;
    c.save();
    if(cut){
      const pts=[outer,-78,...cut.flat(),outer,110];
      path(c,pts);c.closePath();c.clip();
    }
    const left=side>0?Math.max(x,breakX+radius*.52):x;
    const right=side<0?Math.min(end,breakX-radius*.52):end;
    if(detail!=='foreground')railing(c,left,right,key,m);
    deck(c,left,right,key,m);
    c.restore();
    if(cut)brokenSide(c,cut,side,m);
  }
  if(detail!=='foreground' && broken && !reducedMotion)fragments(c,breakX,age,m);
  c.restore();
}
