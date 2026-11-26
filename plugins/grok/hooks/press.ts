import type { ClientModule } from 'claude-code'

/**
 * A transparent block over a post's card that makes the drawing itself the
 * control (a Button or Link holds text alone, never a picture), as Relay's
 * image tiles do: a click opens the post on X.
 */
export type PressProps = { columns: number; rows: number; url: string }

const Press: ClientModule<PressProps, true> = (props, surface) => {
  const { Box } = surface.elements
  if (surface.state === undefined) {
    surface.setState(true)
    surface.onPointer(event => {
      const isLeft = event.button === undefined || event.button === 'left'
      if (event.type === 'up' && isLeft) surface.post({ open: props.url })
    })
  }

  return Box({ width: props.columns, height: props.rows })
}

export default Press
