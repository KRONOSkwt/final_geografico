/**
 * Per-frame input aggregation for keyboard and USB gamepad. Values live in refs
 * and are read inside useFrame; nothing here triggers a React render.
 */

export type KeyState = {
  forward: boolean
  back: boolean
  left: boolean
  right: boolean
  sprint: boolean
}

export function emptyKeys(): KeyState {
  return { forward: false, back: false, left: false, right: false, sprint: false }
}

/** Maps a KeyboardEvent code to a key field, or null when unrelated. */
export function keyField(code: string): keyof KeyState | null {
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      return 'forward'
    case 'KeyS':
    case 'ArrowDown':
      return 'back'
    case 'KeyA':
    case 'ArrowLeft':
      return 'left'
    case 'KeyD':
    case 'ArrowRight':
      return 'right'
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'sprint'
    default:
      return null
  }
}

/** Applies one keyboard event to a mutable key state. */
export function applyKey(keys: KeyState, code: string, pressed: boolean): void {
  const field = keyField(code)
  if (field) keys[field] = pressed
}

export type PadLike = { axes: ArrayLike<number>; buttons: ArrayLike<{ pressed: boolean }> }

export type AggregatedInput = {
  forward: number
  strafe: number
  sprint: boolean
  lookX: number
  lookY: number
}

const DEAD_ZONE = 0.15

function withDeadZone(value: number): number {
  return Math.abs(value) < DEAD_ZONE ? 0 : value
}

/** Combines keyboard state and an optional gamepad into one frame input. */
export function aggregateInput(keys: KeyState, pad: PadLike | null): AggregatedInput {
  let forward = 0
  let strafe = 0
  if (keys.forward) forward += 1
  if (keys.back) forward -= 1
  if (keys.right) strafe += 1
  if (keys.left) strafe -= 1

  let lookX = 0
  let lookY = 0
  let sprint = keys.sprint
  if (pad) {
    const axisX = withDeadZone(pad.axes[0] ?? 0)
    const axisY = withDeadZone(pad.axes[1] ?? 0)
    strafe += axisX
    forward -= axisY
    // Right stick looks around; the button A (index 0) sprints.
    lookX = withDeadZone(pad.axes[2] ?? 0)
    lookY = withDeadZone(pad.axes[3] ?? 0)
    sprint = sprint || Boolean(pad.buttons[0]?.pressed)
  }

  const clamp = (value: number) => Math.max(-1, Math.min(1, value))
  return { forward: clamp(forward), strafe: clamp(strafe), sprint, lookX, lookY }
}
