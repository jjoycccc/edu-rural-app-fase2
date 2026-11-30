# edu-rural-app

App móvil educativa offline-first para zonas rurales (Expo / React Native, TypeScript, Clean Architecture).

## Ejecutar en Android

1. `npm install`
2. Activar **Depuración por USB** en el teléfono y conectarlo por cable.
3. `npx expo run:android` (requiere Android SDK y JDK 17; no funciona en Expo Go por usar SQLite cifrado).

## Fase 2: Diseño del entorno — archivo de restricción offline-first

Los límites de caché y de peso multimedia viven en [`config/offline-policy.xml`](config/offline-policy.xml) y se aplican **antes** de descargar o sincronizar:

| Sección | Etiqueta | Efecto |
|---|---|---|
| `media` | `maxFileSizeMB` | Un archivo más pesado se marca `BLOCKED_BY_POLICY` y no se reintenta. |
| `media` | `maxTotalCacheMB` | Al llenarse la caché se elimina lo más antiguo para dar espacio. |
| `media` | `maxFileSizeOnMeteredMB` | Con red lenta o limitada, los archivos más pesados esperan en cola. |
| `media` | `allowedExtensions` | Extensiones permitidas (`mp4,mp3,m4a`). |
| `power` | `minBatteryPercent` | Batería mínima para descargar sin cargador. |
| `sync` | `batchSize`, `maxRetries` | Tamaño de lote y reintentos del progreso del estudiante. |

Cómo funciona: `OfflinePolicyLoader` lee el XML al iniciar (`src/infrastructure/config/`), `parseOfflinePolicyXml` lo valida y `BatteryAwareMediaDownloader` y `SyncRepositoryImpl` aplican los valores. Si el XML falta o es inválido, se usan los valores por defecto de `src/domain/entities/OfflinePolicy.ts`.
