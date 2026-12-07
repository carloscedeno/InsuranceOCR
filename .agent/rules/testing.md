# Estándares de Testing

1. **Pirámide de pruebas:**
   - `tests/unit/`: Lógica pura en `src/core/` (rápidos, sin red ni DB).
   - `tests/integration/`: Contratos reales entre módulos, DB o APIs.
   - `tests/e2e/`: Flujos críticos completos de usuario.
2. **Regla de verificación:** Toda corrección de bug debe incluir un test que reproduzca el fallo antes/después del fix cuando sea posible.
3. **Sin falsos positivos:** No relajes assertions ni marques tests como `skip` para que pase el suite.
4. **Reporte honesto:** Solo reporta tests como "pasados" si los ejecutaste después de tu última edición y observaste la salida real.
