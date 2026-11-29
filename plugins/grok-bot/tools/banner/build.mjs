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
// her screenshot of the product's bug, drawn here

const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const jpegData = path => `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`
const person = { data: jpegData(join(here, 'avatar.jpg')), width: 192, height: 192 }

// Maya's screenshot of Lumen in dark mode: the editor turned dark, but the sidebar kept its
// light-theme text and highlight, so its folders all but vanish. She circled it in red.
const SHOT_W = 1200
const SHOT_H = 640
const shotHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:${SHOT_W}px;height:${SHOT_H}px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,sans-serif;-webkit-font-smoothing:antialiased;background:#0e0e10}
.win{position:absolute;inset:0;background:#17171a;display:flex;flex-direction:column}
.bar{height:52px;flex:none;display:flex;align-items:center;padding:0 20px;border-bottom:1px solid #2a2a2f;background:#1f1f23;position:relative}
.dots{display:flex;gap:9px}.dots i{width:14px;height:14px;border-radius:50%;display:block}
.bar .title{position:absolute;left:0;right:0;text-align:center;font-size:16px;font-weight:600;color:#d9d9de}
.pill{margin-left:auto;display:flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:#16301f;color:#7fd99a;font-size:14px;font-weight:600;position:relative}
.pill i{width:9px;height:9px;border-radius:50%;background:#3fbf6a;display:block}
.main{flex:1;display:flex;min-height:0}
.side{width:290px;flex:none;background:#202024;border-right:1px solid #2a2a2f;padding:20px 14px}
/* the bug: the light theme's text and highlight, left behind on a dark sidebar */
.brand{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700;color:#2b2b30;padding:0 10px 18px}
.brand b{width:26px;height:26px;border-radius:7px;background:linear-gradient(135deg,#5b5bf0,#8b3fe0);display:flex;align-items:center;justify-content:center}
.brand b::after{content:"";width:10px;height:10px;border-radius:50%;border:3px solid #fff}
.search{height:36px;border-radius:9px;background:#2a2a2f;color:#34343a;font-size:15px;display:flex;align-items:center;padding:0 12px;margin-bottom:20px}
.sec{font-size:12px;font-weight:700;letter-spacing:.06em;color:#303036;text-transform:uppercase;padding:0 10px 8px}
.item{display:flex;align-items:center;gap:11px;height:38px;padding:0 10px;border-radius:8px;font-size:16.5px;color:#2e2e34}
.item .n{margin-left:auto;font-size:14px;color:#2e2e34}
.item.on{background:#e3e0f9;color:#3b2fb8;font-weight:600}
.fi{width:17px;height:14px;border-radius:2px 3px 3px 3px;background:#2e2e34;flex:none}
.item.on .fi{background:#8f84ee}
.doc{flex:1;padding:40px 56px;min-width:0}
.doc h1{font-size:36px;font-weight:700;color:#f2f2f0;letter-spacing:-.5px}
.meta{margin-top:10px;font-size:15px;color:#8b8b93}
.doc p{margin-top:22px;font-size:18px;line-height:1.6;color:#c9c9cf;max-width:700px}
.todo{margin-top:20px;display:flex;flex-direction:column;gap:14px}
.todo div{display:flex;align-items:center;gap:13px;font-size:18px;color:#c9c9cf}
.todo s{color:#6d6d75}
.box{width:21px;height:21px;border-radius:6px;border:1.5px solid #55555d;flex:none}
.box.done{background:#6b6bf2;border-color:#6b6bf2;position:relative}
.box.done::after{content:"";position:absolute;left:6px;top:2px;width:6px;height:11px;border:solid #fff;border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}
.mark{position:absolute;left:0;top:0}
</style></head><body><div class="win">
<div class="bar"><div class="dots"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div>
<div class="title">Q1 launch plan</div><div class="pill"><i></i>Offline · saved</div></div>
<div class="main"><div class="side">
<div class="brand"><b></b>Lumen</div><div class="search">Search notes</div>
<div class="sec">Folders</div>
<div class="item"><span class="fi"></span>Inbox<span class="n">12</span></div>
<div class="item on"><span class="fi"></span>Launch<span class="n">8</span></div>
<div class="item"><span class="fi"></span>Product<span class="n">24</span></div>
<div class="item"><span class="fi"></span>Research<span class="n">9</span></div>
<div class="item"><span class="fi"></span>Journal<span class="n">31</span></div>
<div class="item"><span class="fi"></span>Archive<span class="n">57</span></div>
</div><div class="doc">
<h1>Q1 launch plan</h1><div class="meta">Edited just now · Saved on this Mac</div>
<p>Ship 2.3 on the 26th with offline mode front and center. Beta testers get the build two days early.</p>
<div class="todo"><div><span class="box done"></span><s>Draft the release notes</s></div>
<div><span class="box done"></span><s>Record the offline mode demo</s></div>
<div><span class="box"></span>Update the pricing page</div>
<div><span class="box"></span>Email the beta testers</div></div>
</div></div></div>
<svg class="mark" width="${SHOT_W}" height="${SHOT_H}" viewBox="0 0 ${SHOT_W} ${SHOT_H}"><path d="M150 96 C 290 88, 318 220, 306 400 C 296 560, 250 612, 140 604 C 30 596, 4 470, 12 300 C 20 140, 60 100, 168 92" fill="none" stroke="#ff3b30" stroke-width="7" stroke-linecap="round"/></svg>
</body></html>`
const shot = { data: `data:image/png;base64,${readFileSync(shoot(shotHtml, 'shot', SHOT_W, SHOT_H, 1)).toString('base64')}`, width: SHOT_W, height: SHOT_H }

// ---------------------------------------------------------------------------
// The X search that finished: a user's screenshot of your product's bug

const NOW = Date.parse('2026-11-28T18:00:00Z')
const { posts } = resultsOf({
  posts: [
    {
      id: '1900000000000000301',
      url: 'https://x.com/mayaortiz_dev/status/1900000000000000301',
      text: 'Is it just me or is the @lumenapp sidebar unreadable in dark mode since 2.3? Folder names are basically invisible 🫠',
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
      ${row(img(xLogo(18), 18, 18, 'style="margin:3px"'), 'Posts showing Lumen’s dark mode broken', 'Found 6 posts; all show the sidebar unreadable', '1m 19s')}
      ${row(img(faceSvg(24, 'r1', 3.4), 24, 24), 'Feature requests for Lumen this month', img(status.source, status.width, status.height), '0:42')}
      ${row(img(faceStill(24, 'r3'), 24, 24), 'Second opinion on the 2.4 roadmap', 'Good plan; fix dark mode before new features', '2m 04s')}
    </div>
  </div>
</div>
<div class="card chat">
  <div class="ask"><div>Ask Grok for posts showing Lumen’s dark mode looking broken</div></div>
  <div class="tool">${img(xLogo(18), 18, 18)}<span class="who">Grok Bot</span><span class="sep">·</span><span class="t">Posts showing Lumen’s dark mode broken</span><span class="took">1m 19s</span></div>
  <div class="post">${img(first.source, first.width, first.height)}</div>
  <div class="reply">Grok found 6 posts, and every screenshot shows the same bug: in dark mode the sidebar keeps its light-theme text. Want me to fix it in <code>Sidebar.tsx</code>?</div>
</div>
</body></html>`

if (args.includes('--html-only')) {
  const page = join(work, 'banner.html')
  writeFileSync(page, html)
  console.log(page)
  process.exit(0)
}
console.log(shoot(html, 'banner', W, H, 2, join(root, 'banner.png')))
