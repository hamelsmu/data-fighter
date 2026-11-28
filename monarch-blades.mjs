// Grip centers in normalized cel coordinates, with each blade's angle in degrees.
// Angles and wrists follow the fighter transform, including mirrored and airborne poses.
const crossed=[[.66,.25,-22],[.31,.29,159]];
const stride=[[.25,.43,132],[.74,.41,33]];
const crouch=[[.43,.92,172],[.78,.45,-23]];
const stab=[[.96,.13,-7],[.28,.33,153]];
const kick=[[.14,.23,-38],[.24,.21,147]];
const cast=[[.95,.11,-22],[.14,.54,112]];
const jump=[[.14,.47,158],[.83,.53,12]];
const command=[[.91,.14,-32],[.12,.50,110]];
const guard=[[.52,.14,-55],[.68,.23,25]];
const grab=[[.94,.14,-20],[.18,.47,150]];
const slam=[[.43,.88,71],[.78,.32,115]];
const lunge=[[.83,.16,-7],[.21,.27,160]];
const upper=[[.64,.05,-69],[.34,.45,153]];
const grips=[crossed,stride,crouch,stab,kick,cast,jump,guard,command,stride,guard,guard,crouch,kick,grab,slam,crouch,crossed,crossed,command,cast,lunge,upper];
function blade(c,x,y,angle){
  c.save();c.translate(x,y);c.rotate(angle*Math.PI/180);
  // Two bevels taper into a hooked fang. Leave the fist visible over the grip.
  c.strokeStyle='#21192e';c.lineWidth=2.2;c.lineJoin='round';
  c.beginPath();c.moveTo(5,-4);c.lineTo(16,-9);c.lineTo(37,-6);c.quadraticCurveTo(53,-6,67,-17);
  c.quadraticCurveTo(50,4,26,7);c.lineTo(16,4);c.lineTo(11,8);c.closePath();
  c.fillStyle='#b9c3da';c.fill();c.stroke();
  c.beginPath();c.moveTo(13,1);c.lineTo(41,-3);c.lineTo(64,-14);c.quadraticCurveTo(49,2,26,5);c.closePath();
  c.fillStyle='#514871';c.fill();
  c.strokeStyle='#d8bdff';c.lineWidth=2;c.beginPath();c.moveTo(8,-7);c.lineTo(9,6);c.stroke();
  c.restore();
}
export function drawMonarchBlades(ctx,frameIndex,frame,pivot){
  for(const [u,v,angle] of grips[frameIndex])blade(ctx,(u-pivot)*frame.w,(v-1)*frame.h,angle);
}
