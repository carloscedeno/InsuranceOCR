# Seguridad por Defecto

1. **Cero secretos en código:** Tokens, contraseñas y claves privadas van únicamente en `.env` o gestores de secretos.
2. **Menor privilegio:** Todo endpoint, RPC o consulta sensible debe validar autenticación y autorización en el servidor (nunca confiar solo en el frontend).
3. **Queries seguras:** Usa consultas parametrizadas u ORM seguro. Prohibido concatenar strings en SQL o comandos de shell con input del usuario.
4. **Dependencias mínimas:** No instales paquetes nuevos sin verificar que son necesarios, mantenidos y seguros.
5. **Revisión de exposición:** Nunca devuelvas stack traces internos, secretos ni PII innecesaria en respuestas de API o logs.
