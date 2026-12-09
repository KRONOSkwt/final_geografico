/** Layer visibility/opacity and the Tarija solar hour. */

import { useAppStore } from '../store/useAppStore'

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)
  return `${hours.toString().padStart(2, '0')}:${rest.toString().padStart(2, '0')}`
}

export function LayersPanel() {
  const layers = useAppStore((state) => state.layers)
  const toggleLayer = useAppStore((state) => state.toggleLayer)
  const opacity = useAppStore((state) => state.coverageOpacity)
  const setOpacity = useAppStore((state) => state.setCoverageOpacity)
  const solarMinutes = useAppStore((state) => state.solarMinutes)
  const setSolarMinutes = useAppStore((state) => state.setSolarMinutes)

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Layers and solar time">
      <h2 className="font-medium">Layers</h2>
      <label className="mt-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={layers.coverage} onChange={() => toggleLayer('coverage')} />
        Coverage
      </label>
      <label className="mt-1 flex items-center gap-2 text-xs">
        <span className="w-16 text-slate-400">Opacity</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={opacity}
          onChange={(event) => setOpacity(Number(event.target.value))}
          className="flex-1"
        />
        <span className="w-8 text-right font-mono">{Math.round(opacity * 100)}%</span>
      </label>
      <label className="mt-1 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={layers.population} onChange={() => toggleLayer('population')} />
        Population
      </label>
      <label className="mt-2 flex items-center gap-2 text-xs">
        <span className="w-16 text-slate-400">Solar</span>
        <input
          type="range"
          min={0}
          max={1439}
          step={10}
          value={solarMinutes}
          onChange={(event) => setSolarMinutes(Number(event.target.value))}
          className="flex-1"
        />
        <span className="w-10 text-right font-mono">{formatMinutes(solarMinutes)}</span>
      </label>
    </section>
  )
}
