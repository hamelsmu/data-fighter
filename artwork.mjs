const images = new Map();
const retryDelayMs = 15000;

// Rendering can continue with the loading art while this promise settles. A
// failed request gets a cooldown because these lookups also run at frame rate.
export function loadArtImage(url, {retryNow = false} = {}) {
  const cached = images.get(url);
  if (cached && (!cached.retryAt || (!retryNow && Date.now() < cached.retryAt))) return cached;
  if (typeof Image === 'undefined') return null;

  const image = new Image();
  const entry = {image, ready:false, retryAt:0, promise:null};
  images.set(url, entry);
  image.decoding = 'async';
  entry.promise = new Promise(resolve => {
    const finish = success => {
      image.onload = image.onerror = null;
      entry.ready = success;
      if (!success) entry.retryAt = Date.now() + retryDelayMs;
      resolve(success);
    };
    image.onload = async () => {
      try {
        if (image.decode) await image.decode();
        finish(image.naturalWidth > 0 && image.naturalHeight > 0);
      } catch {
        finish(false);
      }
    };
    image.onerror = () => finish(false);
    image.src = url;
  });
  return entry;
}
