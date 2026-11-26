// Plays the Grok Bot app's own face engine in its `working` state and records
// keyframes: the body outline and each eye's outline, resampled to fixed points.
const [enginePath, outPath, state, seedArg] = process.argv.slice(2)
const m = await import(enginePath)
const { writeFileSync } = await import('node:fs')
const face = m.P({ body: 'sphere' })
const machine = m.__machine(face, state, { seed: Number(seedArg ?? 7), isCompact: true, isResting: false })
const look = m.__look('#ffffff', '#000000')
const SIZE = 40, FPS = 10, STEP = 1 / 60, EYE_POINTS = 14
const nums = s => s.trim().split(/[\s,]+/).map(Number)

function parsePolys(d) {
  // Eye paths are polylines: M x y L x y ... Z, one per eye.
  return d.split('Z').map(part => {
    const pts = []
    const re = /[ML]\s*(-?[\d.]+)[\s,](-?[\d.]+)/g
    let r
    while ((r = re.exec(part))) pts.push([+r[1], +r[2]])
    return pts
  }).filter(p => p.length >= 3)
}
function resample(pts, n) {
  // Start at the point straight right of the centroid, go round counterclockwise, even steps along the outline.
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length
  let area = 0
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1] }
  const ring = area < 0 ? [...pts].reverse() : [...pts]
  let start = 0, best = Infinity
  ring.forEach((p, i) => { const ang = Math.atan2(p[1] - cy, p[0] - cx); const d = Math.abs(ang); if (d < best && p[0] > cx) { best = d; start = i } })
  const loop = [...ring.slice(start), ...ring.slice(0, start)]
  const segs = loop.map((p, i) => { const q = loop[(i + 1) % loop.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) })
  const total = segs.reduce((a, b) => a + b, 0)
  const out = []
  for (let k = 0; k < n; k++) {
    let target = (k / n) * total, i = 0
    while (i < segs.length - 1 && target > segs[i]) { target -= segs[i]; i++ }
    const p = loop[i], q = loop[(i + 1) % loop.length], t = segs[i] ? target / segs[i] : 0
    out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
  }
  return out
}
const frames = []
let t = 0, nextKey = 0, lastClip = null
const boundaries = []
const TOTAL = 40
while (t < TOTAL) {
  machine.advance(STEP); face.advance(STEP); t += STEP
  if (machine.clip !== lastClip) { boundaries.push(frames.length); lastClip = machine.clip }
  if (t + 1e-9 >= nextKey) {
    nextKey += 1 / FPS
    const svg = m.O(face.frame(), look, SIZE, 'g')
    const paths = [...svg.matchAll(/<path d="([^"]*)" fill="([^"]*)"/g)].map(r => ({ d: r[1], fill: r[2] }))
    const body = paths.find(p => p.fill === '#ffffff')?.d ?? ''
    const eyeD = paths.filter(p => p.fill === '#000000').map(p => p.d).join('')
    const eyes = parsePolys(eyeD)
    frames.push({ clip: machine.clip, body, eyes: eyes.map(e => resample(e, EYE_POINTS)), eyeCount: eyes.length })
  }
}
writeFileSync(outPath, JSON.stringify({ fps: FPS, size: SIZE, boundaries, frames }))
console.log('frames', frames.length, 'boundaries', boundaries, 'eye counts', [...new Set(frames.map(f => f.eyeCount))], 'body samples', frames[0].body.slice(0, 90), '|', frames[60].body.slice(0, 90))
console.log('clips', [...new Set(frames.map(f => f.clip))].join(' '))
