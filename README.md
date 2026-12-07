# AI-Native Project Template

Plantilla genérica lista para usar en cualquier proyecto de software (Web, Backend, Mobile, CLI, Data/AI) con **buenas prácticas de ingeniería asistida por IA**.

## Cómo usar este paquete en tu proyecto
1. Descomprime el contenido en la raíz de tu repositorio nuevo o existente.
2. Edita `AGENTS.md`, `docs/PRD_MASTER.md` y `docs/ARCHITECTURE.md` con el nombre y stack de tu proyecto.
3. Copia `.env.example` a `.env` y agrega tus variables locales (nunca subas `.env` a Git).
4. Al iniciar una sesión con tu agente de IA, pídele ejecutar `/prehook` (o leer `AGENTS.md`).
5. Al terminar una feature o fix, pídele ejecutar `/audit` y `/compound`.

## Estructura incluida
- `AGENTS.md`: Reglas principales del repositorio para cualquier agente de IA.
- `.agent/rules/`: Disciplina de código, seguridad por defecto, testing y uso eficiente de contexto.
- `.agent/workflows/`: Checklists reutilizables (`/prehook`, `/plan`, `/audit`, `/compound`, `/finalize`).
- `.agent/lessons_learned.md` y `.agent/COMPOUND.md`: Memoria persistente entre sesiones.
- `docs/`: `PRD_MASTER.md`, `ARCHITECTURE.md`, plantillas de `ADR` y `Spec`.
- `src/` y `tests/`: Esqueleto limpio por capas (`core`, `infrastructure`, `presentation`, `shared`).
