// Builds banner.png, the mod's preview in its README and the catalog, from the
// mod's own drawings: its X embeds (hooks/embed.ts), its faces, its X logo and
// the Grok Bot icon (hooks/glyphs.ts, hooks/face.ts). The product, people,
// posts and tasks are made up; tools/banner/avatar.jpg is a generated photo
// of no one real.
//
//   node tools/banner/build.mjs [--fonts <dir>] [--app <Grok Bot.app>] [--chrome <path>] [--html-only]
//
// --fonts names a folder holding the Anthropic Sans and Serif variable fonts
// (AnthropicSans-Romans-Variable-*.ttf, AnthropicSerif-Romans-Variable-*.ttf),
// the type of Claude's own apps; without it the banner uses the system's.
//
// The name "Grok Bot" is set in the Grok Bot app's own typeface, X VF (xAI's,
// © SpaceXAI), read from the installed app's app.asar each time (--app, else
// /Applications/Grok Bot.app). The font is never copied into this repository.
// Chrome (or Chromium) draws the screenshot in the post, then the page at
// twice its size into banner.png.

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
const appPath = option('--app') ?? '/Applications/Grok Bot.app'

/** A file inside an Electron app.asar: a JSON index after a small header, then the files' bytes. */
function fromAsar(asar, path) {
  const bytes = readFileSync(asar)
  const headerSize = bytes.readUInt32LE(4)
  const jsonSize = bytes.readUInt32LE(12)
  let entry = JSON.parse(bytes.subarray(16, 16 + jsonSize).toString('utf8'))
  for (const part of path.split('/')) entry = entry.files[part]

  return bytes.subarray(8 + headerSize + Number(entry.offset), 8 + headerSize + Number(entry.offset) + entry.size)
}

const chrome =
  option('--chrome') ??
  process.env.CHROME_PATH ??
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(existsSync)
if (chrome === undefined) throw new Error('No Chrome found: pass --chrome <path> or set CHROME_PATH.')
const work = mkdtempSync(join(tmpdir(), 'grok-bot-banner-'))

/** Draws a page with Chrome into a PNG at `scale`, in light mode whatever the system's appearance. */
function shoot(html, name, width, height, scale, out = join(work, `${name}.png`)) {
  const page = join(work, `${name}.html`)
  writeFileSync(page, html)
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--blink-settings=preferredColorScheme=1', '--hide-scrollbars', `--force-device-scale-factor=${scale}`, `--window-size=${width},${height}`, '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(page).href], { stdio: 'ignore' })

  return out
}

// ---------------------------------------------------------------------------
// Made-up pictures: a person's profile photo (generated, of no one real), and
// her screenshot of the product's bug, drawn here as HTML and captured by Chrome

const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const jpegData = path => `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`
const person = { data: jpegData(join(here, 'avatar.jpg')), width: 192, height: 192 }

// Maya's screenshot of Lumen, a polished notes app, in dark mode: everything turned dark but the
// sidebar, which kept its light-theme text and highlight, so its names all but vanish. She
// circled it in red.
const SHOT_W = 1200
const SHOT_H = 680
// Small line icons, drawn as Lucide-style strokes.
const icon = (d, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const I = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  list: '<path d="M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13"/>',
  check: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
}
const face = (initials, bg) => `<span class="av" style="background:${bg}">${initials}</span>`
const shotHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:${SHOT_W}px;height:${SHOT_H}px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;-webkit-font-smoothing:antialiased;background:#121215;color:#e8e8ec}
.win{position:absolute;inset:0;display:flex;flex-direction:column}
.bar{height:50px;flex:none;display:flex;align-items:center;gap:16px;padding:0 18px;border-bottom:1px solid #25252b;background:#17171b}
.dots{display:flex;gap:8px;margin-right:110px}.dots i{width:13px;height:13px;border-radius:50%;display:block}
.crumbs{display:flex;align-items:center;gap:8px;font-size:14px;color:#8a8a94}.crumbs b{color:#e8e8ec;font-weight:500}
.right{margin-left:auto;display:flex;align-items:center;gap:12px}
.pill{display:flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;background:rgba(63,191,106,.12);color:#7fd99a;font-size:13px;font-weight:500}
.pill i{width:7px;height:7px;border-radius:50%;background:#3fbf6a;display:block}
.stack{display:flex}.stack .av{margin-left:-7px;box-shadow:0 0 0 2px #17171b}
.av{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;flex:none}
.share{height:30px;padding:0 14px;border-radius:8px;background:#7c6cf6;color:#fff;font-size:13.5px;font-weight:600;display:flex;align-items:center}
.ghost{color:#8a8a94;display:flex}
.main{flex:1;display:flex;min-height:0}
/* The bug: the sidebar's colours are still the light theme's, on the dark theme's background. */
.side{width:268px;flex:none;background:#1a1a1f;border-right:1px solid #25252b;padding:14px 12px;display:flex;flex-direction:column;color:#2d2d33}
.ws{display:flex;align-items:center;gap:10px;padding:4px 8px 14px}
.logo{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#6d5cf6,#a24de0);display:flex;align-items:center;justify-content:center;flex:none}
.logo::after{content:"";width:10px;height:10px;border-radius:50%;border:3px solid #fff}
.ws .n{font-size:15px;font-weight:700}.ws .s{font-size:12px}
.find{height:34px;border-radius:8px;background:#212126;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:13.5px;margin-bottom:10px}
.find kbd{margin-left:auto;font:inherit;font-size:12px}
.nav{display:flex;align-items:center;gap:10px;height:32px;padding:0 9px;border-radius:7px;font-size:14.5px}
.nav .c{margin-left:auto;font-size:12.5px}
.nav.on{background:#ebe8fd;color:#4b3cc9;font-weight:600}
.sec{font-size:11.5px;font-weight:600;letter-spacing:.04em;padding:16px 9px 6px;display:flex;justify-content:space-between}
.dot{width:9px;height:9px;border-radius:50%;flex:none;margin:0 4px}
.me{margin-top:auto;display:flex;align-items:center;gap:10px;padding:8px 6px 2px;font-size:14px}
.doc{flex:1;display:flex;flex-direction:column;min-width:0}
.tools{height:44px;flex:none;display:flex;align-items:center;gap:18px;padding:0 48px;color:#7a7a84;border-bottom:1px solid #1f1f24}
.tools .sep{width:1px;height:18px;background:#2a2a30}
.tools .last{margin-left:auto;font-size:13px;color:#6e6e78}
.page{padding:26px 64px 0;overflow:hidden}
.emoji{font-size:40px;line-height:1}
h1{margin-top:10px;font-size:34px;font-weight:700;letter-spacing:-.6px;color:#f3f3f5}
.props{margin-top:16px;display:grid;grid-template-columns:110px 1fr;row-gap:10px;font-size:14px;align-items:center}
.props .k{color:#7a7a84}
.chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:6px;font-size:13px;font-weight:500}
.who{display:flex;align-items:center;gap:8px;color:#d8d8de}.who .av{width:22px;height:22px;font-size:10px}
h2{margin-top:22px;font-size:19px;font-weight:650;color:#f3f3f5}
.todo{margin-top:12px;display:flex;flex-direction:column;gap:10px}
.todo div{display:flex;align-items:center;gap:12px;font-size:15.5px;color:#d4d4da}
.todo s{color:#64646e}
.box{width:18px;height:18px;border-radius:5px;border:1.5px solid #4a4a54;flex:none;position:relative}
.box.done{background:#7c6cf6;border-color:#7c6cf6}
.box.done::after{content:"";position:absolute;left:5px;top:1.5px;width:5px;height:10px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
.callout{margin-top:18px;display:flex;gap:12px;padding:14px 16px;border-radius:10px;background:#1c1b26;border:1px solid #2b2840;font-size:15px;color:#cfcfe0;max-width:720px}
.mark{position:absolute;left:0;top:0}
</style></head><body><div class="win">
<div class="bar"><div class="dots"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div>
<div class="crumbs">Launch <span>/</span> <b>Q1 launch plan</b></div>
<div class="right"><div class="pill"><i></i>Offline · saved</div>
<div class="stack">${face('AP', '#5b8def')}${face('RC', '#e0874f')}${face('JL', '#2fa7a0')}</div>
<div class="share">Share</div><span class="ghost">${icon(I.more)}</span></div></div>
<div class="main"><div class="side">
<div class="ws"><span class="logo"></span><div><div class="n">Lumen</div><div class="s">Acme Inc.</div></div></div>
<div class="find">${icon(I.search, 16)}Search<kbd>⌘K</kbd></div>
<div class="nav">${icon(I.inbox, 17)}Inbox<span class="c">3</span></div>
<div class="nav">${icon(I.star, 17)}Favorites</div>
<div class="nav">${icon(I.clock, 17)}Recent</div>
<div class="sec"><span>Folders</span>${icon(I.plus, 14)}</div>
<div class="nav on">${icon(I.folder, 17)}Launch<span class="c">8</span></div>
<div class="nav">${icon(I.folder, 17)}Product<span class="c">24</span></div>
<div class="nav">${icon(I.folder, 17)}Design<span class="c">16</span></div>
<div class="nav">${icon(I.folder, 17)}Research<span class="c">9</span></div>
<div class="sec"><span>Tags</span></div>
<div class="nav"><span class="dot" style="background:#3a2f22"></span>release</div>
<div class="nav"><span class="dot" style="background:#3a2226"></span>bug</div>
<div class="me">${face('MO', '#c06fb0')}Maya Ortiz</div>
</div><div class="doc">
<div class="tools">${icon(I.bold)}${icon(I.italic)}<span class="sep"></span>${icon(I.list)}${icon(I.check)}<span class="sep"></span>${icon(I.image)}${icon(I.link)}<span class="last">Edited 2 min ago</span></div>
<div class="page">
<div class="emoji">🚀</div>
<h1>Q1 launch plan</h1>
<div class="props">
<span class="k">Status</span><span><span class="chip" style="background:rgba(224,163,47,.16);color:#f0b94f"><span class="dot" style="background:#f0b94f;margin:0"></span>In progress</span></span>
<span class="k">Owner</span><span class="who">${face('AP', '#5b8def')}Ada Park</span>
<span class="k">Due</span><span style="color:#d8d8de">Jan 26, 2027</span>
<span class="k">Tags</span><span><span class="chip" style="background:rgba(124,108,246,.18);color:#b3a9fb">release</span></span>
</div>
<h2>Before launch</h2>
<div class="todo"><div><span class="box done"></span><s>Draft the release notes</s></div>
<div><span class="box done"></span><s>Record the offline mode demo</s></div>
<div><span class="box"></span>Update the pricing page</div></div>
<div class="callout">💡<span>Beta testers get the build two days early. Collect their feedback in <b style="color:#e8e6ff">#launch</b>.</span></div>
</div></div></div></div>
<svg class="mark" width="${SHOT_W}" height="${SHOT_H}" viewBox="0 0 ${SHOT_W} ${SHOT_H}"><path d="M140 86 C 280 76, 300 230, 292 420 C 284 600, 240 664, 132 656 C 24 648, 2 500, 10 320 C 18 150, 56 92, 160 82" fill="none" stroke="#ff3b30" stroke-width="7" stroke-linecap="round"/></svg>
</body></html>`
const shot = { data: `data:image/png;base64,${readFileSync(shoot(shotHtml, 'shot', SHOT_W, SHOT_H, 2)).toString('base64')}`, width: SHOT_W, height: SHOT_H }

// ---------------------------------------------------------------------------
// The X search that finished: bug reports about your product, led by a user's screenshot

const NOW = Date.parse('2026-11-28T18:00:00Z')
const { posts } = resultsOf({
  posts: [
    {
      id: '1900000000000000301',
      url: 'https://x.com/mayaortiz_dev/status/1900000000000000301',
      text: 'Bug in @lumenapp 2.3: switch to dark mode and the sidebar’s folder names basically disappear 🫠 Anyone else?',
      createdAt: '2026-11-27T16:04:00Z',
      author: { name: 'Maya Ortiz', username: 'mayaortiz_dev', verified: 'blue' },
      metrics: { replies: 37, reposts: 22, likes: 412, quotes: 4, bookmarks: 9, views: 18934 },
      media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/darkmode.jpg', alt: 'Lumen in dark mode: the sidebar’s folder names are dark grey on dark grey' }],
      isBestMatch: true,
    },
  ],
})
const CARD_W = 600
const first = embedSvg({
  post: posts[0],
  width: CARD_W,
  avatar: person,
  media: [shot],
  quotedAvatar: null,
  quotedMedia: [],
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

// The Grok Bot app's own face, for its name: the one @font-face its CSS names XVF.
const grokFontUrl = (() => {
  const asar = join(appPath, 'Contents', 'Resources', 'app.asar')
  if (!existsSync(asar)) return null
  const index = JSON.parse(readFileSync(asar).subarray(16, 16 + readFileSync(asar).readUInt32LE(12)).toString('utf8'))
  const name = Object.keys(index.files.dist.files.renderer.files.assets.files).find(one => /^X-VF-.*\.woff2$/.test(one))
  if (name === undefined) return null
  const out = join(work, 'X-VF.woff2')
  writeFileSync(out, fromAsar(asar, `dist/renderer/assets/${name}`))

  return pathToFileURL(out).href
})()
if (grokFontUrl === null) console.warn(`No Grok Bot app at ${appPath}: the name falls back to the system font.`)

const fontFaces =
  (grokFontUrl === null ? '' : `@font-face{font-family:"XVF";src:url("${grokFontUrl}") format("woff2");font-weight:200 800}`) +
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
// found as X draws it, and Claude's answer. Beside it, the name, what it does, and the tasks pane:
// that same search first, then one at work and one off X.
const W = 1252
const CHAT_W = CARD_W + 44
const PROMPT_H = 44
const CHAT_H = 22 + PROMPT_H + 18 + 24 + 12 + first.height + 16 + 44 + 22
const H = Math.max(640, CHAT_H + 2 * 40)
const CHAT_TOP = Math.round((H - CHAT_H) / 2)
const status = shimmerSvg('Searching X for feature requests', 220, 0.9)
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
:root{--stage:#F9F7F4;--card:#fff;--text:#141413;--muted:#73726C;--hair:rgba(31,30,29,.10);--bubble:#F0EEE6;--sans:"Anthropic Sans",-apple-system,sans-serif;--serif:"Anthropic Serif",Georgia,serif}
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;background:var(--stage);font-family:var(--sans);color:var(--text);-webkit-font-smoothing:antialiased;overflow:hidden;position:relative}
.side{position:absolute;left:64px;top:0;bottom:0;width:${W - 64 - 48 - CHAT_W - 64}px;display:flex;flex-direction:column;justify-content:center}
.name{display:flex;align-items:center;gap:16px;font-family:"XVF",-apple-system,sans-serif;font-weight:600;font-size:52px;letter-spacing:-1.2px;line-height:1}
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
.ask div{max-width:600px;background:var(--bubble);border-radius:18px;padding:11px 16px;font-size:15px;line-height:22px}
.tool{display:flex;align-items:center;gap:9px;margin-top:18px;height:24px;font-size:14.5px}
.tool .who{font-weight:600}
.tool .sep{color:var(--muted)}
.tool .t{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tool .took{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.post{margin-top:12px;line-height:0}
.reply{margin-top:16px;font-size:15px;line-height:22px}
.reply code{font-family:"SF Mono",Menlo,monospace;font-size:13.5px;background:#F0EEE6;border-radius:5px;padding:1px 5px}
</style></head><body>
<div class="side">
  <div class="name">${img(grokBotIcon(54), 54, 54, 'class="icon"')}Grok Bot</div>
  <div class="line">Ask Claude for anything on X, or ask Grok by name. Your Grok Bot does the work, and the posts it finds come back the way X shows them.</div>
  <div class="more">
    <div class="cap">Grok Bot tasks</div>
    <div class="card tasks">
      ${row(img(xLogo(18), 18, 18, 'style="margin:3px"'), 'Bug reports about Lumen this week', 'Found 9 posts; 6 show the dark-mode sidebar', '1m 19s')}
      ${row(img(faceSvg(24, 'r1', 3.4), 24, 24), 'Feature requests for Lumen this month', img(status.source, status.width, status.height), '0:42')}
      ${row(img(faceStill(24, 'r3'), 24, 24), 'Second opinion on the 2.4 roadmap', 'Good plan; fix dark mode before new features', '2m 04s')}
    </div>
  </div>
</div>
<div class="card chat">
  <div class="ask"><div>Ask Grok for bug reports about Lumen on X this week</div></div>
  <div class="tool">${img(xLogo(18), 18, 18)}<span class="who">Grok Bot</span><span class="sep">·</span><span class="t">Bug reports about Lumen this week</span><span class="took">1m 19s</span></div>
  <div class="post">${img(first.source, first.width, first.height)}</div>
  <div class="reply">Grok found 9 bug reports this week. Six are this one: in dark mode the sidebar keeps its light-theme text. Want me to fix it in <code>Sidebar.tsx</code>?</div>
</div>
</body></html>`

if (args.includes('--html-only')) {
  const page = join(work, 'banner.html')
  writeFileSync(page, html)
  console.log(page)
  process.exit(0)
}
console.log(shoot(html, 'banner', W, H, 2, join(root, 'banner.png')))
