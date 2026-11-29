// Builds banner.png, the mod's preview in its README and the catalog, from the
// mod's own drawings: its X embeds (hooks/embed.ts), its faces, its X logo and
// the Grok Bot icon (hooks/glyphs.ts, hooks/face.ts). The project, people,
// posts and tasks are made up.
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
// Made-up pictures: a profile picture and a terminal screenshot, drawn here

const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const avatarOf = (initials, from, to) => ({
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
      `<rect width="96" height="96" fill="url(#g)"/><text x="48" y="61" text-anchor="middle" font-family="-apple-system,Helvetica,sans-serif" font-size="38" font-weight="600" fill="#fff">${initials}</text></svg>`,
  ),
  width: 96,
  height: 96,
})
// What people post about a project they use: a build, before and after.
const MONO = 'font-family="SF Mono,Menlo,monospace" font-size="30"'
const terminal = {
  data: svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="500" viewBox="0 0 1200 500">` +
      `<rect width="1200" height="500" fill="#14161c"/><rect width="1200" height="56" fill="#1f222b"/>` +
      `<circle cx="36" cy="28" r="9" fill="#ff5f57"/><circle cx="66" cy="28" r="9" fill="#febc2e"/><circle cx="96" cy="28" r="9" fill="#28c840"/>` +
      `<text x="600" y="37" text-anchor="middle" font-family="-apple-system,Helvetica,sans-serif" font-size="22" fill="#8b909c">~/storefront — zsh</text>` +
      `<text x="48" y="128" ${MONO} fill="#e6e8ee"><tspan fill="#5fd4c4">$</tspan> npx lumen-sync build</text>` +
      `<text x="48" y="192" ${MONO} fill="#9aa0ad"><tspan fill="#5fd068">✓</tspan> 1,284 files checked</text>` +
      `<text x="48" y="246" ${MONO} fill="#9aa0ad"><tspan fill="#5fd068">✓</tspan> incremental cache: 96% reused</text>` +
      `<text x="48" y="300" ${MONO} fill="#9aa0ad"><tspan fill="#5fd068">✓</tspan> bundle written to dist/</text>` +
      `<text x="48" y="384" ${MONO} fill="#e6e8ee" font-weight="700">Built in <tspan fill="#5fd068">9.2s</tspan><tspan fill="#6b7180" font-weight="400">   (2.2: 41.3s)</tspan></text>` +
      `<text x="48" y="446" ${MONO} fill="#e6e8ee"><tspan fill="#5fd4c4">$</tspan> ▍</text></svg>`,
  ),
  width: 1200,
  height: 500,
}

// ---------------------------------------------------------------------------
// The X search that finished: what people say about your project's new release

const NOW = Date.parse('2026-11-28T18:00:00Z')
const { posts } = resultsOf({
  posts: [
    {
      id: '1900000000000000301',
      url: 'https://x.com/ruicosta/status/1900000000000000301',
      text: 'lumen-sync 2.3 took our CI builds from 41s to 9s 🤯 The new incremental cache is no joke. Thanks @adapark',
      createdAt: '2026-11-27T16:04:00Z',
      author: { name: 'Rui Costa', username: 'ruicosta', verified: 'blue' },
      metrics: { replies: 64, reposts: 171, likes: 1288, quotes: 19, bookmarks: 342, views: 58410 },
      media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/build.jpg', alt: 'A terminal: lumen-sync builds in 9.2 seconds, down from 41.3' }],
      isBestMatch: true,
    },
  ],
})
const CARD_W = 560
const embedOf = (post, avatar, media, id) =>
  embedSvg({ post, width: CARD_W, avatar, media, quotedAvatar: null, quotedMedia: [], offsetMinutes: -480, now: NOW, actions: false, bar: true, id })
const first = embedOf(posts[0], avatarOf('RC', '#f0a35b', '#e0524f'), [terminal], 'b1')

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
const status = shimmerSvg('Searching posts that mention lumen-sync', 300, 0.9)
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
:root{--stage:#F9F7F4;--card:#fff;--text:#141413;--muted:#73726C;--hair:rgba(31,30,29,.10);--sans:"Anthropic Sans",-apple-system,sans-serif;--serif:"Anthropic Serif",Georgia,serif}
*{box-sizing:border-box;margin:0}
body{width:1252px;height:694px;background:var(--stage);font-family:var(--sans);color:var(--text);-webkit-font-smoothing:antialiased;overflow:hidden}
.head{position:absolute;top:34px;left:0;right:0;text-align:center}
.name{display:inline-flex;align-items:center;gap:14px;font-family:var(--serif);font-size:48px;letter-spacing:-.6px;line-height:1}
.icon{border-radius:22.5%;box-shadow:0 0 0 1px rgba(31,30,29,.14),0 3px 10px rgba(40,32,20,.10)}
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
  <div class="name">${img(grokBotIcon(46), 46, 46, 'class="icon"')}Grok Bot</div>
  <div class="line">Hands any task to your Grok Bot, and shows what it finds on X the way X shows it.</div>
</div>
<div class="card detail">
  <div class="top">${img(xLogo(18), 18, 18)}<div class="t">What people say about lumen-sync 2.3</div><div class="took">1m 19s</div></div>
  <div class="posts">${img(first.source, first.width, first.height)}</div>
</div>
<div class="card list">
  <div class="top">${img(grokBotIcon(30), 30, 30, 'class="icon"')}<div><div class="t">Grok Bot</div><div class="s">Tasks Claude handed to Grok Bot, and what came back</div></div></div>
  ${row(img(faceSvg(24, 'r1', 3.4), 24, 24), 'Bug reports about lumen-sync this week', img(status.source, status.width, status.height), '0:42')}
  ${row(img(xLogo(18), 18, 18), 'What people say about lumen-sync 2.3', 'Found 14 posts; most praise the faster builds', '1m 19s')}
  ${row(img(faceStill(24, 'r3'), 24, 24), 'Second opinion on the 2.4 roadmap', 'Good plan; fix the Windows cache bug first', '2m 04s')}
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
