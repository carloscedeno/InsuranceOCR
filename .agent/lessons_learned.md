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

### [2026-12-20] Validación de mercado con MiroFish en Venezuela (OpenRouter + Zep Cloud)
- **Contexto:** Se evaluó la propuesta comercial de SegurOCR Venezuela con MiroFish en `e:\MiroFish` (`sim_9482d0e6b99c`; ver veredicto en [docs/VALIDACION_MIROFISH_V1.md](../docs/VALIDACION_MIROFISH_V1.md)).
- **Hallazgos operativos clave:**
  1. **Geo-bloqueo de OpenAI en OpenRouter:** `openai/gpt-4o-mini` falló con `403 unsupported_country_region_territory` desde Venezuela; cambiar a `deepseek/deepseek-chat` eliminó el bloqueo.
  2. **Dependencia obligatoria de Zep Cloud:** `backend/app/config.py` de MiroFish exige `ZEP_API_KEY` y rechaza `ZEP_API_URL` local. Nunca cargar datos reales de asegurados ni secretos de `InsuranceOCR` en MiroFish.
  3. **Bug de cierre en Paso 3:** Al terminar Twitter y Reddit (`72/72`), el proceso hijo quedó ocioso esperando comandos (`interview / close_env`), manteniendo `GENERATE REPORT →` deshabilitado hasta invocar `POST http://127.0.0.1:5001/api/simulation/stop`.
  4. **Calidad de señal:** Útil como checklist de objeciones (precio/transparencia, transición desde Excel/Drive, privacidad de datos, flujo WhatsApp Web), pero con limitaciones de ontología (trató herramientas como personas) que confirman que no sustituye entrevistas reales.
