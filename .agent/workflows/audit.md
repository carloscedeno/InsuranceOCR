# Workflow: /audit (Verificación Post-Ejecución)

Checklist obligatorio antes de dar por terminada una tarea:
1. [ ] **Type-check & Lint:** Ejecutar chequeo de tipos y linter sin errores nuevos.
2. [ ] **Tests:** Ejecutar los tests afectados (y suite completa si aplica) tras el último cambio.
3. [ ] **Build:** Confirmar que el proyecto compila o empaqueta sin errores.
4. [ ] **Diff review (`git diff`):** Revisar que no haya `console.log`/`print` de debug, secretos ni cambios fuera de alcance.
5. [ ] **Documentación:** Verificar si `docs/PRD_MASTER.md` o `docs/ARCHITECTURE.md` requieren actualización.
