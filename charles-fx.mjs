import {moveByKind} from './roster.mjs';
import {drawInfiniteScale} from './charles-scale.mjs';

const green='#7fee64', white='#e3e5e1', black='#040804';
export const modalInk=[green,white,'#285736'];
const unit=x=>Math.max(0,Math.min(1,x));

function path(c,points) {
  c.beginPath(); c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
}
function face(c,points,fill,edge,width=2) {
  path(c,points);c.closePath();c.fillStyle=fill;c.fill();
  if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke();}
}
function seam(c,points,color,width=2) {
  path(c,points);c.lineWidth=width;c.strokeStyle=color;c.stroke();
}

// An oblique projection leaves the front clear enough to read the trapped face.
// Its interlocking lid halves separate along their stepped mating edge.
function backWall(c) {
  face(c,[-94,-154,-28,-183,94,-156,94,-14,-28,-40,-94,-11],'rgba(6,27,15,.62)',green,3);
  seam(c,[-28,-182,-28,-40,-93,-11],'#508352',2);
  face(c,[-94,-11,-28,-40,94,-14,28,14],'#112c20',green,3);
  for(let k=1;k<4;k++){
    const f=k/4;
    seam(c,[-94+66*f,-11-29*f,28+66*f,14-28*f],'#3b6847',1.7);
  }
}
const join=[-61,-169,-8,-158,-24,-151,30,-140,56,-147];
const reverseJoin=[56,-147,30,-140,-24,-151,-8,-158,-61,-169];
function frontWall(c,open) {
  const travel=open*29;
  face(c,[-94,-154,28,-128,28,14,-94,-11],'rgba(79,218,115,.11)',green,3);
  face(c,[28,-128,94,-156,94,-14,28,14],'rgba(44,143,78,.28)',green,3);
  // Opaque rails at the base outline the cube against bright stage floors.
  face(c,[-94,-20,28,5,94,-22,94,-14,28,14,-94,-11],'#1d3c28',green,2.5);
  for(const [x,y] of [[-94,-154],[28,-128],[94,-156]]){
    seam(c,[x,y,x,y+17],white,4);
    seam(c,[x,y+126,x,y+141],green,5);
  }
  c.save();c.translate(-travel,-travel*.55);
  face(c,[-94,-154,...join,28,-128],'#69bd5e',black,3);
  seam(c,[-94,-154,28,-128,55,-140],white,2.8);c.restore();
  c.save();c.translate(travel,-travel*.72);
  face(c,[-28,-183,94,-156,...reverseJoin],'#315841',green,3);
  seam(c,[-59,-171,-28,-183,90,-157],'#c8fab8',2.5);c.restore();
  seam(c,[-83,-134,-83,-144,-61,-140],white,2);
  seam(c,[81,-32,81,-24,64,-17],green,2);
}

function closure(f,reduced) {
  const duration=moveByKind.get('sandbox').stun;
  const shut=unit(Math.min((duration-f.sandboxed+1)/6, f.sandboxed/7));
  return reduced ? .98 : Math.sin(shut*Math.PI*.5);
}
export function sandboxScale(f,reduced) {
  return f.sandboxed>0?1-.43*closure(f,reduced):1;
}
function cage(c,f,front,reduced) {
  const shut=closure(f,reduced), cameraScale=f.visualScale??1;
  const size=(1.22-.22*shut)*cameraScale;
  c.save(); c.translate(f.x,f.y); c.scale(size,size*1.21);
  c.globalAlpha*=.40+.60*shut;
  if(front)frontWall(c,1-shut); else backWall(c);
  c.restore();
}
export function drawCharlesBackdrop(c,match,clock,reduced) {
  for(const f of match.fighters){
    if(f.action?.kind==='infiniteScale')drawInfiniteScale(c,f,clock,reduced);
    if(f.sandboxed>0)cage(c,f,false,reduced);
  }
}
export function drawSandboxFront(c,f,reduced) {
  if(f.sandboxed>0)cage(c,f,true,reduced);
}

function cubeSeed(c,t,charge=1) {
  c.save();c.scale(charge,charge);
  // Detached lid catches the light one frame ahead of the body.
  c.translate(0,27);c.scale(.41,.41);backWall(c);frontWall(c,.19+.13*Math.cos(t*12));
  c.restore();
}
export function drawSandboxShot(c,t,returned=false) {
  if(!returned){
    for(let i=0;i<3;i++){
      const x=-26-i*17, y=-8+i*7;
      seam(c,[x-22,y,x-7,y,x-2,y-3],'#76eab8',3-i*.55);
    }
  }
  cubeSeed(c,t);
}
export function drawSandboxCast(c,t,frame,start) {
  if(frame<start)cubeSeed(c,t,.3+.52*unit(frame/start));
}
