# SPEC-005 — Fase 0: Arquitectura UI Compacta, Header 1 Fila y Modularización Inicial

> **Estado:** En ejecución  
> **Fecha:** 2026-12-21  
> **Objetivo:** Recuperar un layout compacto, sobrio y proporcional (sin header desbordado en 2 filas ni `text-lg` global) e iniciar la modularización de `src/presentation/web/App.tsx` antes de rediseñar los Módulos 1 → 5.

## Cambios de Fase 0
1. `src/presentation/web/components/layout/AppHeader.tsx`: Header de 1 sola fila (`h-14`, `max-w-6xl`), navegación segmentada (`Expedientes`, `Tabla CRM`, `Plantillas`), input BCV `w-20` sin recorte y menú dropdown unificado (`Cuenta / Motor OCR / Privacidad / Alto Contraste`).
2. `src/presentation/web/components/modals/GlobalModals.tsx`: Extracción de los 4 modales globales (`deleteTarget`, `showPrivacyModal`, `showAuthModal`, `showSettings`).
3. `src/presentation/web/App.tsx`: Contenedor principal compactado (`max-w-6xl px-3 sm:px-5 py-3 space-y-3 text-sm`), sidebar `lg:col-span-3`, panel derecho `lg:col-span-9`, dropzone `p-6`.

## Próximos Módulos Planificados
- **Módulo 1:** Ingesta rápida y detección de identidad (3 pasos lineales).
- **Módulo 2:** Mesa de expediente (cabecera compacta + auditoría priorizada).
- **Módulo 3:** Visor lado a lado 50/50 y campos financieros dinámicos.
- **Módulo 4:** Cartera de asegurados, pólizas y exclusiones dedicada.
- **Módulo 5:** Salida unificada (PDF, Excel, WhatsApp, Correo y Reconsideración).
