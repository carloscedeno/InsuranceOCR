# SPEC-004 — Confianza, Privacidad, Visibilidad y Auth/RLS Multi-Corredor

> **Estado:** En ejecución  
> **Fecha:** 2026-12-21  
> **Origen:** Hallazgos de [docs/VALIDACION_V2.md](../VALIDACION_V2.md)

## 1. Objetivo
Aplicar en `SegurOCR Venezuela` las mejoras de confianza, visibilidad y aislamiento de datos identificadas en MiroFish v2 + Stress Test:
1. **Disclaimer de responsabilidad asistida por IA** visible en cada expediente.
2. **Modal de Privacidad y Seguridad** accesible desde el header.
3. **Chips de diferenciales clave** en la pantalla inicial (Tasa BCV histórica del día de emisión, Auditoría SENIAT/30 días/Cartas Avales, Borrado definitivo en 1 clic).
4. **Supabase Auth + RLS multi-corredor (`broker_id`):** cada corredor que inicia sesión tiene su cartera y casos 100% aislados mediante `(select auth.uid()) = broker_id`, manteniendo un modo demo anónimo separado (`broker_id is null`) para pruebas rápidas sin registro.

## 2. Archivos a modificar
- `scripts/supabase_init.sql` + BD live `hkjzanxngaieozfumpnh`
- `src/infrastructure/supabase/repositories.ts`
- `src/presentation/web/App.tsx`

## 3. Riesgos y Mitigaciones
- **Colisión de `cedula_rif unique` entre dos corredores:** Se reemplaza el `unique` global en `asegurados(cedula_rif)` por índices únicos por corredor (`(cedula_rif, broker_id)` cuando `broker_id is not null` y `(cedula_rif)` cuando `broker_id is null`).
- **Confirmación de email en Supabase Auth:** Si `signUp` requiere confirmación por correo, la UI debe informarlo claramente en español sin bloquear el acceso al modo demo.

## 4. Criterios de Aceptación
- `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` pasan sin errores.
- Despliegue exitoso en Cloudflare Workers y verificación en vivo en Chrome.
