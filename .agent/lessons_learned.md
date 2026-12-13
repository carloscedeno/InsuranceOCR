# Lessons Learned — Base de Conocimiento Técnico

> Registra aquí bugs no obvios, anti-patrones del stack y soluciones validadas.

### [2026-12-07] Vitest y `@cloudflare/vite-plugin` con binding `AI` sin token remoto
- **Síntoma:** Al ejecutar `vitest run` sin un `vitest.config.ts` dedicado, Vitest carga `vite.config.ts` con `@cloudflare/vite-plugin`, el cual intenta iniciar una sesión remota de Wrangler para el binding `AI` y falla en entornos no interactivos con `In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN`.
- **Causa raíz:** En Wrangler v4, el binding `"ai"` activa por defecto el modo proxy remoto en desarrollo local, y compartir `vite.config.ts` con Vitest levanta Miniflare remoto durante pruebas unitarias.
- **Solución / Regla:**
  1. Mantener un `vitest.config.ts` separado sin `@cloudflare/vite-plugin` para que `tests/unit` y `tests/integration` sobre Hono corran 100% locales y sin red.
  2. Configurar `"ai": { "binding": "AI", "remote": false }` en `wrangler.jsonc` para desarrollo local sin bloqueo de sesión, mientras que en producción Cloudflare Workers usa siempre el binding nativo real.

### [2026-12-07] `Uint8Array` en TypeScript 5.7+ con `Blob` constructor
- **Síntoma:** Pasar un `Uint8Array` tipado con `ArrayBufferLike` genérico directamente a `new Blob([bytes])` puede disparar incompatibilidad estricta con `BlobPart` en TS 5.7+.
- **Solución / Regla:** Copiar a un `new Uint8Array(bytes.byteLength)` respaldado explícitamente por `ArrayBuffer` antes de construir el `Blob`.

### [2026-12-13] Tailwind v4: `@apply` falla en CSS plano importado por Vite
- **Síntoma:** El build falla con `Cannot apply unknown utility class 'font-sans' ... missing '@reference'` al importar un CSS plano que contiene `@apply` o directivas `@tailwind`.
- **Causa raíz:** Con Tailwind v4 + `@cloudflare/vite-plugin`, `@apply` requiere un `@reference` a la hoja principal de utilidades; los archivos secundarios importados fuera de `styles.css` no conocen las utilidades.
- **Solución / Regla:** Escribir CSS puro (sin `@apply` ni directivas) en archivos secundarios como `accessibility.css`, o agregar `@reference "./styles.css";` al inicio si se necesita usar utilidades allí. Validado por build exitoso tras reescribir a CSS plano.
