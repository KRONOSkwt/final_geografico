/** Camera mode switch (orbit, street, tower top) and the sound toggle. */

import { playFeedback } from '../sound/feedback'
import { useAppStore, type CameraMode } from '../store/useAppStore'

const MODES: Array<{ mode: CameraMode; label: string }> = [
  { mode: 'orbit', label: 'Órbita' },
  { mode: 'street', label: 'Calle' },
  { mode: 'tower', label: 'Cima de torre' },
]

export function CameraPanel() {
  const cameraMode = useAppStore((state) => state.cameraMode)
  const setCameraMode = useAppStore((state) => state.setCameraMode)
  const muted = useAppStore((state) => state.muted)
  const toggleMuted = useAppStore((state) => state.toggleMuted)

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Cámara y sonido">
      <h2 className="font-medium">Cámara</h2>
      <div className="mt-2 flex gap-1">
        {MODES.map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            onClick={() => setCameraMode(mode)}
            className={`flex-1 rounded px-2 py-1 text-xs ${cameraMode === mode ? 'bg-orange-600 text-white' : 'bg-slate-800 hover:bg-slate-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          toggleMuted()
          playFeedback(!muted, 520)
        }}
        className="mt-2 w-full rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
      >
        {muted ? 'Sonido: desactivado' : 'Sonido: activado'}
      </button>
    </section>
  )
}
