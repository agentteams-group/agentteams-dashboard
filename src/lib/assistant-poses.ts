import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { builtInAvatarCatalog } from './avatars';
import { readAvatarPreset } from './avatar-storage';

// Anchors in a 100 × 100 portrait. Never guess facial features on an upload.
type Face = [number, number, number, number, number, number];
const animals: Face[] = [
  [37,58,67,58,54,75], [36,53,69,52,54,68], [33,55,68,55,51,70],
  [37,62,64,62,51,76], [30,41,76,40,53,72], [37,55,69,55,54,72],
  [36,51,67,51,52,68], [35,47,68,47,53,69], [38,52,73,50,56,62],
  [29,39,71,36,51,58], [35,52,72,51,53,72], [35,54,70,54,52,73],
  [40,52,71,50,57,64], [35,51,69,50,53,69], [35,49,68,49,53,66],
  [27,34,74,33,51,54],
];
const faces: Record<string,Face> = {
  ...Object.fromEntries(animals.map((face,i) => ['animal-' + (i+1),face])),
  'pixelbot-1':[29,42,71,42,50,75], 'pixelbot-2':[29,42,71,42,50,76],
  'pixelbot-3':[25,42,75,42,50,75], 'pixelbot-4':[29,38,71,38,50,75],
  'pixelbot-5':[29,38,71,38,50,79], 'pixelbot-6':[25,38,75,38,50,71],
  'model-girl-claude':[38,44,62,38,53,53], 'model-girl-deepseek':[40,48,61,43,52,57],
  'model-girl-gemini':[41,44,61,40,53,53], 'model-girl-glm':[40,45,61,40,52,54],
  'model-girl-gpt':[41,49,62,43,54,58], 'model-girl-grok':[40,48,62,42,54,59],
  'model-girl-kimi':[42,44,62,40,54,54], 'model-girl-qwen':[40,45,64,42,54,56],
};
const pixelFaces = new Set(Object.entries(faces).filter(([id]) => id.startsWith('pixelbot-')).map(([,face]) => face));
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
let anchors: Promise<Map<string,Face>> | undefined;
async function indexPresets() {
  const map = new Map<string,Face>();
  await Promise.all(builtInAvatarCatalog('agent').presets.map(async ({ id }) => {
    const data = await readAvatarPreset(id).catch(() => null);
    if (data && faces[id]) map.set(digest(data), faces[id]);
  }));
  return map;
}

// A single, state-independent atlas lets every client interrupt a yawn locally.
// Rows are read left to right: 0..2 blink, 3..5 yawn, 6..11 typing, 12..15 left, 16..19 right.
const side = 96;
function pose(base: Buffer, face: Face | undefined, frame: number) {
  const busy = frame >= 6 && frame < 12;
  const turn = face && frame >= 12 ? (frame < 16 ? -1 : 1) * [0.16,0.46,0.82,1][frame % 4] : 0;
  const yaw = frame >= 3 && frame <= 5 ? [0.32,0.68,1][frame-3] : 0;
  const blink = yaw || frame === 2 || frame === 10 ? 1 : frame === 1 || frame === 9 ? 0.55 : 0;
  const shift = busy ? [-1,0,1,2,1,0][frame-6] : 0;
  const nod = busy ? [0,2,1,3,2,0][frame-6] : 0;
  const pixel = face && pixelFaces.has(face);
  const centerX = face ? (face[0]+face[2])*.48 : 0;
  const eyeY = face ? (face[1]+face[3])*.48 : 0;
  const span = face ? (face[2]-face[0])*.96 : 0;
  const pixels = Buffer.allocUnsafe(base.length);
  for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
    // Turn the face inside a soft oval. The eyes lead the cheeks and nose,
    // while pixels outside the head retain their original coordinates.
    if (pixel && !busy) {
      // Move lit cells by one grid column. Eyes lead the mouth by one beat.
      const eyes = y >= 23 && y < 49;
      const mouth = y >= 63 && y < 81;
      const step = (eyes && Math.abs(turn) >= .46) || (mouth && Math.abs(turn) >= .82) ? Math.sign(turn)*8 : 0;
      const sx = x-step;
      const light = (px:number,py:number) => px >= 0 && px < side && base[(py*side+px)*4+1] > 90;
      const lit = light(sx,y) && (!eyes || !blink || Math.abs(y-40) <= 2);
      const src = lit ? y*side+sx : light(x,y) ? (y%8+8)*side+x : y*side+x;
      pixels.writeUInt32LE(base.readUInt32LE(src*4),(y*side+x)*4);
      continue;
    }
    if (turn) {
      const dx = x-centerX, dy = y-eyeY;
      const distance = Math.hypot(dx/Math.min(43,span*1.26), (dy-2)/Math.min(40,span*1.25));
      const fade = Math.min(1,Math.max(0,(1-distance)*1.8));
      const weight = fade*fade*(3-2*fade);
      const lead = Math.exp(-dy*dy/65) * (Math.sign(turn)*Math.sqrt(Math.abs(turn))-turn);
      const u = x - weight * (turn*Math.min(7,span*.21) + lead*5);
      const v = y + weight * (turn*dx*.055 + Math.abs(turn)*.9);
      const ix = Math.floor(u), iy = Math.floor(v);
      const a = u-ix, b = v-iy;
      if (weight && ix >= 0 && iy >= 0 && ix+1 < side && iy+1 < side) {
        for (let c=0; c<4; c++) {
          const p = (iy*side+ix)*4+c, q = p+side*4;
          pixels[(y*side+x)*4+c] = Math.round((1-b)*((1-a)*base[p]+a*base[p+4]) + b*((1-a)*base[q]+a*base[q+4]));
        }
        continue;
      }
    }
    const sx = Math.min(side-1,Math.max(0,x-shift));
    let sy = y - nod;
    if (face && blink) {
      for (const i of [0,2]) {
        const radius = Math.min(12,(face[2]-face[0]) * .36);
        const dy = sy - face[i+1]*.96;
        const weight = Math.max(0,Math.min(1,2 - 2*Math.abs(sx-face[i]*.96)/radius));
        const lid = 0.55 * (1 - 0.92 * blink * weight);
        const t = Math.abs(dy)/radius;
        if (t < 1) sy += Math.sign(dy)*radius*((t < lid ? t*.55/lid : .55+(t-lid)*.45/(1-lid))-t);
      }
    }
    const src = (Math.max(0,Math.min(side-1,Math.round(sy)))*side+sx)*4;
    pixels.writeUInt32LE(base.readUInt32LE(src),(y*side+x)*4);
  }
  let art = '';
  if (yaw) {
    const cx = face ? face[4]*.96 : 49;
    const cy = face ? face[5]*.96 - nod : 72;
    const r = face ? Math.min(8,(face[2]-face[0])*.21) : 7;
    if (face) art += `<g transform="translate(${cx} ${cy}) scale(${r*yaw})">
      <ellipse rx=".82" ry="1.18" fill="#472334" stroke="#301626" stroke-width=".14"/>
      <ellipse cy=".65" rx=".57" ry=".34" fill="#ef8794"/></g>`;
    // Raised mitten covers the lower lip. Logos and unknown portraits only get the gesture.
    art += `<g transform="translate(${cx+4} ${cy+8+30*(1-yaw)}) rotate(-22)">
      <path d="M-9 23L-9 8Q-17 0 -12 -3Q-10 -5 -7 -1V-8Q-6 -13 -2 -10Q2 -15 5 -10Q11 -11 11 -5V5Q11 11 7 14V23Z" fill="#fff6e4" stroke="#483340" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M-2 -9V-3M5 -9V-3" stroke="#9d7965" stroke-width="1.6" stroke-linecap="round"/></g>
      <path d="M73 ${29-yaw*11}h12l-12 13h12" fill="none" stroke="#fff" stroke-linejoin="round" stroke-linecap="round" stroke-width="5"/>
      <path d="M73 ${29-yaw*11}h12l-12 13h12" fill="none" stroke="#364569" stroke-linejoin="round" stroke-linecap="round" stroke-width="3"/>`;
  }
  if (busy) {
    const left = frame % 2 === 0;
    // A slim silver keyboard with two staggered rows and a space bar.
    const keys = [0,1].map(row => Array.from({length:10},(_,i) => {
      const pressed = row === 1 && i === (left ? 2 : 7);
      const x = 14 + i*6.9 - row*1.5;
      const y = 76 + row*5.6 + (pressed ? .9 : 0);
      return `<rect x="${x}" y="${y}" width="5.5" height="4.3" rx="1" fill="${pressed ? '#21dbaf' : '#fff'}" stroke="#7f8790" stroke-width=".8"/>`;
    }).join('')).join('');
    art = `<path d="M15 73H81Q84 73 85 76L90 91Q91 95 86 95H10Q5 95 6 91L11 76Q12 73 15 73Z" fill="#969da6" stroke="#424954" stroke-width="1.8"/>
      <path d="M15 73H81Q84 73 85 76L89 89Q90 92 86 92H10Q6 92 7 89L11 76Q12 73 15 73Z" fill="#d2d6da" stroke="#f5f6f7" stroke-width="1.2"/>
      ${keys}
      <g fill="white" stroke="#7f8790" stroke-width=".8">
        <rect x="11" y="87" width="8" height="4" rx="1"/><rect x="20.5" y="87" width="8" height="4" rx="1"/>
        <rect x="30" y="87" width="36" height="4" rx="1"/>
        <rect x="67.5" y="87" width="8" height="4" rx="1"/><rect x="77" y="87" width="8" height="4" rx="1"/>
      </g>
      <g fill="#fff7e9" stroke="#413045" stroke-width="2.3">
        <ellipse cx="${26+shift}" cy="${left ? 75 : 68}" rx="10" ry="6.5"/>
        <ellipse cx="${70+shift}" cy="${left ? 68 : 75}" rx="10" ry="6.5"/></g>`;
  }
  return { pixels, art };
}

async function render(source: Buffer, key: string, legacy?: Buffer | null) {
  const face = (await (anchors ??= indexPresets())).get(key);
  const resize = (data: Buffer, page = 0) => sharp(data,{ page }).resize(side,side).toColourspace('srgb').ensureAlpha().raw().toBuffer();
  const base = await resize(source);
  // Reuse detected eyelids for custom portraits when the optional renderer is installed.
  const closed = !face && legacy?.length ? await resize(legacy,2).catch(() => null) : null;
  const layers: Parameters<ReturnType<typeof sharp>['composite']>[0] = [];
  for (let frame=0; frame<20; frame++) {
    const { pixels, art } = pose(closed && ((frame >= 2 && frame <= 5) || frame === 10) ? closed : base,face,frame);
    const position = { left:frame%4*side, top:Math.floor(frame/4)*side };
    layers.push({ ...position, input:pixels, raw:{width:side,height:side,channels:4} });
    if (art) layers.push({ ...position, input:Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">${art}</svg>`) });
  }
  return sharp({ create:{width:side*4,height:side*5,channels:4,background:'#00000000'} }).composite(layers).png().toBuffer();
}

const cache = new Map<string,Promise<Buffer>>();
export function assistantPoses(source: Buffer, legacy?: Buffer | null) {
  const id = digest(source);
  const key = id + (legacy?.length ? ':blink' : '');
  const cached = cache.get(key);
  if (cached) return cached;
  const result = render(source,id,legacy).catch(error => { cache.delete(key); throw error; });
  if (cache.size >= 48) cache.delete(cache.keys().next().value!);
  cache.set(key,result);
  return result;
}
