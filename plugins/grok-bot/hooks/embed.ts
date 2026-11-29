// An X post drawn as X's embedded tweet: one SVG holding HTML (a foreignObject),
// laid out with the markup, stylesheet, colors and icons of react-tweet
// (vercel/react-tweet 3.3.1, MIT), the open-source copy of X's embed. Its
// colors are a faint wash over whatever theme is behind it, so it sits in the
// app rather than as a block of X's own background; and it draws nothing that
// looks clickable (Follow, the info button), since a picture can't be clicked:
// real links sit beside it. Pure strings, so the tests cover them.
//
// An SVG has a fixed height, so the height is worked out here: every part's
// size comes from react-tweet's stylesheet, and the text's lines from the
// character widths of the font the embed draws in (font.ts): San Francisco on a
// Mac, Arial elsewhere.

import type { GrokPost } from '../types'
import type { Widths } from './font'
import { face } from './font'
import { VERIFIED_COLORS, X_APP_ICON_BOX, X_APP_ICONS } from './assets'
import type { Segment } from './protocol'
import { age, compact, postSegments, replyingTo, segmentLabel, shownReposts } from './protocol'

/**
 * The card fills the pane: as wide as the pane's body, up to this (a guard,
 * not a design width; X's own embed stops at 550). Line counts were checked
 * against Chromium from 250 to 1100 px.
 */
export const EMBED_MAX = 1200
export const EMBED_MIN = 250
/** The tallest a photo draws (a portrait photo at X's 550 px embed width): a wider card crops it, as X does. */
const MEDIA_MAX = Math.round(550 * 1.25)

/** A picture the embed draws: its data: URL and, once known, its own size. */
export type EmbedPicture = { data: string; width: number; height: number } | null

export type EmbedInput = {
  post: GrokPost
  /** The width to lay out at, in CSS pixels (kept between EMBED_MIN and EMBED_MAX). */
  width: number
  avatar: EmbedPicture
  media: readonly EmbedPicture[]
  quotedAvatar: EmbedPicture
  quotedMedia: readonly EmbedPicture[]
  /** This computer's offset from UTC in minutes, so times read as the person's clock. */
  offsetMinutes: number
  /** The clock, for a quoted post's age ("5h", "Nov 25"); absent, the age is left out. */
  now?: number
  /** At most this many lines of the post's text, the rest cut with "…". */
  maxLines?: number
  /**
   * The post as a short preview: its text cut to PREVIEW.lines, its pictures
   * to a strip PREVIEW.media px tall, the quoted post to PREVIEW.quotedLines
   * lines without its pictures.
   */
  isPreview?: boolean
  /**
   * X's own fold link on its own line under the post's text: "Show more"
   * under a preview's cut (`more`, opens it), "Show less" under an opened
   * post's last line (`less`, folds it), none on a short post.
   */
  fold?: 'more' | 'less'
  /**
   * The embed's like / Reply / Copy link row and its "Read N replies" button.
   * Off where they'd only be pictures of buttons: real ones are drawn beside it.
   */
  actions?: boolean
  /**
   * The card's foot as X's post page has it: the time, a hairline, then the
   * reply, repost, like, impression and bookmark counts in X's own icons, on
   * one 12 px step.
   */
  bar?: boolean
  /** Names its SVG ids apart from other embeds drawn in the same page. */
  id: string
}

// ---------------------------------------------------------------------------
// Sizes, from react-tweet's stylesheet (1rem = 16px)

const BORDER = 1
const ARTICLE_PAD_X = 16
const ARTICLE_PAD_Y = 12
const HEADER = 48 + 12
/**
 * The foot, on one 12 px step: the time's 20 px line, 12 px, the hairline,
 * 12 px, the counts' 20 px line, then the card's own 12 px padding.
 */
const STEP = 12
const FOOT = 20 + STEP + 1 + STEP + 20
const REPLY_TO = 20 + 4
const BODY_LINE = 24
const MEDIA_MARGIN = 12
const QUOTED_MARGIN = 12
const QUOTED_HEADER = 12 + 20
const QUOTED_PAD_X = 12
const QUOTED_LINE = 20
const QUOTED_BODY_MARGIN = 4 + 12
/** A quoted reply's "Replying to" line, under its header. */
const QUOTED_REPLY = 4 + 20
const INFO = 2 + 32
const ACTIONS = 1 + 4 + 4 + 32
const REPLIES = 4 + 32 + 4

// ---------------------------------------------------------------------------
// Lines of text

function charWidth(cp: number, table: Widths): number {
  if (cp >= 32 && cp < 127) return table.ascii[cp - 32] ?? 0.55
  const one = String.fromCodePoint(cp)
  const known = table.extra[one]
  if (known !== undefined) return known
  // Joiners, variation selectors and skin tones add no width of their own.
  if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0
  if (cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0x2b00 && cp <= 0x2bff)) return 1.2
  if ((cp >= 0x3000 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xff00 && cp <= 0xffef)) return 1
  return 0.6
}

function wordWidth(word: string, table: Widths, size: number): number {
  let sum = 0
  let count = 0
  for (const ch of word) {
    sum += charWidth(ch.codePointAt(0) ?? 32, table)
    count += 1
  }

  return sum * size + count * (face().tracking[size] ?? 0)
}

/**
 * How many lines `text` takes at `width` px, as a browser lays out
 * `white-space: pre-wrap; overflow-wrap: break-word`: words wrap whole, a word
 * longer than a line breaks, each newline starts a line.
 */
export function lineCount(text: string, width: number, size: number, table: Widths): number {
  if (text === '') return 0
  let lines = 0
  for (const paragraph of text.split('\n')) {
    lines += 1
    let used = 0
    for (const token of paragraph.split(/(\s+)/)) {
      if (token === '') continue
      const w = wordWidth(token, table, size)
      if (/^\s+$/.test(token)) {
        // A space at a line's end hangs past it.
        used += w
        continue
      }
      if (used > 0 && used + w > width) {
        lines += 1
        used = 0
      }
      if (w > width) {
        // A word wider than the line breaks across lines.
        let rest = w
        while (rest > width) {
          lines += 1
          rest -= width
        }
        used = rest
        continue
      }
      used += w
    }
  }

  return lines
}

/** The text as the embed shows it: each link as X's short form of it. */
export function shownText(segments: readonly Segment[]): string {
  return segments.map(segmentLabel).join('')
}

// ---------------------------------------------------------------------------
// Heights

function mediaHeight(count: number, width: number, first: EmbedPicture): number {
  if (count === 0) return 0
  if (count === 1 && first !== null && first.width > 0) return Math.round(Math.min(width * 1.25, MEDIA_MAX, (width * first.height) / first.width))

  return Math.round(Math.min(MEDIA_MAX, width * 0.5625))
}

export type Layout = {
  width: number
  height: number
  content: number
  bodyLines: number
  /** Whether the text runs past what's drawn, so its last line ends in "…". */
  isCut: boolean
  /** The fold link's top, in px from the card's top; null without one. */
  foldTop: number | null
  mediaHeight: number
  quotedLines: number
  quotedMediaHeight: number
}

/**
 * The fold link's line under the text, as X sets "Show more" in its timeline:
 * 15/20 px in the link blue, left-aligned with the text, 4 px under the last
 * line (whose descenders end 1.3 px into that gap). `width` is "Show more" at
 * 15 px San Francisco as Chromium draws it, the wider of the two labels.
 */
export const FOLD = { height: 20, gap: 4, width: 77 } as const


/** How much of a post a preview keeps. */
export const PREVIEW = { lines: 4, media: 140, quotedLines: 2 } as const

/**
 * How many drawn lines a preview of `text` takes, counting toward `limit`
 * only lines with words on them, so a cut never lands on a blank line (or
 * the blank between paragraphs) where nothing shows that there's more. The
 * preview ends on the limit-th line with words; `isCut` when more follow.
 */
export function previewLines(shown: string, width: number, limit: number): { lines: number; isCut: boolean } {
  const paragraphs = shown.replace(/\s+$/, '').split('\n')
  let lines = 0
  let words = 0
  for (const [i, paragraph] of paragraphs.entries()) {
    if (paragraph.trim() === '') {
      lines += 1
      continue
    }
    const own = lineCount(paragraph, width, 20, face().body20)
    if (words + own >= limit) {
      const isLast = i === paragraphs.length - 1
      return { lines: lines + (limit - words), isCut: words + own > limit || !isLast }
    }
    lines += own
    words += own
  }

  return { lines, isCut: false }
}

/** The line limit the text is drawn at: the caller's, and at most PREVIEW.lines in a preview. */
function linesOf(input: EmbedInput): number | undefined {
  if (input.isPreview !== true) return input.maxLines

  return Math.min(input.maxLines ?? PREVIEW.lines, PREVIEW.lines)
}

export function layoutOf(input: EmbedInput): Layout {
  const width = Math.round(Math.min(EMBED_MAX, Math.max(EMBED_MIN, input.width)))
  const content = width - 2 * BORDER - 2 * ARTICLE_PAD_X
  const { post } = input
  const allLines = lineCount(shownText(postSegments(post)), content, 20, face().body20)
  const maxLines = linesOf(input)
  const isPreview = input.isPreview === true
  const preview = isPreview && maxLines !== undefined ? previewLines(shownText(postSegments(post)), content, maxLines) : null
  const bodyLines = preview !== null ? preview.lines : maxLines === undefined ? allLines : Math.min(allLines, maxLines)
  const fullMedia = mediaHeight(post.media.length, content - 2 * BORDER, input.media[0] ?? null)
  const media = isPreview ? Math.min(fullMedia, PREVIEW.media) : fullMedia
  const quoted = post.quoted
  const quotedInner = content - 2 * BORDER
  const quotedLines = quoted === null ? 0 : Math.min(lineCount(shownText(postSegments(quoted)), quotedInner - 2 * QUOTED_PAD_X, 15, face().quote15), isPreview ? PREVIEW.quotedLines : 6)
  const quotedMedia = quoted === null || isPreview ? 0 : mediaHeight(quoted.media.length, quotedInner, input.quotedMedia[0] ?? null)

  const textEnd = BORDER + ARTICLE_PAD_Y + HEADER + (post.replyTo === null ? 0 : REPLY_TO) + bodyLines * BODY_LINE
  const foldTop = input.fold === undefined ? null : textEnd + FOLD.gap
  const height =
    2 * BORDER +
    2 * ARTICLE_PAD_Y +
    HEADER +
    (post.replyTo === null ? 0 : REPLY_TO) +
    bodyLines * BODY_LINE +
    (foldTop === null ? 0 : FOLD.gap + FOLD.height) +
    (media === 0 ? 0 : MEDIA_MARGIN + media + 2 * BORDER) +
    // The quoted post's bottom margin drops when the foot follows it (`.quoted:has(+ .foot)`).
    (quoted === null ? 0 : (quoted.replyTo === null ? 0 : QUOTED_REPLY) + (input.bar ? 1 : 2) * QUOTED_MARGIN + 2 * BORDER + QUOTED_HEADER + QUOTED_BODY_MARGIN + quotedLines * QUOTED_LINE + quotedMedia) +
    (input.bar ? STEP + FOOT : INFO + (input.actions === false ? 0 : ACTIONS + REPLIES))

  return { width, height, content, bodyLines, isCut: preview !== null ? preview.isCut : bodyLines < allLines, foldTop, mediaHeight: media, quotedLines, quotedMediaHeight: quotedMedia }
}

// ---------------------------------------------------------------------------
// Words as the embed writes them

/** react-tweet's formatNumber: 534, 4.3K, 1.2M. */
/** A count as X writes it under a post (compact: 3.1K, 10K, 5.2M). */
export function embedCount(n: number): string {
  return compact(n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The embed's time line, "2:26 PM · Nov 25, 2026", on the person's clock. */
export function embedTime(iso: string | null, offsetMinutes: number): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const local = new Date(at + offsetMinutes * 60_000)
  const h = local.getUTCHours()
  const hour = h % 12 === 0 ? 12 : h % 12

  return `${hour}:${String(local.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'} · ${MONTHS[local.getUTCMonth()]} ${local.getUTCDate()}, ${local.getUTCFullYear()}`
}

// ---------------------------------------------------------------------------
// Markup

function esc(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// react-tweet's icons (X's own).
const ICON = {
  x: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  heart:
    'M20.884 13.19c-1.351 2.48-4.001 5.12-8.379 7.67l-.503.3-.504-.3c-4.379-2.55-7.029-5.19-8.382-7.67-1.36-2.5-1.41-4.86-.514-6.67.887-1.79 2.647-2.91 4.601-3.01 1.651-.09 3.368.56 4.798 2.01 1.429-1.45 3.146-2.1 4.796-2.01 1.954.1 3.714 1.22 4.601 3.01.896 1.81.846 4.17-.514 6.67z',
  reply: 'M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01z',
  copy:
    'M18.36 5.64c-1.95-1.96-5.11-1.96-7.07 0L9.88 7.05 8.46 5.64l1.42-1.42c2.73-2.73 7.16-2.73 9.9 0 2.73 2.74 2.73 7.17 0 9.9l-1.42 1.42-1.41-1.42 1.41-1.41c1.96-1.96 1.96-5.12 0-7.07zm-2.12 3.53l-7.07 7.07-1.41-1.41 7.07-7.07 1.41 1.41zm-12.02.71l1.42-1.42 1.41 1.42-1.41 1.41c-1.96 1.96-1.96 5.12 0 7.07 1.95 1.96 5.11 1.96 7.07 0l1.41-1.41 1.42 1.41-1.42 1.42c-2.73 2.73-7.16 2.73-9.9 0-2.73-2.74-2.73-7.17 0-9.9z',
  verified:
    'M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z',
  verifiedGov:
    'M12.05 2.056c-.568-.608-1.532-.608-2.1 0l-1.393 1.49c-.284.303-.685.47-1.1.455L5.42 3.932c-.832-.028-1.514.654-1.486 1.486l.069 2.039c.014.415-.152.816-.456 1.1l-1.49 1.392c-.608.568-.608 1.533 0 2.101l1.49 1.393c.304.284.47.684.456 1.1l-.07 2.038c-.027.832.655 1.514 1.487 1.486l2.038-.069c.415-.014.816.152 1.1.455l1.392 1.49c.569.609 1.533.609 2.102 0l1.393-1.49c.283-.303.684-.47 1.099-.455l2.038.069c.832.028 1.515-.654 1.486-1.486L18 14.542c-.015-.415.152-.815.455-1.099l1.49-1.393c.608-.568.608-1.533 0-2.101l-1.49-1.393c-.303-.283-.47-.684-.455-1.1l.068-2.038c.029-.832-.654-1.514-1.486-1.486l-2.038.07c-.415.013-.816-.153-1.1-.456zm-5.817 9.367l3.429 3.428 5.683-6.206-1.347-1.247-4.4 4.795-2.072-2.072z',
  play: 'M21 12L4 2v20l17-10z',
} as const

/** X's fold link, on its own line: "Show more" or "Show less". */
function foldHtml(fold: 'more' | 'less'): string {
  return `<div class="foldrow"><span class="fold">${fold === 'more' ? 'Show more' : 'Show less'}</span></div>`
}

function svgIcon(d: string, cls: string, viewBox = '0 0 24 24', fillRule = false): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" class="${cls}"><g><path${fillRule ? ' fill-rule="evenodd"' : ''} d="${d}"/></g></svg>`
}

function badge(type: GrokPost['author']['verified'], id: string): string {
  if (type === null) return ''
  if (type === 'government') return `<span class="verified" style="color:${VERIFIED_COLORS.government}">${svgIcon(ICON.verifiedGov, 'vicon', '0 0 22 22', true)}</span>`
  if (type === 'business') {
    // react-tweet's gold seal: two gradients and the check.
    return (
      `<span class="verified"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" class="vicon"><linearGradient id="${id}-a" x1="4.411" x2="18.083" y1="2.495" y2="21.508" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f4e72a"/><stop offset=".539" stop-color="#cd8105"/><stop offset=".68" stop-color="#cb7b00"/><stop offset="1" stop-color="#f4ec26"/><stop offset="1" stop-color="#f4e72a"/></linearGradient>` +
      `<linearGradient id="${id}-b" x1="5.355" x2="16.361" y1="3.395" y2="19.133" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f9e87f"/><stop offset=".406" stop-color="#e2b719"/><stop offset=".989" stop-color="#e2b719"/></linearGradient>` +
      `<g fill-rule="evenodd" clip-rule="evenodd"><path fill="url(#${id}-a)" d="M13.324 3.848L11 1.6 8.676 3.848l-3.201-.453-.559 3.184L2.06 8.095 3.48 11l-1.42 2.904 2.856 1.516.559 3.184 3.201-.452L11 20.4l2.324-2.248 3.201.452.559-3.184 2.856-1.516L18.52 11l1.42-2.905-2.856-1.516-.559-3.184zm-7.09 7.575l3.428 3.428 5.683-6.206-1.347-1.247-4.4 4.795-2.072-2.072z"/>` +
      `<path fill="url(#${id}-b)" d="M13.101 4.533L11 2.5 8.899 4.533l-2.895-.41-.505 2.88-2.583 1.37L4.2 11l-1.284 2.627 2.583 1.37.505 2.88 2.895-.41L11 19.5l2.101-2.033 2.895.41.505-2.88 2.583-1.37L17.8 11l1.284-2.627-2.583-1.37-.505-2.88zm-6.868 6.89l3.429 3.428 5.683-6.206-1.347-1.247-4.4 4.795-2.072-2.072z"/>` +
      `<path fill="#d18800" d="M6.233 11.423l3.429 3.428 5.65-6.17.038-.033-.005 1.398-5.683 6.206-3.429-3.429-.003-1.405.005.003z"/></g></svg></span>`
    )
  }

  return `<span class="verified" style="color:${VERIFIED_COLORS.blue}">${svgIcon(ICON.verified, 'vicon')}</span>`
}

function avatarHtml(picture: EmbedPicture, name: string, size: number): string {
  if (picture !== null) return `<img class="avimg" src="${picture.data}" width="${size}" height="${size}" alt=""/>`
  const letter = esc(([...name.trim()][0] ?? '?').toUpperCase())

  return `<span class="avph" style="font-size:${Math.round(size * 0.42)}px">${letter}</span>`
}

/** "Replying to @a and @b" (or "@a and 2 others"), the names in link blue, as X writes it. */
function replyingHtml(post: GrokPost): string {
  const names = replyingTo(post)
  const at = (name: string) => `<span class="link">@${esc(name)}</span>`
  const list = names.length <= 1 ? names.map(at).join('') : names.length === 2 ? `${at(names[0] ?? '')} and ${at(names[1] ?? '')}` : `${at(names[0] ?? '')} and ${names.length - 1} others`

  return `Replying to ${list}`
}

function bodyHtml(segments: readonly Segment[]): string {
  return segments
    .map(one => (one.kind === 'text' ? esc(one.text) : `<span class="link">${esc(segmentLabel(one))}</span>`))
    .join('')
}

function mediaHtml(post: GrokPost, pictures: readonly EmbedPicture[], height: number, isRounded: boolean): string {
  if (post.media.length === 0) return ''
  const cells = post.media.map((one, i) => {
    const picture = pictures[i] ?? null
    const image = picture === null ? '' : `<img class="mimg" src="${picture.data}" alt=""/>`
    const play = one.type === 'photo' ? '' : `<span class="play">${svgIcon(ICON.play, 'playicon')}</span>`

    return `<div class="mcell${post.media.length === 3 && i === 0 ? ' span2' : ''}">${image}${play}</div>`
  })
  const grid = post.media.length === 1 ? 'g1' : post.media.length === 2 ? 'g2' : post.media.length === 3 ? 'g3' : 'g4'

  return `<div class="media${isRounded ? ' rounded' : ''}" style="height:${height + (isRounded ? 2 : 0)}px"><div class="mgrid ${grid}">${cells.join('')}</div></div>`
}

const STYLE = `
.t{--border:1px solid rgba(15,20,25,.13);--font:rgb(15,20,25);--secondary:rgba(15,20,25,.58);--bg:rgba(255,255,255,.55);--blue2:rgb(0,111,214);--red:rgb(249,24,128);--blue:rgb(29,155,240);--tile:rgba(15,20,25,.06)}
@media (prefers-color-scheme: dark){.t{--border:1px solid rgba(255,255,255,.14);--font:rgb(231,233,234);--secondary:rgba(231,233,234,.58);--bg:rgba(255,255,255,.035);--blue2:rgb(29,155,240);--tile:rgba(255,255,255,.06)}}
.foot{flex:none;margin-top:${STEP}px;display:flex;flex-direction:column;row-gap:${STEP}px}
.when{height:20px;font-size:15px;line-height:20px;color:var(--secondary);white-space:nowrap}
.rule{height:1px;background:var(--font);opacity:.14}
.stats{height:20px;display:grid;grid-template-columns:repeat(var(--n),1fr);align-items:center;color:var(--secondary);font-size:13px;line-height:20px;white-space:nowrap;font-variant-numeric:tabular-nums}
.stat{display:flex;align-items:center;gap:4px;min-width:0}
.stat svg{width:20px;height:20px;fill:currentColor;flex:none}
:where(.t,.t *){margin:0;padding:0;box-sizing:border-box}
.quoted:has(+ .foot){margin-bottom:0}
.t{width:100%;height:100%;font-family:var(--family);font-size:16px;color:var(--font);-webkit-font-smoothing:antialiased}
.root{width:100%;height:100%;overflow:hidden;font-weight:400;border:var(--border);border-radius:12px;background:var(--bg)}
.article{height:100%;display:flex;flex-direction:column;padding:12px 16px}
.header{display:flex;flex:none;padding-bottom:12px;line-height:20px;font-size:15px;white-space:nowrap;overflow:hidden}
.avatar{position:relative;flex:none;height:48px;width:48px;border-radius:9999px;overflow:hidden}
.avimg{display:block;width:100%;height:100%;object-fit:cover}
.avph{display:flex;width:100%;height:100%;align-items:center;justify-content:center;background:var(--tile);color:var(--secondary);font-weight:700}
.author{max-width:calc(100% - 84px);display:flex;flex-direction:column;justify-content:center;margin:0 8px}
.name{display:flex;align-items:center}
.nametext{font-weight:700;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.verified{display:inline-flex}
.vicon{margin-left:2px;max-width:20px;max-height:20px;height:1.25em;fill:currentColor;vertical-align:text-bottom}
.meta{display:flex}
.username{color:var(--secondary);text-overflow:ellipsis;overflow:hidden}
.brand{margin-inline-start:auto;flex:none;display:flex;align-items:flex-start;column-gap:8px;height:24px}
.foldrow{flex:none;display:flex;height:${FOLD.height}px;margin-top:${FOLD.gap}px}
.fold{font-size:15px;line-height:${FOLD.height}px;color:var(--blue2);white-space:nowrap}
.xicon{width:23.75px;height:23.75px;fill:var(--font)}
.replyto{flex:none;color:var(--secondary);font-size:15px;line-height:20px;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bodywrap{flex:1 1 auto;min-height:0;overflow:hidden}
.body{font-size:20px;line-height:24px;overflow-wrap:break-word;white-space:pre-wrap}
.clamp{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
.link{color:var(--blue2)}
.media{flex:none;margin-top:12px;overflow:hidden;position:relative}
.rounded{border:var(--border);border-radius:12px}
.mgrid{display:grid;gap:2px;height:100%;width:100%}
.g2,.g3,.g4{grid-template-columns:repeat(2,1fr)}
.g3,.g4{grid-template-rows:repeat(2,1fr)}
.span2{grid-row:span 2}
.mcell{position:relative;background:var(--tile);display:flex;align-items:center;justify-content:center;overflow:hidden}
.mimg{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover}
.play{position:relative;height:67px;width:67px;display:flex;align-items:center;justify-content:center;background:var(--blue);border:4px solid #fff;border-radius:9999px}
.playicon{margin-left:3px;width:calc(50% + 4px);height:calc(50% + 4px);fill:#fff}
.quoted{flex:none;width:100%;overflow:hidden;border:var(--border);border-radius:12px;margin:12px 0}
.qheader{display:flex;padding:12px 12px 0;line-height:20px;font-size:15px;white-space:nowrap;overflow:hidden}
.qavatar{position:relative;flex:none;height:20px;width:20px;border-radius:9999px;overflow:hidden}
.qauthor{display:flex;margin:0 8px;align-items:center;min-width:0}
.qname{font-weight:700;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.qusername{color:var(--secondary);margin-left:2px;text-overflow:ellipsis;overflow:hidden}
.qdot{color:var(--secondary);padding:0 4px;flex:none}
.qwhen{color:var(--secondary);flex:none}
.qreplyto{color:var(--secondary);font-size:15px;line-height:20px;height:20px;margin-top:4px;padding:0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qbody{font-size:15px;line-height:20px;margin:4px 0 12px;padding:0 12px;overflow-wrap:break-word;white-space:pre-wrap}
.info{flex:none;display:flex;align-items:center;color:var(--secondary);margin-top:2px;white-space:nowrap;height:32px}
.time{font-size:15px;line-height:20px}
.actions{flex:none;display:flex;align-items:center;color:var(--secondary);padding-top:4px;margin-top:4px;border-top:var(--border);white-space:nowrap}
.action{display:flex;align-items:center;margin-right:20px}
.aicon{width:32px;height:32px;display:flex;justify-content:center;align-items:center;margin-left:-4px}
.aicon svg{height:20px;fill:currentColor}
.like .aicon{color:var(--red)}
.reply .aicon{color:var(--blue)}
.atext{font-size:14px;font-weight:700;line-height:16px;margin-left:4px}
.replies{flex:none;padding:4px 0}
.pill{color:var(--blue2);display:flex;align-items:center;justify-content:center;min-height:32px;padding:0 16px;border:var(--border);border-radius:9999px;font-weight:700;font-size:14px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`

/** X's counts, drawn as X draws them: each count after its icon, 20 px, 4 px apart, in equal cells across the card. */
function statsHtml(post: GrokPost, room: number): string {
  const m = post.metrics
  const stats: [keyof typeof X_APP_ICONS, number | null, string][] = [
    ['reply', m.replies, 'replies'],
    ['repost', shownReposts(m), 'reposts'],
    ['heart', m.likes, 'likes'],
    ['views', m.views, 'impressions'],
    ['bookmark', m.bookmarks, 'bookmarks'],
  ]
  // Every count X has, in X's order, each in an equal cell so the icons fall on a regular grid, as on X;
  // when a count won't fit its cell (a narrow card), the last ones go.
  const present = stats.filter(([, value]) => value !== null)
  const widthOf = ([, value]: (typeof stats)[number]) => 20 + 4 + Math.ceil(wordWidth(embedCount(value as number), face().quote15, 13)) + 8
  while (present.length > 1 && Math.max(...present.map(widthOf)) > room / present.length) present.pop()
  const shown = present
    .map(([icon, value, word]) => `<span class="stat" title="${word}">${svgIcon(X_APP_ICONS[icon], '', `0 0 ${X_APP_ICON_BOX} ${X_APP_ICON_BOX}`)}<span>${embedCount(value as number)}</span></span>`)

  return `<div class="stats" style="--n:${shown.length}">${shown.join('')}</div>`
}

/** The embed's like / Reply / Copy link row and its "Read N replies" button. */
function actionsHtml(likes: number | null, replies: number | null): string {
  return (
    `<div class="actions">` +
    `<div class="action like"><div class="aicon">${svgIcon(ICON.heart, '')}</div><span class="atext">${likes === null ? '' : embedCount(likes)}</span></div>` +
    `<div class="action reply"><div class="aicon">${svgIcon(ICON.reply, '')}</div><span class="atext">Reply</span></div>` +
    `<div class="action copy"><div class="aicon">${svgIcon(ICON.copy, '')}</div><span class="atext">Copy link</span></div>` +
    `</div>` +
    `<div class="replies"><div class="pill">${replies === null || replies === 0 ? 'Read more on X' : replies === 1 ? 'Read 1 reply' : `Read ${embedCount(replies)} replies`}</div></div>`
  )
}

/** The post as X's embedded tweet: an SVG holding the embed's HTML, `width` wide and as tall as it lays out. */
/** Whether a preview leaves anything of the post out, so it needs a "Show more". */
export function isLongPost(post: GrokPost, width = EMBED_MAX): boolean {
  const input: EmbedInput = { post, width, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, bar: true, id: 'long' }

  return layoutOf({ ...input, isPreview: true }).height < layoutOf(input).height
}

export function embedSvg(input: EmbedInput): { source: string; width: number; height: number; foldTop: number | null } {
  const layout = layoutOf(input)
  const { post } = input
  const quoted = post.quoted
  const time = embedTime(post.createdAt, input.offsetMinutes)
  // A quoted post's header ends in its age, as X's: "5h", then "Nov 25".
  const quotedWhen = quoted === null || input.now === undefined ? null : age(quoted.createdAt, input.now, input.offsetMinutes)
  const likes = post.metrics.likes
  const replies = post.metrics.replies
  const maxLines = linesOf(input)
  // A cut text ends in "…", as X cuts a post before its "Show more". A preview
  // is clamped at the lines it draws: blank lines between paragraphs count
  // there, though not toward the preview's limit.
  const clamp = maxLines === undefined || !layout.isCut ? '' : ` clamp" style="-webkit-line-clamp:${input.isPreview === true ? layout.bodyLines : maxLines}`
  const id = input.id.replace(/[^\w-]/g, '')

  const html =
    `<div xmlns="http://www.w3.org/1999/xhtml" class="t"><div class="root"><div class="article">` +
    `<div class="header"><div class="avatar">${avatarHtml(input.avatar, post.author.name, 48)}</div>` +
    `<div class="author"><div class="name"><span class="nametext">${esc(post.author.name)}</span>${badge(post.author.verified, `${id}-v`)}</div>` +
    `<div class="meta"><span class="username">@${esc(post.author.username)}</span></div></div>` +
    `<div class="brand">${svgIcon(ICON.x, 'xicon')}</div></div>` +
    (post.replyTo === null ? '' : `<div class="replyto">${replyingHtml(post)}</div>`) +
    `<div class="bodywrap"><p class="body${clamp}" dir="auto">${bodyHtml(postSegments(post))}</p></div>` +
    (input.fold === undefined ? '' : foldHtml(input.fold)) +
    mediaHtml(post, input.media, layout.mediaHeight, true) +
    (quoted === null
      ? ''
      : `<div class="quoted"><div class="qheader"><div class="qavatar">${avatarHtml(input.quotedAvatar, quoted.author.name, 20)}</div>` +
        `<div class="qauthor"><span class="qname">${esc(quoted.author.name)}</span>${badge(quoted.author.verified, `${id}-qv`)}<span class="qusername">@${esc(quoted.author.username)}</span>${quotedWhen === null ? '' : `<span class="qdot">·</span><span class="qwhen">${esc(quotedWhen)}</span>`}</div></div>` +
        (quoted.replyTo === null ? '' : `<div class="qreplyto">${replyingHtml(quoted)}</div>`) +
        `<p class="qbody clamp" style="-webkit-line-clamp:${layout.quotedLines}" dir="auto">${bodyHtml(postSegments(quoted))}</p>` +
        (input.isPreview === true ? '' : mediaHtml(quoted, input.quotedMedia, layout.quotedMediaHeight, false)) +
        `</div>`) +
    (input.bar
      ? `<div class="foot"><div class="when">${esc(time ?? '')}</div><div class="rule"></div>${statsHtml(post, layout.content)}</div>`
      : `<div class="info"><span class="time">${esc(time ?? '')}</span></div>`) +
    (input.actions === false ? '' : actionsHtml(likes, replies)) +
    `</div></div></div>`

  const source =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}">` +
    `<style>${STYLE.replace(/\n/g, '')}.t{--family:${face().family}}</style>` +
    `<foreignObject x="0" y="0" width="${layout.width}" height="${layout.height}">${html}</foreignObject></svg>`

  return { source, width: layout.width, height: layout.height, foldTop: layout.foldTop }
}

/**
 * The card's hover state, as X's embed has: a faint tint over the whole card,
 * on its rounded edge, and, on a card that folds, the "Show more" link
 * underlined as X underlines a link under the pointer. The underline is the
 * browser's own: the label set again in the card's font at the card's
 * position, its letters see-through, so only the underline shows. Drawn at
 * the card's own pixel size, as the card is, so it lands on the label.
 */
export function hoverTint(width: number, height: number, fold: { top: number; label: string } | null = null): string {
  const underline =
    fold === null
      ? ''
      : `<foreignObject x="17" y="${fold.top}" width="${width - 34}" height="${FOLD.height}">` +
        `<div xmlns="http://www.w3.org/1999/xhtml" style="font-family:${face().family};font-size:15px;line-height:${FOLD.height}px;white-space:nowrap;-webkit-font-smoothing:antialiased">` +
        `<span class="u" style="color:transparent;text-decoration:underline">${fold.label}</span></div></foreignObject>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<style>rect{fill:rgba(15,20,25,.035)}.u{text-decoration-color:rgb(0,111,214)!important}@media (prefers-color-scheme: dark){rect{fill:rgba(255,255,255,.035)}.u{text-decoration-color:rgb(29,155,240)!important}}</style>` +
    `<rect width="${width}" height="${height}" rx="12"/>${underline}</svg>`
  )
}
