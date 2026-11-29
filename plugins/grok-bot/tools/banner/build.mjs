// Builds banner.png, the mod's preview in its README and the catalog, from the
// mod's own drawings: its X embeds (hooks/embed.ts), its faces, its X logo and
// the Grok Bot icon (hooks/glyphs.ts, hooks/face.ts). The account, posts and
// tasks are made up, as in the tests.
//
//   node tools/banner/build.mjs [--fonts <dir>] [--chrome <path>] [--html-only]
//
// --fonts names a folder holding the Anthropic Sans and Serif variable fonts
// (AnthropicSans-Romans-Variable-*.ttf, AnthropicSerif-Romans-Variable-*.ttf),
// the type of Claude's own apps; without it the banner uses the system's.
// Chrome (or Chromium) draws the page at twice its size into banner.png.

import { registerHooks } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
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
// Made-up pictures: a profile picture and a launch photo, drawn here

const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const avatarOf = (initials, from, to) => ({
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
      `<rect width="96" height="96" fill="url(#g)"/><text x="48" y="61" text-anchor="middle" font-family="-apple-system,Helvetica,sans-serif" font-size="38" font-weight="600" fill="#fff">${initials}</text></svg>`,
  ),
  width: 96,
  height: 96,
})
const launchPhoto = {
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="500" viewBox="0 0 1200 500"><defs>` +
      `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2a4a"/><stop offset=".55" stop-color="#3a3f8f"/><stop offset="1" stop-color="#e07a5f"/></linearGradient>` +
      `<radialGradient id="glow" cx=".72" cy=".38" r=".5"><stop offset="0" stop-color="#ffd38a" stop-opacity=".85"/><stop offset="1" stop-color="#ffd38a" stop-opacity="0"/></radialGradient></defs>` +
      `<rect width="1200" height="500" fill="url(#bg)"/><rect width="1200" height="500" fill="url(#glow)"/>` +
      `<rect x="700" y="90" width="380" height="320" rx="26" fill="#ffffff" fill-opacity=".14" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>` +
      `<rect x="730" y="126" width="200" height="16" rx="8" fill="#fff" fill-opacity=".7"/><rect x="730" y="162" width="320" height="12" rx="6" fill="#fff" fill-opacity=".35"/>` +
      `<rect x="730" y="188" width="280" height="12" rx="6" fill="#fff" fill-opacity=".35"/><rect x="730" y="214" width="300" height="12" rx="6" fill="#fff" fill-opacity=".35"/>` +
      `<rect x="730" y="346" width="140" height="40" rx="20" fill="#ffd38a"/>` +
      `<text x="90" y="250" font-family="-apple-system,Helvetica,sans-serif" font-size="112" font-weight="700" fill="#fff" letter-spacing="-3">Lumen 2.0</text>` +
      `<text x="94" y="318" font-family="-apple-system,Helvetica,sans-serif" font-size="38" fill="#fff" fill-opacity=".82">Offline mode · New editor · 3× faster sync</text></svg>`,
  ),
  width: 1200,
  height: 500,
}

// ---------------------------------------------------------------------------
// The X search that finished: two posts about a made-up launch

const NOW = Date.parse('2026-11-28T18:00:00Z')
const { posts } = resultsOf({
  posts: [
    {
      id: '1900000000000000301',
      url: 'https://x.com/adapark/status/1900000000000000301',
      text: 'Lumen 2.0 is out today 🎉 Offline mode, a brand new editor, and sync that is 3× faster. Free for 30 days at lumen.app',
      createdAt: '2026-11-27T16:04:00Z',
      author: { name: 'Ada Park', username: 'adapark', verified: 'blue' },
      metrics: { replies: 234, reposts: 612, likes: 4329, quotes: 88, bookmarks: 282, views: 247223 },
      media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/launch.jpg', alt: 'Lumen 2.0' }],
      isBestMatch: true,
    },
    {
      id: '1900000000000000302',
      url: 'https://x.com/ruicosta/status/1900000000000000302',
      text: 'Moved our whole team to Lumen 2.0 this morning. Offline mode alone was worth the switch.',
      createdAt: '2026-11-27T19:40:00Z',
      author: { name: 'Rui Costa', username: 'ruicosta', verified: null },
      metrics: { replies: 18, reposts: 41, likes: 506, quotes: 3, bookmarks: 27, views: 30112 },
    },
  ],
})
const CARD_W = 560
const embedOf = (post, avatar, media, id) =>
  embedSvg({ post, width: CARD_W, avatar, media, quotedAvatar: null, quotedMedia: [], offsetMinutes: -480, now: NOW, actions: false, bar: true, id })
const first = embedOf(posts[0], avatarOf('AP', '#5b8def', '#9b6cf0'), [launchPhoto], 'b1')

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
    ${time === null ? '' : `<div class="time">${time}</div>`}
    <div class="open">Open</div>
  </div>`

// Both cards centred on the space under the title.
const DETAIL_H = 18 + 22 + 14 + first.height + 20
const LIST_H = 18 + 40 + 10 + 3 * 61 + 8
const BODY_TOP = 150
const BODY_H = 1252 * 0 + 694 - BODY_TOP - 34
const DETAIL_TOP = Math.round(BODY_TOP + (BODY_H - DETAIL_H) / 2)
const LIST_TOP = Math.round(BODY_TOP + (BODY_H - LIST_H) / 2)
const status = shimmerSvg('Reading the replies', 260, 0.9)
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
:root{--stage:#F9F7F4;--card:#fff;--text:#141413;--muted:#73726C;--hair:rgba(31,30,29,.10);--sans:"Anthropic Sans",-apple-system,sans-serif;--serif:"Anthropic Serif",Georgia,serif}
*{box-sizing:border-box;margin:0}
body{width:1252px;height:694px;background:var(--stage);font-family:var(--sans);color:var(--text);-webkit-font-smoothing:antialiased;overflow:hidden}
.head{position:absolute;top:34px;left:0;right:0;text-align:center}
.name{display:inline-flex;align-items:center;gap:14px;font-family:var(--serif);font-size:48px;letter-spacing:-.6px;line-height:1}
.name img{border-radius:9px}
.line{margin-top:12px;font-size:18.5px;color:var(--muted)}
.card{position:absolute;background:var(--card);border-radius:12px;box-shadow:0 11px 30px rgba(40,32,20,.13);outline:.75px solid var(--hair)}
.detail{left:60px;top:${DETAIL_TOP}px;width:${CARD_W + 40}px;padding:18px 20px 20px}
.detail .top{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.detail .top .t{font-size:15px;font-weight:500;flex:1}
.detail .top .took{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.detail .posts{display:flex;flex-direction:column;gap:12px}
.detail .fade{position:absolute;left:0;right:0;bottom:0;height:56px;background:linear-gradient(rgba(255,255,255,0),#fff);border-radius:0 0 12px 12px}
.list{left:${60 + CARD_W + 40 + 36}px;top:${LIST_TOP}px;width:${1252 - 60 - (60 + CARD_W + 40 + 36)}px;padding:18px 20px 8px}
.list .top{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.list .top .t{font-size:15px;font-weight:600}
.list .top .s{font-size:12.5px;color:var(--muted)}
.row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:.75px solid var(--hair)}
.row .lead{width:26px;height:26px;display:flex;align-items:center;justify-content:center;flex:none}
.row .body{flex:1;min-width:0}
.row .title{font-size:14.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .meta{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;height:17px;display:flex;align-items:center}
.row .time{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.row .open{font-size:12.5px;color:var(--text);padding-left:4px}
</style></head><body>
<div class="head">
  <div class="name">${img(grokBotIcon(46), 46, 46)}Grok Bot</div>
  <div class="line">Hands any task to your Grok Bot, and shows what it finds on X the way X shows it.</div>
</div>
<div class="card detail">
  <div class="top">${img(xLogo(18), 18, 18)}<div class="t">Posts about the Lumen 2.0 launch</div><div class="took">1m 19s</div></div>
  <div class="posts">${img(first.source, first.width, first.height)}</div>
</div>
<div class="card list">
  <div class="top">${img(grokBotIcon(30), 30, 30)}<div><div class="t">Grok Bot</div><div class="s">Tasks Claude handed to Grok Bot, and what came back</div></div></div>
  ${row(img(faceSvg(24, 'r1', 3.4), 24, 24), 'Who replied to @adapark today', img(status.source, status.width, status.height), '0:42')}
  ${row(img(xLogo(18), 18, 18), 'Posts about the Lumen 2.0 launch', 'Found 3 posts; the launch post leads with 4.3K likes', '1m 19s')}
  ${row(img(faceStill(24, 'r3'), 24, 24), 'Second opinion on the launch plan', 'Good plan; lead with offline mode', '2m 04s')}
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
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--blink-settings=preferredColorScheme=1', '--hide-scrollbars', '--force-device-scale-factor=2', '--window-size=1252,694', '--virtual-time-budget=3000', `--screenshot=${out}`, pathToFileURL(page).href], { stdio: 'ignore' })
console.log(out)
