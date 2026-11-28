import {loadArtImage} from './artwork.mjs';

// The order is shared by the host and guest when a room uses automatic selection.
export const VENUES = [
  {id:'aie', name:'AI Engineer World’s Fair', location:'Moscone West, San Francisco', edition:'2026', url:'./venue-aie.webp', roof:'./venue-aie-roof.webp', source:'https://ai.engineer/worldsfair/2026'},
  {id:'jupyter', name:'JupyterCon', location:'Paradise Point, San Diego', edition:'2025', url:'./venue-jupyter.webp', roof:'./venue-jupyter-roof.webp', source:'https://events.linuxfoundation.org/jupytercon/'},
  {id:'pydata', name:'PyData Berlin', location:'Berlin Congress Center', edition:'2024', url:'./venue-pydata.webp', roof:'./venue-pydata-roof.webp', source:'https://2024.pycon.de/'},
  {id:'council', name:'Data Council', location:'Scottish Rite Center, Oakland', edition:'2025', url:'./venue-council.webp', roof:'./venue-council-roof.webp', source:'https://www.aicouncil.com/past-events/2025'}
];
const byId = new Map(VENUES.map(venue => [venue.id, venue]));
const width = 1280, height = 720;

export function paintVenuePreview(image, detail, id) {
  const venue = byId.get(id);
  image.hidden = !venue;
  if (venue) {
    if (image.getAttribute('src') !== venue.url) image.src = venue.url;
  } else {
    image.removeAttribute('src');
  }
  detail.textContent = venue ? venue.location + ' · ' + venue.edition : 'Chosen at match start';
}

export function resolveVenue(id, seed = 0) {
  if (byId.has(id)) return id;
  return VENUES[(seed >>> 0) % VENUES.length].id;
}

export function preloadVenue(id = 'aie') {
  const venue = byId.get(resolveVenue(id));
  // Decode the chosen venue's upper floor ahead of a possible launch.
  const ground=loadArtImage(venue.url);
  loadArtImage(venue.roof);
  return ground?.promise ?? Promise.resolve(false);
}

// Each light follows a fixture in the commissioned stage painting.
const fixtures = {
  aie: {rgb:'255,185,111', points:[[.064,.751,13],[.223,.751,12],[.777,.751,12],[.945,.751,13]]},
  jupyter: {rgb:'255,221,151', points:[[.21,.06,19],[.48,.06,18],[.80,.06,19]]},
  pydata: {rgb:'255,227,171', points:[[.243,.22,13],[.453,.22,12],[.639,.22,12]]},
  council: {rgb:'255,191,92', points:[[.203,.315,27],[.797,.315,27],[.110,.126,13],[.890,.126,13]]}
};
function lightFixtures(ctx, id, time) {
  const {rgb,points}=fixtures[id];
  ctx.globalCompositeOperation='screen';
  for (let i=0;i<points.length;i++) {
    const [u,v,r]=points[i], x=u*width, y=v*height;
    const intensity=.052+.028*Math.sin(time*(1+i*.037)+i*1.92);
    const halo=ctx.createRadialGradient(x,y,0,x,y,r);
    halo.addColorStop(0,'rgba('+rgb+','+intensity+')');
    halo.addColorStop(1,'rgba('+rgb+',0)');
    ctx.fillStyle=halo;
    ctx.fillRect(x-r,y-r,r*2,r*2);
  }
}

const fallbackColors = {aie:'#a8cacf', jupyter:'#eea259', pydata:'#f0c15f', council:'#70cbc4'};
function drawLoadingStage(ctx, venue) {
  ctx.fillStyle='#191d2d';ctx.fillRect(0,0,width,height);
  const accent=fallbackColors[venue.id];
  ctx.fillStyle='#0c1120';ctx.fillRect(255,87,770,254);
  ctx.fillStyle=accent;ctx.fillRect(255,87,770,4);
  ctx.textAlign='center';ctx.font='bold 34px system-ui,sans-serif';
  ctx.fillText(venue.name,640,218);
  ctx.fillStyle='#bdc3cb';ctx.font='17px system-ui,sans-serif';
  ctx.fillText(venue.location+'  ·  '+venue.edition,640,254);
  for (let i=0;i<14;i++) {
    const x=28+i*96;
    ctx.fillStyle=i%3===0?'#353a4e':'#282d40';
    ctx.beginPath();ctx.ellipse(x,409+(i%3)*5,13,15,0,0,Math.PI*2);ctx.fill();
    ctx.fillRect(x-17,423+(i%3)*5,34,24);
  }
  ctx.fillStyle='#131725';ctx.fillRect(0,449,width,15);
  const floor=ctx.createLinearGradient(0,464,0,height);
  floor.addColorStop(0,'#343443');floor.addColorStop(1,'#242333');
  ctx.fillStyle=floor;ctx.fillRect(0,464,width,height-464);
}

export function drawVenue(ctx, time=0, {venue, seed, cameraX=width/2, reducedMotion=false, stageLevel=0}={}) {
  const id=resolveVenue(venue,seed), selected=byId.get(id);
  const upper=stageLevel===1 ? loadArtImage(selected.roof) : null;
  const asset=upper?.ready?upper:loadArtImage(selected.url);
  ctx.save();
  if (!asset?.ready) {
    drawLoadingStage(ctx,selected);
  } else {
    const image=asset.image;
    const focus=reducedMotion ? 0 : Math.max(-1,Math.min(1,(cameraX-width/2)/(width/2)));
    ctx.translate(-8-focus*5,-4.5);ctx.scale(1.0125,1.0125);
    const scale=Math.max(width/image.naturalWidth,height/image.naturalHeight);
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
    ctx.drawImage(image,(width-w)/2,(height-h)/2,w,h);
    if (!reducedMotion && !upper?.ready) lightFixtures(ctx,id,time);
  }
  ctx.restore();
}
