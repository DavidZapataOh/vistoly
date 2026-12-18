# Vistoly

Plataforma con IA y experiencia cero contacto para trámites de visa americana B1/B2, empezando en Colombia.

Este repositorio contiene la landing aprobada (v5) y, a partir de la Fase 1, la aplicación completa.

## Contenido actual

- `app/(marketing)/`, `components/marketing/`, `public/`: landing v5 (Next.js 16 en modo servidor).
- `lib/visa-engine/`, `lib/vault/`, `lib/payments/`, `lib/supabase/`: base técnica de la Fase 1.
- `supabase/migrations/`: esquema y RLS de la Fase 1.
- `docs/plans/2026-12-18-vistoly-mvp-implementation-plan.md`: plan de implementación y estructura técnica del MVP.

## Desarrollo local

```bash
npm install
npm run dev     # http://localhost:3100
npm run build
npm run lint
npm test        # Vitest
npm run test:e2e
```

Copia `.env.example` a `.env.local` y completa los valores cuando la aplicación los necesite.
