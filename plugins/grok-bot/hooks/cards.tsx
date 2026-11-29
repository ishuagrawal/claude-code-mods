// X posts and accounts, drawn the way the Grok Bot app draws them (its X card:
// header with avatar, name, seal, @handle · age and the X mark; the text; media;
// a quoted post; a link preview; the stat row). Nothing here takes `$`: a
// drawing hands in the pictures it read and the closures to run on a press.

import type { Color, Elements, EngineInterface, RenderChildren, RenderElement, RenderInput } from 'claude-code'

import type { GrokPicture, GrokPost, GrokUser } from '../types'
import type { XIcon } from './assets'
import type { Tone } from './glyphs'
import { avatar, dataOf, mediaFrame, verifiedBadge, xIcon, xLogo } from './glyphs'
import type { EmbedPicture } from './embed'
import { embedSvg, FOLD, hoverTint, PREVIEW } from './embed'
import type { Segment } from './protocol'
import { age, compact, joined, postSegments, postText, profileCount, replyingTo, segmentLabel, segmentsOf, shownReposts } from './protocol'

type Els = ReturnType<EngineInterface['ui']['resolve']>

/** The desktop pane's pixels per body column (measured for Relay: 45 columns ≈ 400 px). */
export const PX_PER_COLUMN = 8.9

export type Kit = {
  el: Els
  Svg: Elements['desktop']['Svg'] | null
  Link: Elements['desktop']['Link'] | null
  Markdown: Elements['desktop']['Markdown'] | null
  isTerminal: boolean
  /** Where posts draw as X's embedded tweet (HTML in an SVG): its width and this computer's UTC offset. Null elsewhere. */
  embed: { width: number; offsetMinutes: number } | null
  /** The person's offset from UTC in minutes, for dates as X writes them. */
  offsetMinutes: number
  /** The surface runs an Svg's SMIL and CSS animation: the desktop app (drawn interactive) and the editor. */
  canAnimate: boolean
}

/**
 * `embeds`: draw posts as X's embedded tweet. Only the pane asks: an embed is a
 * whole page drawn as a picture, heavy to redraw and showing likes alone, so the
 * chat keeps the light native card, with every count and live links.
 */
export function kitOf(e: RenderInput, el: Els, options: { offsetMinutes?: number; embeds?: boolean } = {}): Kit {
  const isTerminal = e.surface === 'terminal'
  const table = el as Partial<Elements['desktop']>
  const Svg = !isTerminal && table.Svg !== undefined ? table.Svg : null
  const offsetMinutes = options.offsetMinutes ?? 0
  // HTML inside an SVG draws in the desktop app and the editor (a browser's image); the phone apps draw SVG natively, without it.
  const canEmbed = options.embeds === true && Svg !== null && (e.surface === 'desktop' || e.surface === 'vscode')
  const columns = (e.props as { bodyColumns?: unknown }).bodyColumns

  return {
    el,
    Svg,
    Link: table.Link ?? null,
    Markdown: table.Markdown ?? null,
    isTerminal,
    embed: canEmbed ? { width: Math.floor((typeof columns === 'number' && columns > 0 ? columns : 60) * PX_PER_COLUMN) - 2, offsetMinutes } : null,
    canAnimate: Svg !== null && (e.surface === 'desktop' || e.surface === 'vscode'),
    offsetMinutes,
  }
}

/** Pictures the drawing read, by the id `pictureId` gives them. */
export type Pictures = ReadonlyMap<string, GrokPicture | null>

/** The most characters a profile picture's data may take. */
export const AVATAR_CAP = 12000

/**
 * The most characters each of a post's pictures may take, so the post and all
 * its pictures fit one Svg (131,072 characters): 80,000 shared between them.
 */
export function mediaCap(post: GrokPost): number {
  const count = post.media.length + (post.quoted?.media.length ?? 0) + (post.linkPreview?.imageUrl ? 1 : 0)

  return Math.max(9000, Math.floor(80000 / Math.max(1, count)))
}

/** The id of a fetched image: its URL and the size it was made for. */
export function pictureId(url: string, kind: 'avatar' | 'media', cap = kind === 'avatar' ? AVATAR_CAP : 80000): string {
  let hash = 5381
  for (let i = 0; i < url.length; i += 1) hash = ((hash << 5) + hash + url.charCodeAt(i)) >>> 0

  return `${kind}-${cap}-${hash.toString(36)}`
}

export type WantedPicture = { id: string; url: string; kind: 'avatar' | 'media'; cap: number }

/** Every image a list of posts and accounts draws, so a drawing can read them first. */
export function picturesWanted(posts: readonly GrokPost[], users: readonly GrokUser[]): WantedPicture[] {
  const out = new Map<string, WantedPicture>()
  const add = (url: string | null, kind: 'avatar' | 'media', cap: number) => {
    if (url === null) return
    const id = pictureId(url, kind, cap)
    out.set(id, { id, url, kind, cap })
  }
  const walk = (post: GrokPost, cap: number) => {
    add(post.author.avatarUrl, 'avatar', AVATAR_CAP)
    for (const media of post.media) add(media.url, 'media', cap)
    if (post.linkPreview?.imageUrl) add(post.linkPreview.imageUrl, 'media', cap)
    if (post.quoted !== null) walk(post.quoted, cap)
  }
  for (const post of posts) walk(post, mediaCap(post))
  for (const user of users) add(user.avatarUrl, 'avatar', AVATAR_CAP)

  return [...out.values()]
}

function pictureFor(pictures: Pictures, url: string | null, kind: 'avatar' | 'media', cap?: number): GrokPicture | null {
  return url === null ? null : (pictures.get(pictureId(url, kind, cap)) ?? null)
}

function embedPicture(picture: GrokPicture | null): EmbedPicture {
  const data = dataOf(picture)

  return picture === null || data === null ? null : { data, width: picture.width, height: picture.height }
}

// ---------------------------------------------------------------------------
// Small parts

function Pic(k: Kit, source: string, alt: string, width?: number, height?: number, fallback: RenderChildren = null): RenderChildren {
  if (k.Svg === null) return fallback
  const { Svg } = k

  return <Svg source={source} alt={alt} width={width} height={height} />
}

const TERMINAL_ICON: Record<XIcon, string> = {
  comment: '↩',
  'arrows-cw': '⟲',
  heart: '♡',
  'heart-filled': '♥',
  'chart-bars': '▮',
  bookmark: '⊓',
  'bookmark-filled': '⊓',
  'map-pin': '⌖',
  calendar: '▦',
  link: '↗',
  'play-filled': '▶',
  'chevron-left': '‹',
}

function Icon(k: Kit, name: XIcon, tone: Tone = 'dim', size = 16): RenderChildren {
  const { Text } = k.el

  return Pic(k, xIcon(name, tone, size, 20), name, size, 20, <Text dimColor>{TERMINAL_ICON[name]}</Text>)
}

function Seal(k: Kit, user: GrokUser, size = 16): RenderChildren {
  if (user.verified === null) return null
  const { Text } = k.el

  return Pic(k, verifiedBadge(user.verified, size), `Verified (${user.verified})`, size, size, <Text color="#1d9bf0">✓</Text>)
}

/** Text that links, where the surface draws a link; plain text otherwise. */
function Linked(k: Kit, key: string, href: string | null, text: string): RenderChildren {
  if (href === null || k.Link === null) return text
  const { Link } = k

  return (
    <Link key={key} href={href}>
      {text}
    </Link>
  )
}

/** Markdown with nothing in a post's text taken as markup. */
function escape(text: string): string {
  return text.replace(/([\\`*_{}[\]()#+\-.!|<>~])/g, '\\$1')
}

/** A post's text as markdown: mentions and links live, line breaks kept, nothing else read as markup. */
export function postMarkdown(segments: readonly Segment[]): string {
  return segments
    .map(one => {
      if (one.kind === 'mention') return `[@${one.username}](https://x.com/${one.username})`
      if (one.kind === 'link') return `[${escape(one.label)}](${one.url.replace(/\)/g, '%29')})`
      if (one.kind === 'tag') return `[${escape(one.tag)}](${one.url})`

      return escape(one.text)
    })
    .join('')
    .replace(/\r?\n/g, '  \n')
}

function Body(k: Kit, key: string, segments: readonly Segment[], maxLines?: number): RenderChildren {
  const { Text } = k.el
  if (segments.map(segmentLabel).join('').trim() === '') return null
  // A card shows the post cut short; Markdown draws it whole, so a cut post is Text.
  if (k.Markdown !== null && maxLines === undefined) {
    const { Markdown } = k

    return <Markdown key={key} text={postMarkdown(segments)} />
  }

  return (
    <Text maxLines={maxLines} wrap="wrap">
      {segments.map((one, i) =>
        one.kind === 'text' ? (
          one.text
        ) : (
          <Text key={`${key}-s${i}`} color="#1d9bf0">
            {segmentLabel(one)}
          </Text>
        ),
      )}
    </Text>
  )
}

/** Name, seal and `@handle · age` on one line, as X writes them. */
function Identity(k: Kit, key: string, post: GrokPost | null, user: GrokUser, now: number, size: 'base' | 'sm' = 'base'): RenderChildren {
  const { Box, Text } = k.el
  const when = post === null ? null : age(post.createdAt, now, k.offsetMinutes)
  const textSize = size === 'sm' ? 'footnote' : undefined

  // As on X: the name opens the account, the time opens the post.
  return (
    <Box key={key} flexDirection="row" alignItems="center" columnGap="xs" minWidth={0} flexShrink={1}>
      <Text weight="semibold" size={textSize} wrap="truncate-end">
        {user.name}
      </Text>
      {Seal(k, user, size === 'sm' ? 14 : 16)}
      <Box flexShrink={1} minWidth={0}>
        <Text dimColor size={textSize} wrap="truncate-end">
          {`@${user.username}`}
          {when === null ? null : ' · '}
          {when === null ? null : Linked(k, `${key}-time`, post?.url ?? null, when)}
        </Text>
      </Box>
    </Box>
  )
}

// ---------------------------------------------------------------------------
// The stat row

function Stat(k: Kit, key: string, name: XIcon, value: number | null, isLast = false): RenderChildren {
  const { Box, Text } = k.el

  // Every count holds a fifth of the row, filled or not, so the columns line up from post to post.
  return (
    <Box key={key} width="20%" flexDirection="row" alignItems="center" justifyContent={isLast ? 'flex-end' : 'flex-start'} columnGap="xs" minWidth={0}>
      {value === null ? null : Icon(k, name, 'dim', 16)}
      {value === null ? null : (
        <Text size="footnote" dimColor tabular wrap="truncate-end">
          {compact(value)}
        </Text>
      )}
    </Box>
  )
}

function StatRow(k: Kit, key: string, post: GrokPost): RenderChildren {
  const { Box } = k.el
  const m = post.metrics
  if ([m.replies, m.reposts, m.likes, m.views, m.bookmarks].every(one => one === null)) return null

  return (
    <Box key={key} flexDirection="row" alignItems="center">
      {Stat(k, `${key}-r`, 'comment', m.replies)}
      {Stat(k, `${key}-p`, 'arrows-cw', shownReposts(m))}
      {Stat(k, `${key}-l`, 'heart', m.likes)}
      {Stat(k, `${key}-v`, 'chart-bars', m.views)}
      {Stat(k, `${key}-b`, 'bookmark', m.bookmarks, true)}
    </Box>
  )
}

// ---------------------------------------------------------------------------
// Media

const MEDIA_WIDTH = 1000

function MediaGrid(k: Kit, key: string, post: GrokPost, pictures: Pictures, cap = mediaCap(post), isPreview = false): RenderChildren {
  const { Box, Text } = k.el
  const media = post.media
  if (media.length === 0) return null
  if (k.Svg === null) {
    return (
      <Text dimColor>
        {media.map(one => (one.type === 'photo' ? '▣ photo' : one.type === 'video' ? '▶ video' : '▶ GIF')).join('  ')}
      </Text>
    )
  }
  const { Svg } = k
  // One picture fills the width at 16:9 or its own shape; more sit two to a row, as on X.
  const isOne = media.length === 1
  const width = isOne ? MEDIA_WIDTH : MEDIA_WIDTH / 2
  // A preview keeps a short strip of each picture, cropped as X crops a grid.
  const height = isPreview
    ? Math.round(isOne ? MEDIA_WIDTH / 3.5 : MEDIA_WIDTH / 2 / (media.length === 2 ? 1.75 : 3.5))
    : isOne
      ? Math.round(MEDIA_WIDTH * (9 / 16))
      : Math.round((MEDIA_WIDTH / 2) * (media.length === 2 ? 1.12 : 0.62))
  const tile = (index: number) => {
    const one = media[index]
    if (one === undefined) return null

    return (
      <Box key={`${key}-m${index}`} flexGrow={1} flexShrink={1} width="50%" minWidth={0}>
        <Svg source={mediaFrame(pictureFor(pictures, one.url, 'media', cap), width, height, `${key}${index}`, { isVideo: one.type !== 'photo' })} alt={one.alt ?? `${one.type} in the post`} />
      </Box>
    )
  }
  if (isOne) return tile(0)
  const rows = media.length <= 2 ? [[0, 1]] : [[0, 1], [2, 3]]

  return (
    <Box key={key} flexDirection="column" rowGap="xs">
      {rows.map((row, r) => (
        <Box key={`${key}-row${r}`} flexDirection="row" columnGap="xs">
          {row.map(tile)}
        </Box>
      ))}
    </Box>
  )
}

// ---------------------------------------------------------------------------
// Posts

export type PostOptions = {
  maxLines?: number
  /** A short preview: a few lines, a strip of the pictures, the quoted post cut short (PREVIEW in embed.ts). */
  isPreview?: boolean
  /**
   * A post that folds: X's "Show more" (on a preview) or "Show less" (once
   * opened) on its own line under the text. In the pane's drawn card a Client
   * over it posts `{ fold: key }`; in the chat's native card it's a real
   * Button calling `onToggle`.
   */
  fold?: { key: string; onToggle: () => void }
}

function clientOf(k: Kit) {
  return (k.el as Partial<Elements['desktop']>).Client ?? null
}


function Quoted(k: Kit, key: string, post: GrokPost, pictures: Pictures, now: number, cap: number, isPreview = false): RenderChildren {
  const { Box, Text } = k.el

  return (
    <Box key={key} flexDirection="column" rowGap="xs" borderStyle="round" borderColor="subtle" paddingX="sm" paddingY="sm">
      <Box flexDirection="row" alignItems="center" columnGap="xs">
        {Pic(k, avatar(pictureFor(pictures, post.author.avatarUrl, 'avatar'), 20, post.author.name, `${key}a`), post.author.name, 20, 20)}
        {Identity(k, `${key}-id`, post, post.author, now, 'sm')}
      </Box>
      {post.replyTo === null ? null : ReplyingTo(k, `${key}-re`, post)}
      {postSegments(post).map(segmentLabel).join('').trim() === '' ? null : (
        <Text size="footnote" maxLines={isPreview ? PREVIEW.quotedLines : 4} wrap="wrap">
          {postSegments(post).map(segmentLabel).join('')}
        </Text>
      )}
      {isPreview ? null : MediaGrid(k, `${key}-media`, post, pictures, cap)}
    </Box>
  )
}

function Preview(k: Kit, key: string, post: GrokPost, pictures: Pictures, isShort = false): RenderChildren {
  const { Box, Text } = k.el
  const preview = post.linkPreview
  if (preview === null) return null
  const picture = preview.imageUrl === null || isShort ? null : pictureFor(pictures, preview.imageUrl, 'media', mediaCap(post))

  return (
    <Box key={key} flexDirection="column" borderStyle="round" borderColor="subtle" overflow="hidden">
      {picture === null || k.Svg === null ? null : Pic(k, mediaFrame(picture, MEDIA_WIDTH, Math.round(MEDIA_WIDTH / 1.91), `${key}p`, { radius: 0 }), preview.title)}
      <Box flexDirection="column" paddingX="sm" paddingY="xs">
        <Text size="footnote" dimColor wrap="truncate-end">
          {preview.domain}
        </Text>
        <Text size="footnote" weight="semibold" maxLines={2} wrap="wrap">
          {Linked(k, `${key}-a`, preview.url, preview.title)}
        </Text>
      </Box>
    </Box>
  )
}

/** One X post in its own card. */
export function Post(k: Kit, key: string, post: GrokPost, pictures: Pictures, now: number, options: PostOptions = {}): RenderElement {
  return k.embed !== null && k.Svg !== null ? Embedded(k, `${key}-card`, post, pictures, now, options) : Card(k, `${key}-card`, post, pictures, now, options)
}

/** One X post in its own card, as the Grok Bot app's X card draws it. */
function Card(k: Kit, key: string, post: GrokPost, pictures: Pictures, now: number, options: PostOptions): RenderElement {
  const { Box, Text } = k.el
  const size = 40
  const isPreview = options.isPreview === true
  const maxLines = isPreview ? Math.min(options.maxLines ?? PREVIEW.lines, PREVIEW.lines) : options.maxLines

  return (
    <Box key={key} flexDirection="column" rowGap="sm" borderStyle="round" borderColor="subtle" paddingX="md" paddingY="md">
      <Box flexDirection="row" alignItems="center" columnGap="sm">
        {Pic(k, avatar(pictureFor(pictures, post.author.avatarUrl, 'avatar'), size, post.author.name, key), post.author.name, size, size)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          {Identity(k, `${key}-id`, post, post.author, now)}
          {post.replyTo === null ? null : ReplyingTo(k, `${key}-re`, post)}
        </Box>
        {Pic(k, xLogo(16), 'X', 16, 16, <Text dimColor>𝕏</Text>)}
      </Box>
      {/* A preview draws paragraphs back to back, so its lines are all words: a blank line can't hide that there's more. */}
      {Body(k, `${key}-text`, isPreview ? collapsed(postSegments(post)) : postSegments(post), maxLines)}
      {options.fold === undefined ? null : FoldLink(k, `${key}-fold`, options.fold.onToggle, isPreview)}
      {MediaGrid(k, `${key}-media`, post, pictures, mediaCap(post), isPreview)}
      {post.quoted === null ? null : Quoted(k, `${key}-q`, post.quoted, pictures, now, mediaCap(post), isPreview)}
      {Preview(k, `${key}-lp`, post, pictures, isPreview)}
      {StatRow(k, `${key}-stats`, post)}
    </Box>
  )
}

/** "Replying to @a and @b" (or "@a and 2 others"), as X writes it. */
function ReplyingTo(k: Kit, key: string, post: GrokPost): RenderChildren {
  const { Text } = k.el
  const names = replyingTo(post)
  const at = (name: string, i: number) => (
    <Text key={`${key}-n${i}`} color="#1d9bf0">
      {`@${name}`}
    </Text>
  )

  return (
    <Text key={key} size="footnote" dimColor wrap="truncate-end">
      {'Replying to '}
      {names.length <= 2 ? names.flatMap((name, i) => (i === 0 ? [at(name, i)] : [' and ', at(name, i)])) : [at(names[0] ?? '', 0), ` and ${names.length - 1} others`]}
    </Text>
  )
}

/** A preview's parts with paragraphs back to back, so its lines are all words. */
function collapsed(segments: readonly Segment[]): Segment[] {
  return segments.map(one => (one.kind === 'text' ? { ...one, text: one.text.replace(/\n\s*\n+/g, '\n') } : one))
}

/** The native card's fold link: X's "Show more" / "Show less" under the text, a real Button. */
function FoldLink(k: Kit, key: string, onToggle: () => void, isPreview: boolean): RenderChildren {
  const { Box, Text, Button } = k.el

  return (
    <Box key={key} flexDirection="row">
      <Button key={`${key}-btn`} plain onPress={onToggle}>
        <Text color="#1d9bf0">{isPreview ? 'Show more' : 'Show less'}</Text>
      </Button>
    </Box>
  )
}

/** The alt text of an embedded post: who wrote it and what it says. */
export function embedAlt(post: GrokPost): string {
  const text = postText(post).replace(/\s+/g, ' ').trim()

  return `Post by ${post.author.name} (@${post.author.username}): ${text.length > 200 ? `${text.slice(0, 199)}…` : text}`
}


/**
 * Where the action row starts and ends inside the card, in the pane's columns
 * (whole ones: a pane takes no part cells). The card's text starts 17 px in (its
 * border and 16 px padding); two columns are about 17.8.
 */
const BAR_INSET = Math.round(17 / PX_PER_COLUMN)

/**
 * A post as X's embed. The card is the control, as an embed is: a transparent
 * block over it opens the post on X (a Button or Link holds text alone, never a
 * picture).
 */
function Embedded(k: Kit, key: string, post: GrokPost, pictures: Pictures, now: number, options: PostOptions): RenderElement {
  const { Box } = k.el
  const embed = k.embed as NonNullable<Kit['embed']>
  const Svg = k.Svg as NonNullable<Kit['Svg']>
  const Client = clientOf(k)
  const cap = mediaCap(post)
  const input = {
    post,
    width: embed.width,
    avatar: embedPicture(pictureFor(pictures, post.author.avatarUrl, 'avatar')),
    media: post.media.map(one => embedPicture(pictureFor(pictures, one.url, 'media', cap))),
    quotedAvatar: post.quoted === null ? null : embedPicture(pictureFor(pictures, post.quoted.author.avatarUrl, 'avatar')),
    quotedMedia: post.quoted === null ? [] : post.quoted.media.map(one => embedPicture(pictureFor(pictures, one.url, 'media', cap))),
    offsetMinutes: embed.offsetMinutes,
    now,
    maxLines: options.maxLines,
    isPreview: options.isPreview === true,
    fold: options.fold === undefined ? undefined : options.isPreview === true ? ('more' as const) : ('less' as const),
    actions: false,
    bar: true,
    id: key,
  }
  // One Svg holds 131,072 characters: past that, pictures give way to their placeholders.
  let drawn = embedSvg(input)
  if (drawn.source.length > 131000) drawn = embedSvg({ ...input, media: input.media.map(() => null), quotedMedia: input.quotedMedia.map(() => null) })
  if (drawn.source.length > 131000) drawn = embedSvg({ ...input, media: input.media.map(() => null), quotedMedia: [], avatar: null, quotedAvatar: null })
  const url = post.url
  const layer = (child: RenderElement, extra: { display?: 'none'; hover?: { display: 'flex' } } = {}) => (
    <Box position="absolute" top={0} left={0} right={0} bottom={0} overflow="hidden" {...extra}>
      {child}
    </Box>
  )

  return (
    <Box key={key} position="relative">
      {/* Every picture of the card is drawn at the card's own pixel size, so the layers over it line up with it. */}
      <Svg source={drawn.source} alt={embedAlt(post)} width={drawn.width} height={drawn.height} />
      {layer(
        <Svg
          source={hoverTint(drawn.width, drawn.height, drawn.foldTop === null ? null : { top: drawn.foldTop, label: options.isPreview === true ? 'Show more' : 'Show less' })}
          alt="Highlighted"
          width={drawn.width}
          height={drawn.height}
        />,
        { display: 'none', hover: { display: 'flex' } },
      )}
      {Client === null || url === null ? null : Clicks(k, key, drawn, url, options.fold?.key ?? null)}
    </Box>
  )
}

/** How far the fold link's click area reaches past the label, in px: over it, under it and after it. */
const FOLD_REACH = 8

/**
 * A see-through drawing `height` px tall, at the card's own pixel size as
 * the card is drawn, so what follows it in a column starts exactly that far
 * down the card. Its alt is not empty: the
 * desktop app collapses an Svg with an empty alt to nothing.
 */
function spacer(width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="none"/></svg>`
}

/**
 * The card's clicks, in one layer over it, painted last. A click goes to
 * whatever is on top where it lands, so every part of the card is covered by
 * a Client and nothing else: an opener (press.ts, {open: url}) everywhere but
 * the fold link, whose own Client (tap.ts, {fold: key}) covers the label and
 * FOLD_REACH px around it.
 *
 * A pane gives a mod its columns' width but not its rows' height, so the
 * link's row isn't placed by a row offset: a see-through spacer exactly as
 * tall as the card above it (on the card's own scale) pushes it down, with an
 * opener laid over the spacer. Then the link's row: its Client, and an opener
 * for the rest of the row. Then an opener for the rest of the card. Each
 * opener is drawn over-large and clipped by its box.
 */
function Clicks(k: Kit, key: string, drawn: { width: number; height: number; foldTop: number | null }, url: string, foldKey: string | null): RenderElement {
  const { Box } = k.el
  const Client = clientOf(k) as NonNullable<ReturnType<typeof clientOf>>
  const columns = Math.ceil(drawn.width / PX_PER_COLUMN) + 1
  // Rows are at least 10 px, so this reaches past the card's foot; the layer clips it.
  const rows = Math.ceil(drawn.height / 10) + 1
  const opener = (part: string, size = { columns, rows }) => <Client key={`${key}-${part}`} module="./press.ts" props={{ ...size, url }} />
  const box = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' } as const
  if (foldKey === null || drawn.foldTop === null) return <Box {...box}>{opener('open')}</Box>
  const Svg = k.Svg as NonNullable<Kit['Svg']>
  const above = Math.max(1, drawn.foldTop - FOLD_REACH)
  // The text starts 17 px in (border 1, padding 16).
  const foldColumns = Math.ceil((17 + FOLD.width + FOLD_REACH) / PX_PER_COLUMN)

  return (
    <Box {...box} flexDirection="column">
      <Box key={`${key}-above`} position="relative" overflow="hidden" flexShrink={0}>
        <Svg source={spacer(drawn.width, above)} alt="Space over the post's Show more" width={drawn.width} height={above} />
        <Box position="absolute" top={0} left={0} right={0} bottom={0} overflow="hidden">
          {opener('open-above')}
        </Box>
      </Box>
      {/* Two rows (32 to 40 px): the label's 20 px, FOLD_REACH over it, and the step before the time. */}
      <Box key={`${key}-fold-row`} flexDirection="row" overflow="hidden" flexShrink={0}>
        <Client key={`${key}-fold-tap`} module="./tap.ts" props={{ columns: foldColumns, rows: 2, message: { fold: foldKey } }} />
        {opener('open-beside', { columns, rows: 2 })}
      </Box>
      {opener('open-below')}
    </Box>
  )
}

/** Posts one under another, each its own card; `options` may differ per post. */
export function Timeline(
  k: Kit,
  key: string,
  posts: readonly GrokPost[],
  pictures: Pictures,
  now: number,
  options: PostOptions | ((post: GrokPost, index: number) => PostOptions) = {},
): RenderElement {
  const { Box } = k.el

  return (
    <Box key={key} flexDirection="column" rowGap="sm">
      {posts.map((post, i) => Post(k, `${key}-p${i}`, post, pictures, now, typeof options === 'function' ? options(post, i) : options))}
    </Box>
  )
}

// ---------------------------------------------------------------------------
// Accounts

function Count(k: Kit, key: string, value: number | null, word: string): RenderChildren {
  const { Text } = k.el
  if (value === null) return null

  return (
    <Text key={key} size="footnote">
      <Text weight="semibold">{profileCount(value)}</Text>
      <Text dimColor>{` ${word}`}</Text>
    </Text>
  )
}

/** An X account, as the Grok Bot app's profile card draws it. */
export function Profile(k: Kit, key: string, user: GrokUser, pictures: Pictures): RenderElement {
  const { Box, Text } = k.el
  const facts: { icon: XIcon; text: string }[] = []
  if (user.location !== null) facts.push({ icon: 'map-pin', text: user.location })
  const since = joined(user.joinedAt)
  if (since !== null) facts.push({ icon: 'calendar', text: since })
  const website = user.website ?? null

  return (
    <Box key={key} flexDirection="column" rowGap="sm" borderStyle="round" borderColor="subtle" paddingX="md" paddingY="md">
      <Box flexDirection="row" alignItems="center" columnGap="sm">
        {Pic(k, avatar(pictureFor(pictures, user.avatarUrl, 'avatar'), 56, user.name, key), user.name, 56, 56)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Box flexDirection="row" alignItems="center" columnGap="xs">
            <Text weight="semibold" wrap="truncate-end">
              {user.name}
            </Text>
            {Seal(k, user)}
          </Box>
          <Text dimColor wrap="truncate-end">{`@${user.username}`}</Text>
        </Box>
        {Pic(k, xLogo(16), 'X', 16, 16, <Text dimColor>𝕏</Text>)}
      </Box>
      {user.bio === null ? null : Body(k, `${key}-bio`, segmentsOf(user.bio))}
      {facts.length === 0 && website === null ? null : (
        <Box flexDirection="row" columnGap="md" flexWrap="wrap">
          {facts.map(fact => (
            <Box key={`${key}-${fact.icon}`} flexDirection="row" alignItems="center" columnGap="xs">
              {Icon(k, fact.icon, 'dim', 14)}
              <Text size="footnote" dimColor>
                {fact.text}
              </Text>
            </Box>
          ))}
          {website === null ? null : (
            <Box key={`${key}-link`} flexDirection="row" alignItems="center" columnGap="xs">
              {Icon(k, 'link', 'dim', 14)}
              <Text size="footnote" color="#1d9bf0">
                {Linked(k, `${key}-site`, website, website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}
              </Text>
            </Box>
          )}
        </Box>
      )}
      <Box flexDirection="row" columnGap="md">
        {Count(k, `${key}-following`, user.followingCount, 'Following')}
        {Count(k, `${key}-followers`, user.followersCount, 'Followers')}
        {Count(k, `${key}-posts`, user.postsCount, 'Posts')}
      </Box>
    </Box>
  )
}

export type Tint = Color

/** An https address on X itself (x.com or twitter.com): the only kind a card opens. */
export function isXUrl(url: string | null): url is string {
  if (url === null) return false
  try {
    const parsed = new URL(url)

    return parsed.protocol === 'https:' && /^(www\.|mobile\.)?(x|twitter)\.com$/i.test(parsed.hostname)
  } catch {
    return false
  }
}
