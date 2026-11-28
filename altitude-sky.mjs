import {loadArtImage} from './artwork.mjs';

// Each quadrant is the upper atmosphere above the matching rooftop painting.
const quadrant = {aie:0, jupyter:1, pydata:2, council:3};
export const preloadUpperSky = () => loadArtImage('./altitude-sky.webp');

export function drawUpperSky(ctx, {venue, x, y, width, height}) {
  const sky = preloadUpperSky();
  if (!sky?.ready) return false;
  const {image} = sky;
  const panel = quadrant[venue] ?? 0;
  const w = image.naturalWidth / 2, h = image.naturalHeight / 2;
  // Skip the seam texel so subpixel sampling cannot show the adjacent sky.
  ctx.drawImage(image,(panel % 2)*w+1,Math.floor(panel / 2)*h+1,w-2,h-2,x,y,width,height);
  return true;
}
