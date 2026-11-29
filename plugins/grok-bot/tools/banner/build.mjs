// Builds banner.png, the mod's preview in its README and the catalog, from the
// mod's own drawings: its X embeds (hooks/embed.ts), its faces, its X logo and
// the Grok Bot icon (hooks/glyphs.ts, hooks/face.ts). The product, people,
// posts and tasks are made up; tools/banner/avatar.jpg is a generated photo
// of no one real.
//
//   node tools/banner/build.mjs [--fonts <dir>] [--chrome <path>] [--html-only]
//
// --fonts names a folder holding the Anthropic Sans and Serif variable fonts
// (AnthropicSans-Romans-Variable-*.ttf, AnthropicSerif-Romans-Variable-*.ttf),
// the type of Claude's own apps; without it the banner uses the system's.
// Chrome (or Chromium) draws the page at twice its size into banner.png.

import { registerHooks } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// The hooks import each other without extensions, as the engine allows; Node needs them.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      for (const ext of ['.ts', '.tsx']) {
        const url = new URL(specifier + ext, context.parentURL)
        if (existsSync(fileURLToPath(url))) return next(url.href, context)
      }
    }

    return next(specifier, context)
  },
})

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const hook = name => import(pathToFileURL(join(root, 'hooks', name)).href)
const { embedSvg } = await hook('embed.ts')
const { resultsOf } = await hook('protocol.ts')
const { faceStill, grokBotIcon, xLogo } = await hook('glyphs.ts')
const { faceSvg } = await hook('face.ts')
const { shimmerSvg } = await hook('shimmer.ts')

const args = process.argv.slice(2)
const option = name => {
  const at = args.indexOf(name)

  return at < 0 ? null : (args[at + 1] ?? null)
}
const fontsDir = option('--fonts')

// ---------------------------------------------------------------------------
// Made-up pictures: a person's profile photo (generated, of no one real), a
// product's logo, and a screenshot of the product, drawn here

const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const jpegData = path => `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`
const person = { data: jpegData(join(here, 'avatar.jpg')), width: 192, height: 192 }
const logo = {
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><defs>` +
      `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b5bf0"/><stop offset="1" stop-color="#8b3fe0"/></linearGradient></defs>` +
      `<rect width="96" height="96" fill="url(#g)"/><circle cx="48" cy="48" r="22" fill="none" stroke="#fff" stroke-width="7"/>` +
      `<circle cx="48" cy="48" r="9" fill="#ffd38a"/></svg>`,
  ),
  width: 96,
  height: 96,
}
// Lumen's release card: the app's editor with its new offline badge.
const release = {
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 50 1200 300"><defs>` +
      `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b5bf0"/><stop offset="1" stop-color="#8b3fe0"/></linearGradient></defs>` +
      `<rect width="1200" height="520" fill="url(#bg)"/>` +
      `<rect x="120" y="70" width="960" height="450" rx="22" fill="#fbfaf7"/><rect x="120" y="70" width="240" height="450" rx="22" fill="#f0eee6"/><rect x="340" y="70" width="20" height="450" fill="#f0eee6"/>` +
      `<rect x="150" y="112" width="120" height="14" rx="7" fill="#8b3fe0" fill-opacity=".55"/>` +
      `<rect x="150" y="150" width="170" height="12" rx="6" fill="#141413" fill-opacity=".18"/><rect x="150" y="180" width="150" height="12" rx="6" fill="#141413" fill-opacity=".18"/>` +
      `<rect x="150" y="210" width="160" height="12" rx="6" fill="#141413" fill-opacity=".18"/><rect x="150" y="240" width="130" height="12" rx="6" fill="#141413" fill-opacity=".18"/>` +
      `<text x="400" y="150" font-family="-apple-system,Helvetica,sans-serif" font-size="40" font-weight="700" fill="#141413">Launch checklist</text>` +
      `<rect x="400" y="190" width="520" height="12" rx="6" fill="#141413" fill-opacity=".14"/><rect x="400" y="220" width="560" height="12" rx="6" fill="#141413" fill-opacity=".14"/>` +
      `<rect x="400" y="250" width="440" height="12" rx="6" fill="#141413" fill-opacity=".14"/><rect x="400" y="300" width="500" height="12" rx="6" fill="#141413" fill-opacity=".14"/>` +
      `<rect x="400" y="330" width="380" height="12" rx="6" fill="#141413" fill-opacity=".14"/>` +
      `<rect x="860" y="104" width="186" height="46" rx="23" fill="#e3f6e8"/><circle cx="888" cy="127" r="8" fill="#2f9e55"/>` +
      `<text x="906" y="135" font-family="-apple-system,Helvetica,sans-serif" font-size="22" font-weight="600" fill="#1f7a3d">Offline · saved</text></svg>`,
  ),
  width: 1200,
  height: 300,
}

// ---------------------------------------------------------------------------
// The X search that finished: a feature request for your product, quoting its release post

const NOW = Date.parse('2026-11-28T18:00:00Z')
const { posts } = resultsOf({
  posts: [
    {
      id: '1900000000000000301',
      url: 'https://x.com/mayaortiz_dev/status/1900000000000000301',
      text: 'One request for @lumenapp: let me pin a folder so it always syncs first. I’d use it every day 🙏',
      createdAt: '2026-11-27T16:04:00Z',
      author: { name: 'Maya Ortiz', username: 'mayaortiz_dev', verified: 'blue' },
      metrics: { replies: 48, reposts: 96, likes: 1288, quotes: 12, bookmarks: 142, views: 58410 },
      quoted: {
        id: '1900000000000000300',
        url: 'https://x.com/lumenapp/status/1900000000000000300',
        text: 'Lumen 2.3 is here ✨ Offline mode and a faster editor.',
        createdAt: '2026-11-26T17:00:00Z',
        author: { name: 'Lumen', username: 'lumenapp', verified: 'business' },
        media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/release.jpg', alt: 'The Lumen editor, saved offline' }],
      },
      isBestMatch: true,
    },
  ],
})
const CARD_W = 600
const first = embedSvg({
  post: posts[0],
  width: CARD_W,
  avatar: person,
  media: [],
  quotedAvatar: logo,
  quotedMedia: [release],
  offsetMinutes: -480,
  now: NOW,
  actions: false,
  bar: true,
  id: 'b1',
})

// ---------------------------------------------------------------------------
// The page

const img = (source, w, h, extra = '') => `<img src="${svgData(source)}" width="${w}" height="${h}" alt="" ${extra}/>`
const esc = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const fontFaces =
  fontsDir === null
    ? ''
    : readdirSync(fontsDir)
        .filter(name => /^Anthropic(Sans|Serif)-Romans-Variable.*\.ttf$/.test(name))
        .map(name => `@font-face{font-family:"${name.startsWith('AnthropicSans') ? 'Anthropic Sans' : 'Anthropic Serif'}";src:url("${pathToFileURL(join(resolve(fontsDir), name)).href}");font-weight:300 800}`)
        .join('')

/** A task row of the pane's list, as the pane draws it. */
const row = (lead, title, meta, time) => `
  <div class="row">
    <div class="lead">${lead}</div>
    <div class="body"><div class="title">${esc(title)}</div><div class="meta">${meta}</div></div>
    <div class="time">${time}</div>
  </div>`

// The story, top to bottom in one chat: what you ask, the task Claude hands Grok Bot, the post it
// found as X draws it, and Claude's answer. Beside it, the name, what it does, and two more tasks.
const W = 1252
const CHAT_W = CARD_W + 44
const PROMPT_H = 44
const CHAT_H = 22 + PROMPT_H + 18 + 24 + 12 + first.height + 16 + 44 + 22
const H = Math.max(640, CHAT_H + 2 * 40)
const CHAT_TOP = Math.round((H - CHAT_H) / 2)
const status = shimmerSvg('Searching X for bug reports', 220, 0.9)
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
:root{--stage:#F9F7F4;--card:#fff;--text:#141413;--muted:#73726C;--hair:rgba(31,30,29,.10);--bubble:#F0EEE6;--sans:"Anthropic Sans",-apple-system,sans-serif;--serif:"Anthropic Serif",Georgia,serif}
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;background:var(--stage);font-family:var(--sans);color:var(--text);-webkit-font-smoothing:antialiased;overflow:hidden;position:relative}
.side{position:absolute;left:64px;top:0;bottom:0;width:${W - 64 - 48 - CHAT_W - 64}px;display:flex;flex-direction:column;justify-content:center}
.name{display:flex;align-items:center;gap:14px;font-family:var(--serif);font-size:54px;letter-spacing:-.8px;line-height:1}
.icon{border-radius:22.5%;box-shadow:0 0 0 1px rgba(31,30,29,.14),0 3px 10px rgba(40,32,20,.10)}
.line{margin-top:18px;font-size:19px;line-height:1.45;color:var(--muted)}
.more{margin-top:34px}
.more .cap{font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-bottom:8px}
.card{background:var(--card);border-radius:14px;box-shadow:0 11px 30px rgba(40,32,20,.13);outline:.75px solid var(--hair)}
.tasks{padding:2px 18px}
.row{display:flex;align-items:center;gap:12px;padding:12px 0}
.row + .row{border-top:.75px solid var(--hair)}
.row .lead{width:24px;height:24px;flex:none}
.row .body{flex:1;min-width:0}
.row .title{font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .meta{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;height:17px;display:flex;align-items:center}
.row .time{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.chat{position:absolute;right:64px;top:${CHAT_TOP}px;width:${CHAT_W}px;padding:22px}
.ask{display:flex;justify-content:flex-end}
.ask div{max-width:470px;background:var(--bubble);border-radius:18px;padding:11px 16px;font-size:15px;line-height:22px}
.tool{display:flex;align-items:center;gap:9px;margin-top:18px;height:24px;font-size:14.5px}
.tool .who{font-weight:600}
.tool .sep{color:var(--muted)}
.tool .t{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tool .took{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.post{margin-top:12px;line-height:0}
.reply{margin-top:16px;font-size:15px;line-height:22px}
</style></head><body>
<div class="side">
  <div class="name">${img(grokBotIcon(54), 54, 54, 'class="icon"')}Grok Bot</div>
  <div class="line">Ask Claude for anything on X, or ask Grok by name. Your Grok Bot does the work, and the posts it finds come back the way X shows them.</div>
  <div class="more">
    <div class="cap">More tasks</div>
    <div class="card tasks">
      ${row(img(faceSvg(24, 'r1', 3.4), 24, 24), 'Bug reports about Lumen this week', img(status.source, status.width, status.height), '0:42')}
      ${row(img(faceStill(24, 'r3'), 24, 24), 'Second opinion on the 2.4 roadmap', 'Good plan; ship pinned folders first', '2m 04s')}
    </div>
  </div>
</div>
<div class="card chat">
  <div class="ask"><div>Ask Grok to find feature requests for Lumen on X this month</div></div>
  <div class="tool">${img(xLogo(18), 18, 18)}<span class="who">Grok Bot</span><span class="sep">·</span><span class="t">Feature requests for Lumen this month</span><span class="took">1m 19s</span></div>
  <div class="post">${img(first.source, first.width, first.height)}</div>
  <div class="reply">Grok found 23 requests this month. Pinned folders come up the most, led by Maya’s post with 1.2K likes.</div>
</div>
</body></html>`

const work = mkdtempSync(join(tmpdir(), 'grok-bot-banner-'))
const page = join(work, 'banner.html')
writeFileSync(page, html)
if (args.includes('--html-only')) {
  console.log(page)
  process.exit(0)
}

const chrome =
  option('--chrome') ??
  process.env.CHROME_PATH ??
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(existsSync)
if (chrome === undefined) throw new Error('No Chrome found: pass --chrome <path> or set CHROME_PATH.')
const out = join(root, 'banner.png')
// Light, whatever the system's appearance: the mod's drawings follow the page's color scheme.
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--blink-settings=preferredColorScheme=1', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${W},${H}`, '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(page).href], { stdio: 'ignore' })
console.log(out)
