# Ojo del Valle

**Integrantes del equipo:** _(completar nombres)_

**Modalidad elegida:** Modalidad A — Web con complemento VR (misma fuente de datos PostGIS).

## Propósito y necesidad a la que responde

Analizador SIG territorial y de línea de vista (*viewshed*) y cobertura para Tarija: calcula qué área, edificios y población alcanza una o varias torres de radio sobre el relieve y los edificios reales, y lo presenta como mapa 2D y escena WebVR navegable. Responde la pregunta de planificación de cobertura (antenas, visibilidad, zonas ciegas) sobre una generación de datos local, sin servicios externos en ejecución.

## Plataforma y dispositivo requerido

Navegador con WebGL/WebXR en PC o laptop. No se requiere hardware externo; mando USB o visor WebXR son opcionales.

## Dependencias y pasos de instalación/ejecución local

### Requisitos previos

- **Docker** (PostGIS `postgis/postgis:17-3.7-alpine`)
- **Go** >= 1.24 (el proyecto fija el toolchain 1.26)
- **Node.js** >= 22 (el proyecto fija `22.14.0`)
- **pnpm** `10.12.1`
- **`uv`** solo si se regenera el ETL

### Ejecución del paquete (punto de entrada idempotente)

```powershell
pnpm demo
```

Ese único comando: levanta PostGIS, siembra los lugares, compila el bundle web y la API, arranca el servidor y espera su disponibilidad. Se puede repetir sin efectos duplicados.

- Abrir **http://localhost:8080** (Go sirve la SPA, los activos y la API en el mismo origen).
- Comprobar disponibilidad: `curl http://localhost:8080/api/ready`.

### Desarrollo

```powershell
pnpm db:up      # PostGIS
pnpm dev        # API (:8080) + Vite (:5173)
```

### Verificación

```powershell
pnpm test       # Go + Vitest
pnpm typecheck  # TypeScript
pnpm build      # binario Go + bundle web
pnpm lint       # go vet + typecheck
```

## Datos de prueba

La semilla contiene **18 lugares reales en cinco categorías** (telecom, salud, educación, transporte, espacios públicos), con coordenadas verificadas de OpenStreetMap y cotas del DEM, más **escenarios** que se guardan y recuperan desde el panel de escenarios de la aplicación.
