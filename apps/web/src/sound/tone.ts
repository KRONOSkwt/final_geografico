/**
 * Offline feedback tone generated with AudioContext (no audio files, docs/02
 * section 6.1). The mute decision is pure and testable; playback is browser-only.
 */

export function shouldPlayTone(muted: boolean): boolean {
  return !muted
}

export type ToneOptions = { frequency?: number; durationMs?: number; gain?: number }

export function playTone(context: AudioContext, { frequency = 660, durationMs = 120, gain = 0.05 }: ToneOptions = {}): void {
  const oscillator = context.createOscillator()
  const amplifier = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = frequency
  amplifier.gain.value = gain
  oscillator.connect(amplifier)
  amplifier.connect(context.destination)
  oscillator.start()
  oscillator.stop(context.currentTime + durationMs / 1000)
}
