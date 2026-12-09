/** Shared AudioContext feedback for UI events (browser-only, no audio files). */

import { playTone, shouldPlayTone } from './tone'

let sharedContext: AudioContext | null = null

/** Plays a short tone unless muted; failures are non-fatal (sound is optional). */
export function playFeedback(muted: boolean, frequency = 660): void {
  if (!shouldPlayTone(muted)) return
  try {
    sharedContext ??= new AudioContext()
    void sharedContext.resume()
    playTone(sharedContext, { frequency })
  } catch {
    // Audio is unavailable in this environment; ignore.
  }
}
