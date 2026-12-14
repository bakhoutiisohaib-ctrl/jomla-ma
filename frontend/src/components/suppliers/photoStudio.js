// Local, non-generative tools. No remote model, external URLs, or persisted input.
const stopped = () => new Error('Stopped');
function check(signal) { if (signal.aborted) throw stopped(); }
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export async function firstCopy(items) {
  const keys = new Set();
  for (const [index, item] of items.entries()) {
    if (!item.original?.arrayBuffer || !window.crypto?.subtle) continue;
    const bytes = await item.original.arrayBuffer();
    const key = new Uint8Array(await window.crypto.subtle.digest('SHA-256', bytes)).join('.');
    if (keys.has(key)) return index;
    keys.add(key);
  }
  return -1;
}

async function raster(file, size, signal) {
  check(signal);
  const bitmap = await window.createImageBitmap(file);
  try {
    check(signal);
    const { width, height } = bitmap;
    if (!width || !height || width * height > 25000000 || Math.max(width, height) > 12000) throw Error('Dimensions');
    const scale = Math.min(1, size / Math.max(width, height));
    const c = canvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  } finally { bitmap.close(); }
}

// Fit three colour clusters on the photo border only (deterministic k-means).
// Flood from the outside, not through the whole frame: a pale logo inside the
// product must not turn white just because it resembles the background.
export function cleanBackdrop(pixels, width, height) {
  if (Math.min(width, height) < 24) return false;
  const n = width * height, edge = [];
  for (let x = 0; x < width; x++) edge.push(x, n - width + x);
  for (let y = 1; y < height - 1; y++) edge.push(width * y, width * y + width - 1);
  const rgb = i => [pixels[i*4],pixels[i*4+1],pixels[i*4+2]];
  const centres = [0, 1, 2].map(j => rgb(edge[Math.floor(edge.length * j / 3)]));
  function distance(i, c) {
    const a = i * 4;
    return (pixels[a]-c[0])**2 + (pixels[a+1]-c[1])**2 + (pixels[a+2]-c[2])**2;
  }
  for (let pass = 0; pass < 6; pass++) {
    const sums = centres.map(() => [0,0,0,0]);
    for (const i of edge) {
      let best = 0;
      for (let k = 1; k < 3; k++) if (distance(i, centres[k]) < distance(i, centres[best])) best = k;
      const sum = sums[best];
      for (let k = 0; k < 3; k++) sum[k] += pixels[i*4+k];
      sum[3]++;
    }
    sums.forEach((s, j) => { if (s[3]) centres[j] = s.slice(0, 3).map(v => v / s[3]); });
  }
  const visited = new Uint8Array(n), queue = new Uint32Array(n);
  let end = 0, head = 0, centreHits = 0;
  function add(i) {
    if (visited[i]) return;
    visited[i] = 1;
    const d = Math.min(distance(i,centres[0]),distance(i,centres[1]),distance(i,centres[2]));
    if (d > 1500) return;
    visited[i] = Math.round(254 * Math.min(1,(1500 - d) / 1050)) + 1;
    queue[end++] = i;
  }
  edge.forEach(add);
  if (end < edge.length * .76) return false;
  while (head < end) {
    const i = queue[head++], x = i % width, y = Math.floor(i / width);
    if (x > width*.35 && x < width*.65 && y > height*.35 && y < height*.65) centreHits++;
    if (x) add(i-1);
    if (x < width-1) add(i+1);
    if (y) add(i-width);
    if (y < height-1) add(i+width);
  }
  if (end < n*.12 || end > n*.94 || centreHits > n*.035) return false;
  let changed = 0;
  for (let k = 0; k < end; k++) {
    const i = queue[k], weight = (visited[i]-1)/254;
    for (let j = 0; j < 3; j++) {
      const diff = (255 - pixels[i*4+j]) * weight;
      changed += diff;
      pixels[i*4+j] += diff;
    }
  }
  return changed > n*2;
}

// Estimate exposure from midtones, excluding clipped whites and blacks.
// A single bounded gain per pixel keeps channel ratios and protects highlights.
export function liftShadows(pixels) {
  const histogram = new Uint32Array(256);
  let samples = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const y = (54 * pixels[i] + 183 * pixels[i+1] + 19 * pixels[i+2]) >> 8;
    if (y < 10 || y > 238) continue;
    histogram[y]++;
    samples++;
  }
  if (samples < pixels.length / 400) return false;
  let middle = 0, total = 0;
  while (middle < 255 && (total += histogram[middle]) < samples / 2) middle++;
  const strength = Math.max(0, Math.min(.36, (168 - middle) / 240));
  if (!strength) return false;
  let changed = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const peak = Math.max(pixels[i], pixels[i+1], pixels[i+2]);
    const gain = 1 + strength * (1 - peak / 255);
    for (let j = i; j < i + 3; j++) {
      const before = pixels[j];
      pixels[j] = Math.round(before * gain);
      changed += pixels[j] - before;
    }
  }
  return changed > pixels.length / 4;
}

export async function enhancePhoto(file, signal, kind) {
  const picture = await raster(file, 1600, signal);
  const { width, height } = picture;
  const ctx = picture.getContext('2d');
  const frame = ctx.getImageData(0,0,width,height);
  if (kind === 'light') {
    if (!liftShadows(frame.data)) throw Error('No exposure adjustment needed');
  } else if (kind !== 'photo' || !cleanBackdrop(frame.data,width,height)) {
    throw Error('No reliable background');
  }
  ctx.putImageData(frame,0,0);
  const blob = await new Promise(resolve => picture.toBlob(resolve,'image/jpeg',.94));
  check(signal);
  if (!blob?.size || blob.size > 10 * 1024 * 1024) throw Error('Encoding');
  return new File([blob], 'studio.jpg', { type:'image/jpeg' });
}

export function videoType() {
  if (!window.MediaRecorder?.isTypeSupported || !window.HTMLCanvasElement?.prototype.captureStream) return '';
  return ['video/mp4;codecs=avc1.42E01F','video/webm;codecs=vp8','video/webm'].find(t => window.MediaRecorder.isTypeSupported(t)) || '';
}

// A silent, downloadable local presentation. No video passes the image endpoint.
export async function makeClip(items, signal) {
  const mimeType = videoType();
  if (!mimeType || items.length < 3 || await firstCopy(items) !== -1) throw Error('Inputs');
  const slides = [];
  for (const item of items) slides.push(await raster(item.file, 1280, signal));
  check(signal);
  const frame = canvas(1280,720), ctx = frame.getContext('2d');
  const stream = frame.captureStream(24);
  try {
    const recorder = new window.MediaRecorder(stream,{mimeType,videoBitsPerSecond:4500000});
    const pieces = [];
    return await new Promise((resolve, reject) => {
      let animation, finished = false;
      const start = performance.now(), perSlide = 2200;
      function done(error) {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(animation);
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        if (recorder.state !== 'inactive') recorder.stop();
        if (error || !pieces.length) reject(error || Error('Empty video'));
        else resolve(new Blob(pieces, { type:mimeType.split(';')[0] }));
      }
      const cancel = () => done(stopped());
      const timeout = setTimeout(cancel, perSlide * slides.length + 5000);
      function draw(photo, t, alpha) {
        const scale = Math.min(1190 / photo.width, 630 / photo.height) * (1 + .06*t);
        const w = photo.width*scale, h = photo.height*scale;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0,0,1280,720);
        ctx.drawImage(photo, (1280-w)/2, (720-h)/2, w,h);
      }
      function tick(now) {
        if (signal.aborted || document.hidden) return cancel();
        const t = Math.max(0,now-start) / perSlide, i = Math.floor(t);
        if (i >= slides.length) { if (recorder.state === 'recording') recorder.stop(); return; }
        draw(slides[i],t-i,1);
        if (t-i > .82 && slides[i+1]) draw(slides[i+1],0,(t-i-.82)/.18);
        animation=requestAnimationFrame(tick);
      }
      signal.addEventListener('abort',cancel,{once:true});
      recorder.ondataavailable = e => { if (e.data.size) pieces.push(e.data); };
      recorder.onerror=cancel;
      recorder.onstop=()=>done();
      try { recorder.start(); tick(start); } catch (e) { done(e); }
    });
  } finally { stream.getTracks().forEach(track => track.stop()); }
}
