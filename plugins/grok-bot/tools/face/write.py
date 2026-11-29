"""Writes hooks/face.ts from the loop loop.py made.

    python3 -I write.py <loop.json> <mod>/hooks/face.ts
"""
import json, sys

d = json.load(open(sys.argv[1]))
head = f"""// The Grok Bot face at work, baked from the Grok Bot app's own face engine
// (/Applications/Grok Bot.app, index.eager-common: its face controller and
// renderer, in its `working` state, which plays the Working_A–F clips).
// {d['seconds']} s of {', '.join(d['clips'])}, keyframed {d['fps']} times a second at 40 px, each eye
// resampled to 14 points so the drawing glides between keyframes; its last
// keyframe is its first, so it loops without a seam. The app draws the eyes as
// holes in the body, and so does this. Regenerate with tools/face, never by hand.

export const FACE_WORKING = {{ seconds: {d['seconds']}, body: {json.dumps(d['body'])}, eyes: {json.dumps(d['eyes'])} }} as const
"""
template = '''
/**
 * The face as an animated SVG, `size` px square: the body in the text color
 * (white on dark, as the app draws it), the eyes cut out of it, their 14-point
 * outlines rounded off by a thin round-joined stroke.
 *
 * `atSeconds` is where in the loop the drawing starts (any clock: it is taken
 * modulo the loop). A surface that rebuilds the picture on each redraw starts
 * its animation over, so a caller that redraws passes the time, and each new
 * picture carries on where the last one was.
 */
export function faceSvg(size: number, id: string, atSeconds = 0): string {
  const mask = `fm-${id.replace(/[^\\w-]/g, '')}`
  const first = (values: string) => values.slice(0, values.indexOf(';'))
  const at = Math.round((((atSeconds % FACE_WORKING.seconds) + FACE_WORKING.seconds) % FACE_WORKING.seconds) * 100) / 100
  const animate = (values: string) => `<animate attributeName="d" begin="-${at}s" dur="${FACE_WORKING.seconds}s" repeatCount="indefinite" calcMode="linear" values="${values}"/>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6.5 6.5 27 27" width="${size}" height="${size}">` +
    `<style>.ink{fill:#141413}@media (prefers-color-scheme: dark){.ink{fill:#faf9f5}}</style>` +
    `<defs><mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="40" height="40"><rect width="40" height="40" fill="#fff"/>` +
    `<path fill="#000" stroke="#000" stroke-width=".45" stroke-linejoin="round" d="${first(FACE_WORKING.eyes)}">${animate(FACE_WORKING.eyes)}</path></mask></defs>` +
    `<path class="ink" mask="url(#${mask})" d="${first(FACE_WORKING.body)}">${animate(FACE_WORKING.body)}</path></svg>`
  )
}
'''
open(sys.argv[2], 'w').write(head + template)
print('wrote', sys.argv[2])
