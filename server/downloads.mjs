const moveClip = 'show-me-the-prompt.mp4';
export const publicClips = ['taunts.mp4', 'full-demo.mp4'];
export const previewFiles = ['social-card.jpg', 'robots.txt'];
export const clips = [moveClip, 'source-break.mp4', ...publicClips];

export function downloadHeaders(pathname) {
  const name=clips.find(clip=>pathname==='/'+clip);
  if(!name)return {};
  return {'Content-Disposition': 'attachment; filename="' + (name==='source-break.mp4'?moveClip:name) + '"'};
}
