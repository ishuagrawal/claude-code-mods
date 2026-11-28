import type { ClientModule, JsonValue } from 'claude-code'

/**
 * A transparent block over a word drawn as plain Text (the band's "Open"): a
 * left click posts `message` to the hooks module. A native Button would do, but
 * desktop draws its label a couple of pixels above the Text beside it.
 */
export type TapProps = { columns: number; rows: number; message: JsonValue }

const Tap: ClientModule<TapProps, true> = (props, surface) => {
  const { Box } = surface.elements
  if (surface.state === undefined) {
    surface.setState(true)
    surface.onPointer(event => {
      const isLeft = event.button === undefined || event.button === 'left'
      if (event.type === 'up' && isLeft) surface.post(props.message)
    })
  }

  return Box({ width: props.columns, height: props.rows })
}

export default Tap
