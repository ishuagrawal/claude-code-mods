// The Grok Bot app's shimmering status line ("Searching for a post"): its
// `sand-shimmer-text` style, copied exactly. The text is clipped to a gradient
// that runs from the text color at 40% up to full and back, twice the line's
// width, sliding from 200% to −200% over 2.2 s in 60 steps, forever. Drawn as
// HTML inside an SVG image, where Chromium still runs the CSS animation.

import { SF_QUOTE15 } from './font'

const FONT_SIZE = 12
const LINE = 17
/** One sweep of the shimmer, in seconds. */
const SWEEP = 2.2

function esc(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** The line's width in px, from San Francisco's widths (a little wider at 12 px than at 15). */
export function shimmerWidth(text: string): number {
  let em = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 32
    em += cp >= 32 && cp < 127 ? (SF_QUOTE15.ascii[cp - 32] ?? 0.55) : (SF_QUOTE15.extra[ch] ?? 0.6)
  }

  return Math.ceil(em * FONT_SIZE * 1.04) + 2
}

/**
 * The status line as a shimmering SVG, at most `maxWidth` px wide (cut with "…" past it).
 * `atSeconds` is where in the sweep it starts, as faceSvg's: a redraw carries on, not over.
 */
export function shimmerSvg(text: string, maxWidth: number, atSeconds = 0): { source: string; width: number; height: number } {
  const width = Math.max(8, Math.min(maxWidth, shimmerWidth(text)))
  const at = Math.round((((atSeconds % SWEEP) + SWEEP) % SWEEP) * 100) / 100
  const style =
    `.l{--ink:#141413;font:${FONT_SIZE}px/${LINE}px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;` +
    `background-image:linear-gradient(90deg,color-mix(in srgb,var(--ink) 40%,transparent) 0%,color-mix(in srgb,var(--ink) 40%,transparent) 25%,var(--ink) 60%,color-mix(in srgb,var(--ink) 40%,transparent) 75%,color-mix(in srgb,var(--ink) 40%,transparent) 100%);` +
    `background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:sh ${SWEEP}s steps(60,end) -${at}s infinite}` +
    `@media (prefers-color-scheme: dark){.l{--ink:#faf9f5}}` +
    `@media (prefers-reduced-motion: reduce){.l{animation:none}}` +
    `@keyframes sh{0%{background-position:200% 0}to{background-position:-200% 0}}`

  return {
    source:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${LINE}" width="${width}" height="${LINE}"><style>${style}</style>` +
      `<foreignObject x="0" y="0" width="${width}" height="${LINE}"><div xmlns="http://www.w3.org/1999/xhtml" class="l">${esc(text)}</div></foreignObject></svg>`,
    width,
    height: LINE,
  }
}
