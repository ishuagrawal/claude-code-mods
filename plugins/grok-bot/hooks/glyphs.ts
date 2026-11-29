// SVG markup for every picture the mod draws, built from the real assets in
// assets.ts. Pure strings, so the tests cover them.
//
// The desktop draws an Svg isolated from the page, so a picture can't take the
// text color around it: each carries light and dark values and picks with
// prefers-color-scheme.

import type { GrokPicture, GrokVerified } from '../types'
import type { XIcon } from './assets'
import { FACE_WORKING } from './face'
import { GROK_BOT_ICON_PNG, GROK_MARK_PNG, GROK_MARK_SIZE, VERIFIED, VERIFIED_COLORS, X_APP_ICON_BOX, X_APP_ICONS, X_ICON_BOX, X_ICONS, X_LOGO } from './assets'

/** X's own colors, light then dark. */
export const PALETTE = {
  ink: ['#0f1419', '#e7e9ea'],
  dim: ['#536471', '#71767b'],
  blue: ['#1d9bf0', '#1d9bf0'],
  like: ['#f91880', '#f91880'],
  repost: ['#00ba7c', '#00ba7c'],
  hair: ['#cfd9de', '#2f3336'],
  tile: ['#eff3f4', '#202327'],
} as const

export type Tone = keyof typeof PALETTE

function styleOf(tones: readonly Tone[], extra = ''): string {
  const unique = [...new Set(tones)]
  const light = unique.map(tone => `.${tone}{color:${PALETTE[tone][0]}}`).join('')
  const dark = unique.map(tone => `.${tone}{color:${PALETTE[tone][1]}}`).join('')

  return `<style>${light}@media (prefers-color-scheme: dark){${dark}${extra}}</style>`
}

function open(width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
}

/** Unique per drawing: names its clip path, as a surface may inline several SVGs in one page. */
function clipId(seed: string): string {
  return `c${seed.replace(/[^\w-]/g, '').slice(-40)}`
}

// ---------------------------------------------------------------------------
// Grok

/**
 * The Grok mark, `size` tall, centred in a `slot` × `height` box. It is a flat
 * black PNG; as the Grok Bot app does, dark mode inverts it.
 */
export function grokMark(size: number, slot = size, height = 20): string {
  const width = (size * GROK_MARK_SIZE.width) / GROK_MARK_SIZE.height
  const x = (slot - width) / 2
  const y = (height - size) / 2

  return (
    open(slot, height) +
    `<style>@media (prefers-color-scheme: dark){image{filter:invert(1)}}</style>` +
    `<image href="${GROK_MARK_PNG}" x="${x}" y="${y}" width="${width}" height="${size}"/></svg>`
  )
}

/**
 * The Grok Bot face holding still, at the first pose of its working loop: the
 * same drawing as faceSvg, for surfaces that don't animate.
 */
export function faceStill(size: number, id: string): string {
  const mask = `fs-${id.replace(/[^\w-]/g, '')}`
  const first = (values: string) => values.slice(0, values.indexOf(';'))

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6.5 6.5 27 27" width="${size}" height="${size}">` +
    `<style>.ink{fill:#141413}@media (prefers-color-scheme: dark){.ink{fill:#faf9f5}}</style>` +
    `<defs><mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="40" height="40"><rect width="40" height="40" fill="#fff"/>` +
    `<path fill="#000" stroke="#000" stroke-width=".45" stroke-linejoin="round" d="${first(FACE_WORKING.eyes)}"/></mask></defs>` +
    `<path class="ink" mask="url(#${mask})" d="${first(FACE_WORKING.body)}"/></svg>`
  )
}

/** The Grok Bot app's icon, `size` square, with the app-icon corner. */
export function grokBotIcon(size: number): string {
  const clip = clipId(`bot${size}`)

  return (
    open(size, size) +
    `<defs><clipPath id="${clip}"><rect width="${size}" height="${size}" rx="${size * 0.225}"/></clipPath></defs>` +
    `<image href="${GROK_BOT_ICON_PNG}" width="${size}" height="${size}" clip-path="url(#${clip})"/></svg>`
  )
}

// ---------------------------------------------------------------------------
// X

/** The action-bar icons X itself draws, for the card icons that have one. */
const X_APP_ICON_OF: Partial<Record<XIcon, keyof typeof X_APP_ICONS>> = {
  comment: 'reply',
  'arrows-cw': 'repost',
  heart: 'heart',
  'chart-bars': 'views',
  bookmark: 'bookmark',
}

/** One of the X card's icons (X's own where it has one), `size` square in a box `height` tall, in `tone`. */
export function xIcon(name: XIcon, tone: Tone = 'dim', size = 16, height = size): string {
  const y = (height - size) / 2
  const own = X_APP_ICON_OF[name]
  const [box, d] = own === undefined ? [X_ICON_BOX, X_ICONS[name]] : [X_APP_ICON_BOX, X_APP_ICONS[own]]

  return (
    open(size, height) +
    styleOf([tone]) +
    `<svg y="${y}" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}"><path class="${tone}" fill="currentColor" d="${d}"/></svg></svg>`
  )
}


/** The X mark, `size` square, in the text color. */
export function xLogo(size = 16): string {
  return open(size, size) + styleOf(['ink']) + `<svg width="${size}" height="${size}" viewBox="${X_LOGO.viewBox}"><path class="ink" fill="currentColor" d="${X_LOGO.d}"/></svg></svg>`
}

/** X's verified seal in its color, the check white. */
export function verifiedBadge(type: GrokVerified, size = 16): string {
  return (
    open(size, size) +
    `<svg width="${size}" height="${size}" viewBox="${VERIFIED.viewBox}"><path d="${VERIFIED.seal}" fill="${VERIFIED_COLORS[type]}"/><path d="${VERIFIED.check}" fill="#fff"/></svg></svg>`
  )
}

// ---------------------------------------------------------------------------
// Pictures fetched from X

/** The data: URL inside a picture the mod made. */
export function dataOf(picture: GrokPicture | null): string | null {
  return picture === null ? null : (/href="(data:image\/[^"]+)"/.exec(picture.source)?.[1] ?? null)
}

/** A round profile picture; until it arrives, or without one, X's grey circle with the first letter. */
export function avatar(picture: GrokPicture | null, size: number, name: string, seed: string): string {
  const data = dataOf(picture)
  const clip = clipId(`a${size}${seed}`)
  if (data !== null) {
    return (
      open(size, size) +
      `<defs><clipPath id="${clip}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></clipPath></defs>` +
      `<image href="${data}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/></svg>`
    )
  }
  const letter = ([...name.trim()][0] ?? '?').toUpperCase().replace(/[<>&"]/g, '')

  return (
    open(size, size) +
    styleOf(['tile', 'dim']) +
    `<circle class="tile" fill="currentColor" cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/>` +
    `<text class="dim" fill="currentColor" x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="${Math.round(size * 0.42)}" font-weight="600">${letter}</text></svg>`
  )
}

/**
 * A photo in X's media frame: cropped to fill `width` × `height`, rounded, with
 * X's hairline. Until it arrives, the frame alone. A video's preview carries the
 * play button.
 */
export function mediaFrame(picture: GrokPicture | null, width: number, height: number, seed: string, options: { radius?: number; isVideo?: boolean } = {}): string {
  const radius = options.radius ?? 16
  const data = dataOf(picture)
  const clip = clipId(`m${width}x${height}${seed}`)
  const image =
    data === null
      ? ''
      : `<g clip-path="url(#${clip})"><image href="${data}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/></g>`
  const play = options.isVideo
    ? `<circle cx="${width / 2}" cy="${height / 2}" r="22" fill="#1d9bf0"/><svg x="${width / 2 - 11}" y="${height / 2 - 11}" width="22" height="22" viewBox="0 0 ${X_ICON_BOX} ${X_ICON_BOX}"><path fill="#fff" d="${X_ICONS['play-filled']}"/></svg>`
    : ''

  return (
    open(width, height) +
    styleOf(['hair', 'tile']) +
    `<defs><clipPath id="${clip}"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath></defs>` +
    `<rect class="tile" fill="currentColor" width="${width}" height="${height}" rx="${radius}"/>` +
    image +
    play +
    `<rect class="hair" fill="none" stroke="currentColor" x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="${radius - 0.5}"/></svg>`
  )
}
