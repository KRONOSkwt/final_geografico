/** Offline Leaflet map: local basemap overlay, local vectors, API places, tower control. */

import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useCoverageRequest } from '../hooks/useCoverageRequest'
import { forwardUtm, inverseUtm } from '../geo/utm'
import { newTower } from '../lib/towers'
import { useAppStore } from '../store/useAppStore'
import { renderCoverageImage } from './coverageImage'
import { resolveClickIntent } from './clickIntent'

export function Map2DView({ generation }: { generation: LoadedGeneration }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clickHandler = useRef<(latlng: L.LatLng) => void>(() => {})
  const [cursor, setCursor] = useState<{ lon: number; lat: number } | null>(null)
  const requestCoverage = useCoverageRequest()

  const bounds = generation.spatialConfig.bounds_wgs84
  const places = useAppStore((state) => state.places)
  const towers = useAppStore((state) => state.towers)
  const mask = useAppStore((state) => state.coverage.mask)
  const coverageVisible = useAppStore((state) => state.layers.coverage)
  const populationVisible = useAppStore((state) => state.layers.population)
  const placePick = useAppStore((state) => state.placePick)
  const placePreview = useAppStore((state) => state.placePreview)

  // The click always sees the latest closure.
  clickHandler.current = (latlng) => {
    const { x, y } = forwardUtm(latlng.lng, latlng.lat)
    const state = useAppStore.getState()
    const intent = resolveClickIntent(state.placePick, latlng.lng, latlng.lat, x, y)
    if (intent.kind === 'place') {
      state.pickPlace(intent.lon, intent.lat)
      return
    }
    if (!generation.grid.utmToCell(intent.utmX, intent.utmY)) return
    const current = state.towers.find((entry) => entry.id === state.activeTowerId) ?? state.towers[0]
    const tower = current ? { ...current, utm_x: intent.utmX, utm_y: intent.utmY } : newTower('tower-1', intent.utmX, intent.utmY)
    state.upsertTower(tower)
    void requestCoverage(useAppStore.getState().towers, state.curvature)
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const map = L.map(container, { attributionControl: false, minZoom: 10, maxZoom: 18 })
    const latLngBounds = L.latLngBounds([bounds[1], bounds[0]], [bounds[3], bounds[2]])
    map.fitBounds(latLngBounds)
    map.setMaxBounds(latLngBounds.pad(0.5))
    L.control.scale({ imperial: false }).addTo(map)
    map.on('mousemove', (event: L.LeafletMouseEvent) => setCursor({ lon: event.latlng.lng, lat: event.latlng.lat }))
    // Only clear the coordinate readout when the pointer really leaves the map.
    // A per-element `mouseout` (markers, vectors, controls) must not blank it.
    const mapContainer = map.getContainer()
    const onLeave = () => setCursor(null)
    mapContainer.addEventListener('mouseleave', onLeave)
    const onClick = (event: L.LeafletMouseEvent) => clickHandler.current(event.latlng)
    map.on('click', onClick)
    mapRef.current = map
    return () => {
      mapContainer.removeEventListener('mouseleave', onLeave)
      map.off('click', onClick)
      map.remove()
      mapRef.current = null
    }
  }, [bounds])

  // Basemap overlay: the 2D reprojection of the local cartography.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const overlay = L.imageOverlay('/api/assets/basemap.webp', L.latLngBounds([bounds[1], bounds[0]], [bounds[3], bounds[2]])).addTo(map)
    return () => {
      overlay.remove()
    }
  }, [bounds])

  // Local vectors, no remote tiles.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const controller = new AbortController()
    let roads: L.GeoJSON | null = null
    let hydrography: L.GeoJSON | null = null
    Promise.all([
      fetch('/api/assets/roads.geojson', { signal: controller.signal }).then((response) => response.json()),
      fetch('/api/assets/hydrography.geojson', { signal: controller.signal }).then((response) => response.json()),
    ])
      .then(([roadData, hydroData]) => {
        if (controller.signal.aborted) return
        roads = L.geoJSON(roadData, { style: { color: '#e2e8f0', weight: 1, opacity: 0.55 } }).addTo(map)
        hydrography = L.geoJSON(hydroData, { style: { color: '#38bdf8', weight: 1.2, opacity: 0.7 } }).addTo(map)
      })
      .catch(() => {})
    return () => {
      controller.abort()
      roads?.remove()
      hydrography?.remove()
    }
  }, [])

  // Population layer (toggled independently).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !populationVisible) return
    const controller = new AbortController()
    let layer: L.GeoJSON | null = null
    fetch('/api/assets/population_grid.geojson', { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (controller.signal.aborted) return
        layer = L.geoJSON(data, {
          style: (feature) => {
            const population = Number((feature?.properties as { population?: unknown } | null)?.population ?? 0)
            return {
              color: 'transparent',
              weight: 0,
              fillColor: '#f4a261',
              fillOpacity: Math.min(0.65, 0.15 + population / 2000),
            }
          },
        }).addTo(map)
      })
      .catch(() => {})
    return () => {
      controller.abort()
      layer?.remove()
    }
  }, [populationVisible])

  // Places from the API only.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const group = L.layerGroup().addTo(map)
    for (const place of places) {
      const marker = L.circleMarker([place.lat, place.lon], {
        radius: 5,
        color: '#0f172a',
        weight: 1,
        fillColor: place.color_hex,
        fillOpacity: 1,
      })
      marker.bindTooltip(`${place.name} · ${place.elev_msnm.toFixed(1)} m`)
      marker.on('click', () => useAppStore.getState().selectPlace(place.id))
      group.addLayer(marker)
    }
    return () => {
      group.remove()
    }
  }, [places])

  // Pulsing preview of the point picked for a new place (docs/05 section 3.1).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !placePreview) return
    const icon = L.divIcon({
      className: '',
      html: '<div class="place-pick-marker"><span class="ring"></span><span class="ring delay"></span><span class="dot"></span></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    })
    const marker = L.marker([placePreview.lat, placePreview.lon], { icon, interactive: false, keyboard: false }).addTo(map)
    return () => {
      marker.remove()
    }
  }, [placePreview])

  // Tower marker and radius.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const tower = towers[0]
    if (!tower) return
    const { lon, lat } = inverseUtm(tower.utm_x, tower.utm_y)
    const marker = L.circleMarker([lat, lon], { radius: 8, color: '#f97316', weight: 2, fillColor: '#fdba74', fillOpacity: 1 }).addTo(map)
    const radius = L.circle([lat, lon], { radius: tower.radius_max_m, color: '#f97316', weight: 1, opacity: 0.6, fillOpacity: 0.05 }).addTo(map)
    return () => {
      marker.remove()
      radius.remove()
    }
  }, [towers])

  // Accepted coverage mask, reprojected pixel by pixel.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !coverageVisible || !mask) return
    const image = renderCoverageImage(generation.grid, bounds, mask, 512)
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d')?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0)
    const overlay = L.imageOverlay(canvas.toDataURL('image/png'), L.latLngBounds([bounds[1], bounds[0]], [bounds[3], bounds[2]])).addTo(map)
    return () => {
      overlay.remove()
    }
  }, [mask, coverageVisible, generation.grid, bounds])

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className={`h-full w-full bg-slate-900 ${placePick ? 'cursor-crosshair' : ''}`}
        aria-label="Mapa 2D"
      />
      {cursor && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-slate-950/80 px-2 py-1 font-mono text-xs text-slate-200">
          {cursor.lat.toFixed(5)}, {cursor.lon.toFixed(5)}
        </div>
      )}
    </div>
  )
}
