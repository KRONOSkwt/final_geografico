import { Canvas } from '@react-three/fiber'
import { Component, StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { fetchHealth, type Health } from './health'
import './index.css'

type RequestState =
  | { kind: 'loading' }
  | { kind: 'received'; health: Health }
  | { kind: 'failed' }

const unavailable = <p role="status" className="p-4 text-slate-300">WebGL is unavailable.</p>

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? unavailable : this.props.children
  }
}

function App() {
  const [request, setRequest] = useState<RequestState>({ kind: 'loading' })
  const [graphicsReady, setGraphicsReady] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth(fetch, controller.signal).then(
      (health) => {
        if (!controller.signal.aborted) setRequest({ kind: 'received', health })
      },
      () => {
        if (!controller.signal.aborted) setRequest({ kind: 'failed' })
      },
    )
    return () => controller.abort()
  }, [])

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 py-12 text-slate-100">
      <h1 className="text-4xl font-semibold tracking-tight">Ojo del Valle</h1>
      <p className="mt-2 text-slate-300">Tarija visibility and coverage analysis</p>

      <section aria-label="Service status" aria-live="polite" className="mt-7 rounded-lg border border-slate-700 p-5">
        <h2 className="text-lg font-medium">Service status</h2>
        {request.kind === 'loading' && <p className="mt-2">Checking the API…</p>}
        {request.kind === 'failed' && <p className="mt-2">Unable to reach the API.</p>}
        {request.kind === 'received' && (
          <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
            <dt>API</dt><dd>{request.health.status === 'ok' ? 'Online' : 'Degraded'}</dd>
            <dt>PostGIS</dt><dd>{request.health.db_connected ? 'Connected' : 'Unavailable'}</dd>
            <dt>Analytical data</dt><dd>{request.health.dsm_loaded ? 'Loaded' : 'Not loaded'}</dd>
          </dl>
        )}
      </section>

      <figure className="mt-7">
        <div className="h-56 overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
          <SceneBoundary>
            <Canvas camera={{ position: [2.7, 2, 3] }} fallback={unavailable} onCreated={() => setGraphicsReady(true)}>
              <ambientLight intensity={0.7} />
              <directionalLight position={[3, 5, 2]} intensity={2} />
              <mesh rotation={[0.2, 0.4, 0]}>
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial color="#38bdf8" roughness={0.45} />
              </mesh>
            </Canvas>
          </SceneBoundary>
        </div>
        <figcaption className="mt-2 text-sm text-slate-300">
          {graphicsReady ? 'WebGL preview ready.' : 'WebGL preview'}
        </figcaption>
      </figure>
    </main>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Application root is missing.')

document.body.classList.add('bg-slate-950')
createRoot(root).render(<StrictMode><App /></StrictMode>)
