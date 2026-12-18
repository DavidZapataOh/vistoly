---
title: "Vistoly MVP: plan de implementación y estructura técnica - Plan"
type: feat
date: 2026-12-18
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Vistoly MVP: plan de implementación y estructura técnica - Plan

**Repo objetivo:** un único repo Next.js que nace de la landing aprobada (hoy en el directorio de la landing, sin git). Todas las rutas de este plan son relativas a la raíz de ese repo.

---

## Goal Capsule

- **Objetivo:** que una persona en Colombia prepare sola, desde el celular y sin hablar con nadie, su solicitud de visa B1/B2 con un DS-160 coherente, pague en línea y reciba todo lo que compró, con el nivel de calidad de Veeza AI y por encima de las soluciones locales.
- **Medios:** un solo repo Next.js en GitHub que integra la landing aprobada, Supabase, Wompi, Trigger.dev y PostHog, construido en 3 fases con Compound Engineering (KTD1, KTD2).
- **Jerarquía de autoridad:** (1) decisiones aprobadas por David después del 12 dic (precios Opción A, copy, identidad, cumplimiento); (2) este plan; (3) especificación técnica v1 del 12 dic; (4) Brandkit D1 y landing v5 aprobada.
- **Condiciones de parada:** si una unidad exige cambiar el diseño aprobado de la landing, prometer aprobación de visa, cobrar la tasa consular o guardar datos sensibles sin autorización separada, se detiene y se consulta a David.
- **Perfil de ejecución:** por unidades `U1`…`U30`, en orden de dependencias, con `ce-work`; cada unidad cierra con su verificación real antes de pasar a la siguiente.
- **Quién termina y publica:** el agente de desarrollo construye, prueba y despliega a vista previa; producción con clientes reales y pagos reales solo con el visto bueno de David en cada compuerta (ver Verification Contract).

---

## Product Contract

### Summary

El plan convierte la landing aprobada en el producto completo de Vistoly en 3 fases. La Fase 1 deja listo lo necesario para cobrar: repo, Supabase, sesión anónima que se vuelve cuenta, motor declarativo `us-b1b2`, escáner de coherencia, Termómetro, checkout Wompi y PostHog con proxy propio. La Fase 2 entrega el valor pagado: escaneo MRZ, bóveda Ley 1581, copiloto DS-160 con PDF, cruce con IA citado, práctica de entrevista y secuencias Ley 2300. La Fase 3 agrega el radar AIS, WhatsApp, el cobro diferido del adelantamiento, agencias B2B2C y el grupo familiar completo.

### Problem Frame

Hoy solo existe la landing: Next.js 16 con `output: "export"` (sitio estático), sin git, sin backend, sin base de datos y con los CTA apuntando a anclas de la misma página (`/#termometro`). La especificación técnica v1 ya definió stack, módulos y 3 sprints, pero quedó desactualizada en precios (hablaba de "Pack Familiar −20 %"), en copy ("1 toque") y en motor de imágenes (Higgsfield). Además no bajaba a estructura de repo, contratos ni RLS. Falta el plan ejecutable que una todo eso sin romper lo que David aprobó en la landing.

### Key Decisions

- **Precios Opción A.** DS-160 y preparación: COP 199.000 la primera persona + COP 149.000 cada adicional. Reemplaza el "Pack Familiar −20 %" de la spec v1. (session-settled: user-directed — elegido por David el 12 dic: descuento por acompañante de 25 %, mayor que el del mercado) Governa R8, R9.
- **Adelantamiento por grupo.** COP 100.000 fijos por grupo (1 a 6 personas en la misma cuenta), solo si se confirma una cita más cercana. Governa R10.
- **Tasa consular aparte.** USD 185 × n la paga el cliente directo a la Embajada; Vistoly nunca la cobra. Governa R11.
- **Segundo intento gratis** si niegan la visa (214(b)). Governa R12.
- **Compound Engineering como flujo principal**, pstack selectivo en lo crítico e Impeccable obligatorio en toda interfaz. (session-settled: user-approved — elegido sobre usar pstack para todo: CE da velocidad con orden para un producto nuevo) Governa R24, R25.
- **Un solo repo** que integra la landing, para no mantener dos proyectos desconectados. Governa R1.
- **Motor de imágenes APIMart** (`gemini-nano-banana-3`), no Higgsfield. Governa R23.

### Actors

- A1. **Viajero titular:** hace el escáner, crea la cuenta, paga y prepara su DS-160. Puede gestionar a su familia.
- A2. **Acompañante del grupo familiar:** adulto invitado por el titular, o menor representado por su padre o representante.
- A3. **Agencia RNT (B2B2C):** comparte su link, ve el avance de sus clientes sin datos sensibles y sus comisiones.
- A4. **David (operación):** revisa compuertas, datos legales pendientes y alertas del contador de ingresos.
- A5. **Servicios externos:** Wompi, Supabase Auth, PostHog, Resend, WhatsApp Cloud API, proveedores de IA, AWS KMS, AIS.

### Requirements

**Repo y landing**

- R1. Un solo repo Next.js (App Router) en GitHub contiene la landing aprobada y la aplicación.
- R2. La landing aprobada (`/`, `/agencias`, `/privacidad`, `/terminos`) conserva su diseño v5 sin cambios visuales al migrar; solo cambian los destinos de los CTA para abrir el escáner.

**Escáner y Termómetro**

- R3. El escáner de coherencia funciona sin registro ni pasaporte y muestra el Termómetro en 2 minutos o menos.
- R4. El motor de visa es declarativo: cada visa es un esquema versionado (`us-b1b2` hoy) y cada país de origen un paquete de reglas.
- R5. El Termómetro calcula 4 ejes (Arraigo, Finanzas, Coherencia, Plan de viaje) con reglas deterministas y los muestra en palabras (`Sólido`, `Mejorable`, `Revisar`), nunca como número ni como probabilidad de aprobación.
- R6. La sesión anónima se convierte en cuenta (Google o enlace mágico por correo) sin perder el progreso.
- R7. Las banderas propuestas por IA solo se muestran si traen cita textual a una fuente oficial (9 FAM); si no, se descartan.

**Precios y pagos**

- R8. El precio del servicio es COP 199.000 por la primera persona del grupo y COP 149.000 por cada persona adicional, hasta 6 personas.
- R9. El monto siempre lo calcula el servidor a partir del grupo; el cliente nunca envía el precio.
- R10. El adelantamiento cuesta COP 100.000 fijos por grupo, se cobra una sola vez y solo después de verificar en AIS que la cita quedó más cercana.
- R11. La tasa consular de USD 185 × n se muestra siempre aparte, como pago directo del cliente a la Embajada.
- R12. Si a una persona le niegan la visa con una solicitud preparada con Vistoly, su siguiente intento no tiene costo de servicio.
- R13. Los pagos con Wompi (PSE, Nequi, Bancolombia, tarjeta) se procesan de forma idempotente: un evento repetido no cambia nada.
- R14. El cliente paga cuando su DS-160 queda listo para su revisión final, como dicen los términos publicados; el retracto de 5 días hábiles aplica mientras no se haya generado su DS-160 final.

**Datos y cumplimiento**

- R15. Ley 1581 de 2012: autorización previa, expresa e informada; la del pasaporte y datos sensibles es separada; `consent_logs` es de solo inserción con cadena de hashes.
- R16. Los datos sensibles se cifran por campo con AES-256-GCM y una llave por titular envuelta por AWS KMS; borrar la llave deja ilegible todo su contenido.
- R17. TTL automático: imagen del pasaporte 30 días después de la entrevista reportada o 180 días sin actividad; credenciales AIS al cerrar el radar.
- R18. El titular puede descargar sus datos y eliminar su cuenta desde su perfil.
- R19. Ninguna pantalla, correo ni mensaje promete aprobación de visa ni muestra porcentajes de aprobación.
- R20. El copiloto DS-160 muestra la respuesta honesta a la pregunta de asistencia (sí, preparado con ayuda de Vistoly) antes de firmar.
- R21. Las 7 secuencias automáticas respetan la Ley 2300 de 2023: L–V 7:00–19:00 y sábado 8:00–15:00 (hora Bogotá), máximo 1 contacto de mercadeo al día y un solo canal de mercadeo por semana.
- R22. Un contador de ingresos acumulados alerta a David al 80 % del tope de 3.500 UVT (COP 183.309.000 en 2026) de persona natural no responsable de IVA.

**Interfaz y calidad**

- R23. Toda interfaz usa la identidad D1 Petróleo y Mango, Bricolage Grotesque, Onest y JetBrains Mono, y el logo Encaje; los activos nuevos salen de APIMart.
- R24. Toda interfaz pasa por `/home/box/.impeccable`, incluido su detector de AI slop, desde el inicio y antes de entregarse.
- R25. El copy no usa "1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo" ni barras legales fijas.
- R26. La aplicación es una PWA móvil-primero con LCP < 1,5 s y JavaScript inicial < 150 KB en un Android de gama media por 4G.
- R27. PostHog se sirve desde el propio dominio (`/ingest`) con flags precargados en el servidor; la analítica nunca incluye datos del pasaporte ni respuestas sensibles.

**DS-160, radar y agencias**

- R28. El DS-160 se prepara con un copiloto de copia guiada campo a campo en el orden de CEAC más un PDF de verificación; el solicitante llena y firma en CEAC por su cuenta.
- R29. El escaneo MRZ ocurre en el navegador (tesseract.js + dígitos de control ICAO 9303); la imagen no sale del teléfono salvo que falle y el usuario acepte el respaldo de visión.
- R30. El radar AIS trabaja solo en la cuenta del titular con mandato expreso, con presupuesto diario, proxy residencial colombiano fijo por sesión, detección de soft-ban y freno automático.
- R31. Las agencias ven solo estado y avance de sus clientes, nunca datos sensibles, salvo modo acompañado autorizado por el cliente.

### Key Flows

- F1. **Diagnóstico gratis (Fase 1)**
  - **Trigger:** CTA de la landing.
  - **Steps:** sesión anónima en segundo plano → autorización de datos personales antes de guardar la primera respuesta en el servidor → tarjetas en español → banderas de coherencia con la pregunta del cónsul → Termómetro con palabras → resultado → "Guardar mi progreso" crea la cuenta.
  - **Covered by:** R3, R5, R6.
- F2. **Compra (Fase 1 en sandbox, Fase 2 en producción)**
  - **Steps:** el titular arma su grupo (1 a 6) → escaneo de pasaporte y datos del DS-160 (Fase 2) → DS-160 listo para revisión → checkout con desglose Opción A y tasa aparte → Wompi → webhook → acceso al copiloto DS-160.
  - **Covered by:** R8, R9, R11, R13, R14.
- F3. **DS-160 firmado (Fase 2)**
  - **Steps:** copiloto página por página → PDF de verificación → declaración honesta de asistencia → 0 banderas rojas abiertas → `ds160_signed`.
  - **Covered by:** R20, R28.
- F4. **Adelantamiento (Fase 3)**
  - **Steps:** activar radar con mandato → vigilar con presupuesto → cupo encontrado → el usuario confirma → se verifica la cita en AIS → cobro único de COP 100.000 al grupo.
  - **Covered by:** R10, R30.

### Acceptance Examples

- AE1. **Grupo de 3.** Dado un grupo de 3 personas, cuando se abre el checkout, el servidor calcula COP 199.000 + 2 × COP 149.000 = COP 497.000 y muestra "USD 185 × 3" aparte. Covers R8, R9, R11.
- AE2. **Webhook repetido.** Dado un pago aprobado, cuando Wompi reenvía el mismo evento, el pedido sigue pagado una sola vez y `payment_succeeded` se registra una sola vez. Covers R13.
- AE3. **Bandera sin cita.** Dada una bandera de IA sin cita textual, cuando termina el cruce, la bandera no se guarda ni se muestra. Covers R7.
- AE4. **Borrado.** Dado un titular que elimina su cuenta, cuando termina el borrado, sus datos cifrados quedan ilegibles porque su llave ya no existe. Covers R16, R18.
- AE5. **Cupo perdido.** Dado un cupo encontrado que ya no existe al confirmar, cuando el usuario confirma, se le avisa, el radar sigue y no se genera cobro. Covers R10.
- AE6. **Segundo intento.** Dado un resultado 214(b) reportado, cuando la persona inicia otro intento, el checkout muestra costo de servicio COP 0. Covers R12.

### Scope Boundaries

**Fuera de este plan**

- App nativa y lectura NFC del chip del pasaporte.
- Bots headless que llenan CEAC.
- Extensión de navegador que llena CEAC (queda para una v2 en computador).
- Otras visas o países de origen más allá de dejar el motor preparado.

#### Deferred to Follow-Up Work

- Polling cooperativo entre cuentas del radar (requiere cláusula expresa y visto bueno legal).
- Radar Bogotá público para SEO.
- Tarjeta de resultado compartible con imagen generada.

### Sources

- Especificación técnica v1 (Page del 12 dic 2026): stack, módulos A–E, modelo de datos, secuencias y 3 sprints.
- Landing v5 en producción: `app/`, `components/`, `app/globals.css`, `next.config.ts`, `app/terminos/page.tsx`, `app/privacidad/page.tsx`.
- `vistoly-architecture-v3.md` (arquitectura de la landing), `vistoly-impeccable-audit.md`, Brandkit `final-kit/DESIGN.md` y `PRODUCT.md`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Un solo repo, partiendo de la landing.** Se inicializa git en el directorio de la landing y se sube a un repo privado nuevo en GitHub; el proyecto de Vercel `vistoly-landing` se conecta a ese repo. No se crea un proyecto aparte. (session-settled: user-directed — un solo repo para no mantener dos proyectos desconectados)
- KTD2. **Quitar `output: "export"`.** La exportación estática no permite Route Handlers, middleware, proxy de PostHog ni sesiones; la app necesita servidor. Las páginas de marketing siguen prerenderizadas como estáticas, así que su HTML no cambia.
- KTD3. **Grupos de rutas por audiencia:** `app/(marketing)` para la landing aprobada, `app/(app)` para el producto, `app/(agencias)` para el panel B2B2C. Los grupos no cambian las URL públicas.
- KTD4. **Límites por módulo de dominio en `lib/`**, con una regla de importación verificada en lint: solo `lib/vault` descifra datos sensibles; `lib/visa-engine` es puro (sin red ni base de datos); solo `lib/payments` habla con Wompi.
- KTD5. **Precio calculado en servidor** con una única función de precios versionada (`lib/payments/pricing`) que aplica R8 y R10; el checkout solo muestra lo que devuelve el servidor.
- KTD6. **Pedido por grupo.** Un `orders` pertenece a un `travel_group`; el monto es la suma por personas del grupo. Así el precio familiar y el cobro por grupo del radar tienen un solo dueño.
- KTD7. **Cobro real al final de la Fase 2.** La Fase 1 construye y prueba el checkout en sandbox de Wompi; producción se abre cuando existe el copiloto DS-160, porque los términos publicados dicen que se paga cuando el DS-160 queda listo para revisión (R14).
- KTD15. **Autorización de datos personales en la Fase 1.** La autorización previa para tratar respuestas y correo se pide antes del primer guardado en el servidor y queda en `consent_logs` desde la Fase 1; la autorización separada de datos sensibles llega con el pasaporte en la Fase 2 (R15).
- KTD8. **Cifrado desde la Fase 1 con proveedor de llaves intercambiable.** Las respuestas del DS-160 y datos financieros son sensibles según la spec v1; se cifran por campo desde el primer guardado con una llave maestra en variable de entorno, y en la Fase 2 el mismo contrato pasa a AWS KMS re-envolviendo las llaves sin descifrar datos.
- KTD9. **Sesión anónima de Supabase Auth** creada al iniciar el escáner, solo después de la autorización de KTD15; al crear la cuenta se vincula la identidad y se conserva el mismo `auth.uid()`, así que las filas no se mueven.
- KTD10. **Esquemas de visa como archivos versionados en el repo** (`lib/visa-engine/schemas`), copiados a `visa_schemas` al desplegar; cada aplicación guarda la versión que usó.
- KTD11. **Transiciones de estado en funciones SQL atómicas** (`security definer`) para pagos, pedidos y radar; el webhook nunca actualiza estados con escrituras sueltas.
- KTD12. **PostHog por rewrites** `/ingest/*` hacia PostHog, con `distinct_id` y flags evaluados en el servidor (patrón Atlys de la spec v1).
- KTD13. **Trigger.dev para trabajos en segundo plano** (conciliación de pagos, TTL, secuencias, radar), con colas por cuenta y horarios.
- KTD14. **Radar solo con mandato y falla cerrado:** parser con verificación de estructura, kill switch global y presupuestos de la spec v1 (R30). No se activa en producción sin revisión legal.

### High-Level Technical Design

Arquitectura de componentes y quién puede tocar datos sensibles:

```mermaid
flowchart LR
  U[Viajero / Agencia - PWA] --> W[Next.js en Vercel]
  W --> M["(marketing) landing aprobada"]
  W --> APP["(app) escaner, boveda, DS-160, radar"]
  W --> AG["(agencias) panel B2B2C"]
  APP --> VE[lib/visa-engine puro]
  APP --> V[lib/vault unico que descifra]
  APP --> P[lib/payments]
  V --> KMS[AWS KMS]
  W --> S[(Supabase Postgres RLS, Auth, Storage)]
  T[Trigger.dev] --> R[lib/ais-radar]
  T --> N[Resend / WhatsApp]
  P --> WO[Wompi]
  WO -->|webhook| W
  W --> PH[/ingest PostHog/]
```

Estados de una solicitud (`applications.status`):

```mermaid
stateDiagram-v2
  [*] --> escaner
  escaner --> expediente: cuenta creada
  expediente --> ds160_listo: datos completos y 0 banderas rojas
  ds160_listo --> pagado: webhook Wompi aprobado
  pagado --> firmado: solicitante firma en CEAC
  firmado --> entrevista
  entrevista --> aprobada
  entrevista --> negada_214b
  negada_214b --> segundo_intento: sin costo de servicio
  segundo_intento --> expediente
```

Flujo de pago:

```mermaid
sequenceDiagram
  participant C as Cliente
  participant S as Servidor Vistoly
  participant W as Wompi
  C->>S: Abrir checkout del grupo
  S->>S: Calcular monto (pricing) y crear order + referencia
  S-->>C: Desglose y datos firmados de integridad
  C->>W: Pagar (PSE, Nequi, Bancolombia, tarjeta)
  W->>S: Webhook transaction.updated
  S->>S: Verificar firma, registrar evento idempotente, transicion atomica
  S-->>W: 200
  S->>S: payment_succeeded a PostHog desde servidor
```

### Output Structure

Árbol esperado del repo al terminar la Fase 3. Es una declaración de forma; cada unidad manda sobre sus archivos.

```text
.
├── app/
│   ├── (marketing)/            # /, /agencias (landing), /privacidad, /terminos
│   ├── (app)/
│   │   ├── escaner/            # diagnóstico gratis
│   │   ├── resultado/
│   │   ├── cuenta/             # guardar progreso, perfil, descargar y borrar datos
│   │   ├── grupo/              # grupo familiar
│   │   ├── pasaporte/          # escaneo MRZ + autorización sensible
│   │   ├── expediente/         # datos del DS-160 en español
│   │   ├── checkout/
│   │   ├── ds160/              # copiloto + PDF
│   │   ├── practica/           # práctica de entrevista
│   │   └── radar/
│   ├── (agencias)/agencia/     # panel B2B2C
│   ├── a/[codigo]/             # link de afiliado
│   ├── auth/callback/
│   └── api/
│       ├── wompi/webhook/
│       ├── whatsapp/webhook/
│       ├── checkout/
│       ├── consent/
│       ├── vault/
│       └── health/
├── components/
│   ├── marketing/              # s1, s2, s3, shared actuales
│   ├── app/                    # tarjetas, Termómetro, copiloto
│   └── ui/                     # primitivas con tokens D1
├── lib/
│   ├── visa-engine/            # schemas/, rules, thermometer, mapping
│   ├── vault/                  # cifrado, llaves, consent, TTL
│   ├── payments/               # pricing, wompi, orders
│   ├── ais-radar/              # presupuestos, parser, freno
│   ├── messaging/              # horario Ley 2300, plantillas
│   ├── analytics/              # PostHog servidor y cliente
│   ├── supabase/               # clientes browser, server, admin
│   └── db/                     # tipos generados
├── trigger/                    # jobs Trigger.dev
├── supabase/
│   ├── migrations/
│   ├── tests/                  # pruebas RLS con pgTAP
│   └── seed.sql
├── tests/                      # unit, integración, e2e Playwright
├── docs/plans/
├── proxy.ts                    # sesión Supabase + bootstrap PostHog
└── public/
```

### Contratos TypeScript clave

Bocetos direccionales de los contratos, no código de implementación.

```typescript
// lib/visa-engine/types.ts — motor declarativo, sin acceso a datos
type Axis = "arraigo" | "finanzas" | "coherencia" | "plan_viaje";
type AxisWord = "Sólido" | "Mejorable" | "Revisar";
interface VisaSchema {
  visa: "us-b1b2" | string; version: string; originPacks: string[];
  cards: Card[]; rules: CoherenceRule[];
}
interface Card { id: string; axis: Axis; promptEs: string; options?: string[]; mapsTo?: { ds160?: string }; showIf?: Condition }
interface CoherenceRule { id: string; severity: "roja" | "ambar"; axis: Axis; when: string; consulQuestionEs: string; source: string }
interface ThermometerResult { axes: Record<Axis, { word: AxisWord; drivers: string[] }>; flags: CoherenceFlag[] }

// lib/applications/types.ts
type ApplicationStatus = "escaner" | "expediente" | "ds160_listo" | "pagado" | "firmado"
  | "entrevista" | "aprobada" | "negada_214b" | "segundo_intento";
interface CoherenceFlag {
  id: string; applicationId: string; ruleId: string | null; source: "regla" | "ia";
  severity: "roja" | "ambar"; axis: Axis; citation: string | null; resolvedAt: string | null;
} // source "ia" exige citation no nula

// lib/payments/types.ts
type OrderKind = "ds160" | "radar";
interface PriceQuote { groupId: string; people: number; firstPersonCop: 199000; extraPeopleCop: number; serviceTotalCop: number; consularFeeUsd: number; secondAttempt: boolean }
interface PaymentIntent { orderId: string; reference: string; amountInCents: number; currency: "COP"; integritySignature: string }
type RadarChargeState = "no_aplica" | "pendiente_confirmacion" | "cobrable" | "cobrado";

// lib/ais-radar/types.ts
interface RadarSubscription {
  id: string; groupId: string; facilityIds: string[]; ascFacilityId: string;
  dateFrom: string; dateTo: string; maxDate: string; mode: "confirmar" | "autopiloto";
  status: "activo" | "pausado" | "soft_ban" | "confirmado" | "cancelado";
  dailyBudget: number; queriesToday: number; logins24h: number;
}

// lib/vault/types.ts
interface ConsentLog {
  id: string; subjectId: string; purpose: "datos_personales" | "datos_sensibles" | "marketing" | "radar_mandato" | "menor_representado";
  channel: "web" | "whatsapp" | "correo"; textVersion: string; granted: boolean; createdAt: string; prevHash: string; hash: string;
}
interface VaultCipher { ciphertext: string; iv: string; tag: string; dekVersion: number }
```

**Límites de módulos**

| Módulo | Puede leer | No puede |
|---|---|---|
| `lib/visa-engine` | Respuestas ya descifradas que le pasa el llamador | Red, base de datos, llaves |
| `lib/vault` | Llaves envueltas, texto cifrado | Enviar datos a analítica o IA sin filtrar |
| `lib/payments` | Pedidos, grupos, conteo de personas | Datos del pasaporte o respuestas |
| `lib/ais-radar` | Credenciales AIS descifradas solo dentro del job | Exponer credenciales a la UI o logs |
| `lib/analytics` | Eventos con propiedades aprobadas | Cualquier dato nivel 2 o 3 |
| Panel de agencias | Vista `agency_client_progress` | Tablas base de viajeros, bóveda o respuestas |

### Esquema de Supabase

| Tabla | Campos clave | Constraints e índices |
|---|---|---|
| `profiles` | `id = auth.uid()`, `email`, `phone_enc`, `created_at` | PK `id` |
| `travel_groups` | `id`, `owner_id`, `agency_id`, `radar_paid_at`, `created_at` | índice `owner_id`; máximo 6 miembros (trigger) |
| `group_members` | `group_id`, `traveler_id`, `role` (`titular`, `acompanante`), `is_minor`, `guardian_traveler_id` | único (`group_id`, `traveler_id`); un solo `titular` por grupo |
| `travelers` | `id`, `owner_id`, `country_origin`, `dek_wrapped`, `dek_provider` (`env`, `kms`), `keep_vault` | índice `owner_id` |
| `visa_schemas` | `id`, `version`, `destination`, `origin_packs`, `cards_json`, `rules_json` | PK (`id`, `version`) |
| `applications` | `id`, `traveler_id`, `group_id`, `schema_id`, `schema_version`, `answers_enc`, `axis_words`, `status`, `ceac_app_id_enc`, `previous_application_id`, `is_second_attempt` | índice `group_id`, `status`; `previous_application_id` único cuando es segundo intento |
| `coherence_flags` | `id`, `application_id`, `rule_id`, `source`, `severity`, `axis`, `citation`, `resolved_at` | CHECK: `source <> 'ia' OR citation IS NOT NULL` |
| `orders` | `id`, `group_id`, `kind`, `amount_cop`, `people_count`, `reference` único, `status`, `created_at` | único parcial: un `orders` de `kind = 'radar'` cobrado por grupo |
| `payments` | `id`, `order_id`, `wompi_tx_id`, `status`, `amount_in_cents`, `raw_event_id` | único (`wompi_tx_id`, `status`) |
| `payment_events` | `id`, `wompi_tx_id`, `status`, `checksum`, `received_at` | único (`wompi_tx_id`, `status`, `checksum`) |
| `radar_subscriptions` | `id`, `group_id`, `facility_ids`, `asc_facility_id`, `date_from`, `date_to`, `max_date`, `mode`, `status`, `daily_budget`, `counters` | único `group_id` activo |
| `radar_slots` | `id`, `subscription_id`, `slot_date`, `found_at`, `confirmed_at`, `verified_at` | único (`subscription_id`, `slot_date`, `found_at`) |
| `vault_documents` | `id`, `traveler_id`, `kind`, `ciphertext`, `storage_path`, `expires_at` | índice `expires_at` |
| `consent_logs` | `id`, `subject_id`, `purpose`, `channel`, `text_version`, `granted`, `ip_hash`, `created_at`, `prev_hash`, `hash` | solo inserción (trigger que rechaza UPDATE y DELETE) |
| `agencies` | `id`, `rnt`, `name`, `brand`, `ref_code` único, `commission_rules` | |
| `agency_members` | `agency_id`, `user_id`, `role` | PK compuesta |
| `agency_attributions` | `group_id` único, `agency_id`, `ref_code`, `attributed_at` | cookie propia de 90 días |
| `message_log` | `id`, `traveler_id`, `sequence`, `channel`, `kind`, `sent_at` | índice (`traveler_id`, `sent_at`) para límites Ley 2300 |
| `revenue_ledger` | `id`, `payment_id`, `amount_cop`, `year`, `created_at` | vista acumulada anual para la alerta del 80 % |
| `event_logs` | `id`, `application_id`, `type`, `payload_min`, `created_at` | auditoría operativa sin datos sensibles |

**RLS por rol**

| Tabla | Viajero titular | Acompañante adulto | Agencia | Servidor (service role) |
|---|---|---|---|---|
| `travelers` | SELECT/UPDATE si `owner_id = auth.uid()` (incluye menores que representa) | SELECT/UPDATE solo su propia fila (`owner_id = auth.uid()` tras aceptar invitación) | Sin acceso | Todo, solo desde servidor |
| `applications` | Las de viajeros que posee, incluidos menores que representa; de otros adultos del grupo solo estado, vía la vista `group_progress` | Solo la suya | Sin acceso directo | Todo |
| `coherence_flags` | Las de sus aplicaciones | Las suyas | Sin acceso | Todo |
| `vault_documents` | Sin SELECT directo; lectura solo vía `lib/vault` en servidor | Igual | Sin acceso | Todo |
| `orders`, `payments` | SELECT de los pedidos de sus grupos | Sin acceso | Sin acceso | Escritura solo por funciones atómicas |
| `consent_logs` | SELECT de los suyos | SELECT de los suyos | Sin acceso | INSERT únicamente |
| `radar_subscriptions` | SELECT de su grupo | Sin acceso | Sin acceso | Todo |
| `agency_client_progress` (vista) | — | — | SELECT si es miembro de la agencia; solo estado y avance | — |
| `agencies`, `agency_members` | — | — | SELECT de su agencia | Todo |

Reglas transversales: RLS activa en todas las tablas; ninguna política usa `using (true)`; las sesiones anónimas solo leen y escriben sus propias filas mientras `is_anonymous` sea verdadero; los menores no tienen cuenta propia y los gestiona su representante con autorización `menor_representado`.

### Contratos de API y webhooks

| Ruta | Método | Entrada | Salida | Seguridad |
|---|---|---|---|---|
| `/api/checkout/quote` | POST | `groupId` | `PriceQuote` | Sesión del titular del grupo |
| `/api/checkout` | POST | `groupId`, `kind` | `PaymentIntent` | Sesión; exige `ds160_listo` para `kind = ds160`; Turnstile |
| `/api/wompi/webhook` | POST | Evento Wompi | 200 | Firma SHA-256 (propiedades + timestamp + secreto de eventos); idempotencia por `payment_events` |
| `/api/consent` | POST | `purpose`, `textVersion`, `granted`, `channel` | `{ id, hash }` | Sesión; inserción en cadena |
| `/api/vault/passport` | POST | MRZ ya leído en el dispositivo (o imagen solo con respaldo aceptado) | Campos confirmados | Autorización `datos_sensibles` vigente |
| `/api/vault/export` | GET | — | JSON + PDF del titular | Sesión; auditoría |
| `/api/vault/delete` | POST | Confirmación | 200 | Sesión; borrado criptográfico |
| `/api/whatsapp/webhook` | GET/POST | Verificación y eventos | 200 | Token de verificación y firma `X-Hub-Signature-256` |
| `/ingest/*` | ALL | Eventos PostHog | Proxy | Rewrite; sin cookies propias |
| `/api/health` | GET | — | Estado | Público, sin datos |

### Variables de entorno y cuentas por fase

| Fase | Variables | Cuentas que David crea o conecta |
|---|---|---|
| 1 | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VAULT_MASTER_KEY_ENV`, `WOMPI_ENV=sandbox`, `NEXT_PUBLIC_WOMPI_PUBLIC_KEY`, `WOMPI_PRIVATE_KEY`, `WOMPI_INTEGRITY_SECRET`, `WOMPI_EVENTS_SECRET`, `NEXT_PUBLIC_POSTHOG_KEY`, `POSTHOG_HOST`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `GOOGLE_OAUTH_CLIENT_ID/SECRET` (en Supabase) | Repo privado en GitHub; proyecto Supabase de Vistoly (región São Paulo, la más cercana); acceso al proyecto Vercel `vistoly-landing`; Wompi sandbox; PostHog; Cloudflare Turnstile; OAuth de Google |
| 2 | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `KMS_KEY_ID`, `AI_GATEWAY_API_KEY`, `RESEND_API_KEY`, `TRIGGER_SECRET_KEY`, `WOMPI_ENV=production` y llaves de producción | AWS KMS; Vercel AI Gateway; Resend con dominio verificado; Trigger.dev; Wompi producción; razón social, NIT y domicilio para textos legales |
| 3 | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `IPROYAL_PROXY_USER`, `IPROYAL_PROXY_PASS` | WhatsApp Cloud API (Meta Business verificado y plantillas aprobadas); IPRoyal residencial Colombia |

### Assumptions

- El repo se llamará algo como `vistoly` y será privado; el nombre final lo confirma David al crearlo.
- Supabase permite sesiones anónimas y vinculación de identidad; se activa en la configuración del proyecto.
- El checkout de la Fase 1 queda detrás de una bandera y solo en sandbox hasta que la Fase 2 entregue el copiloto (KTD7).
- La comisión de agencias (COP 40.000 / 60.000 propuesta en la spec v1) sigue siendo un supuesto a validar por David antes de la Fase 3.
- Los costos de la spec v1 se recalculan con Opción A antes del lanzamiento; en ningún estimado se pone costo al tiempo de David.

### Sequencing

Fase 1: U1 → U2 → U3 → U4 → U5 → U7 → U6 → U8 → U9 → U10 → U11.
Fase 2: U12 → U13 → U14 → U15 → U16 → U17 → U18 → U19 → U20 → U21.
Fase 3: U22 → U23 → U24 → U25 → U26 → U27 → U28 → U29 → U30.
Dentro de cada fase, las unidades de interfaz pueden avanzar en paralelo con las de servidor una vez exista el esquema.

---

## Implementation Units

### Unit Index

| U-ID | Unidad | Fase | Archivos clave | Depende de |
|---|---|---|---|---|
| U1 | Repo, git y despliegue conectado | 1 | `.gitignore`, `README.md` | — |
| U2 | Servidor Next y grupos de rutas sin cambiar la landing | 1 | `next.config.ts`, `app/(marketing)/` | U1 |
| U3 | Supabase, migraciones base y clientes | 1 | `supabase/migrations/`, `lib/supabase/` | U1 |
| U4 | Sesión anónima y conversión a cuenta | 1 | `proxy.ts`, `app/auth/callback/`, `app/(app)/cuenta/` | U2, U3 |
| U5 | Motor declarativo `us-b1b2` y Termómetro | 1 | `lib/visa-engine/` | U1 |
| U7 | Cifrado por campo con llave de entorno | 1 | `lib/vault/` | U3 |
| U6 | Escáner de coherencia y resultado | 1 | `app/(app)/escaner/`, `app/(app)/resultado/` | U4, U5, U7 |
| U8 | Precios Opción A y pedidos por grupo | 1 | `lib/payments/pricing.ts`, `orders` | U3 |
| U9 | Checkout Wompi sandbox y webhook idempotente | 1 | `app/(app)/checkout/`, `app/api/wompi/webhook/` | U8 |
| U10 | PostHog con proxy y flags en servidor | 1 | `next.config.ts`, `lib/analytics/`, `proxy.ts` | U2 |
| U11 | CTA de la landing al escáner y cierre de Fase 1 | 1 | `components/marketing/` | U6, U9, U10 |
| U12 | Autorización separada de datos sensibles | 2 | `app/api/consent/`, `components/app/consent-*.tsx` | U4 |
| U13 | AWS KMS y migración de llaves | 2 | `lib/vault/keys/` | U7 |
| U14 | Escaneo MRZ en el navegador | 2 | `app/(app)/pasaporte/` | U12, U13 |
| U15 | Bóveda: TTL, exportar y borrar | 2 | `app/api/vault/`, `trigger/retention.ts` | U13 |
| U16 | Expediente DS-160 y grupo familiar básico | 2 | `app/(app)/expediente/`, `app/(app)/grupo/` | U6, U14 |
| U17 | Cruce con IA y citas 9 FAM | 2 | `lib/visa-engine/ai-review/` | U16 |
| U18 | Copiloto DS-160 y PDF | 2 | `app/(app)/ds160/` | U16, U17 |
| U19 | Checkout en producción en el momento del DS-160 listo | 2 | `app/(app)/checkout/` | U9, U18 |
| U20 | Práctica de entrevista | 2 | `app/(app)/practica/` | U18 |
| U21 | Secuencias Ley 2300, segundo intento y contador de IVA | 2 | `lib/messaging/`, `trigger/` | U19 |
| U22 | Mandato y activación del radar | 3 | `app/(app)/radar/` | U12, U15 |
| U23 | Motor del radar AIS con freno | 3 | `lib/ais-radar/`, `trigger/radar/` | U22 |
| U24 | WhatsApp Cloud API | 3 | `app/api/whatsapp/webhook/`, `lib/messaging/whatsapp.ts` | U21 |
| U25 | Confirmación, verificación y cobro COP 100.000 | 3 | `lib/payments/radar-charge.ts` | U23, U24 |
| U26 | Grupo familiar completo | 3 | `app/(app)/grupo/` | U16 |
| U27 | Links de afiliado y atribución | 3 | `app/a/[codigo]/` | U19 |
| U28 | Panel de agencias B2B2C | 3 | `app/(agencias)/agencia/` | U27 |
| U29 | PWA, rendimiento y observabilidad | 3 | `app/manifest.ts`, `public/sw.js` | U11 |
| U30 | Skill de verificación punta a punta y cierre | 3 | `.cursor/skills/` o equivalente | U25, U26, U28, U29 |

### Fase 1 · Base para cobrar (sandbox)

### U1. Repo, git y despliegue conectado

- **Goal:** tener la landing aprobada bajo control de versiones en un repo privado de GitHub conectado a Vercel.
- **Requirements:** R1.
- **Dependencies:** ninguna.
- **Files:** `.gitignore`, `.env.example`, `README.md`, `docs/plans/`.
- **Approach:**
  1. Respaldar el directorio actual antes de inicializar git.
  2. Ignorar `node_modules`, `.next`, `out`, `previews*`, `tsconfig.tsbuildinfo` y variables de entorno.
  3. Agregar Vitest (unitarias e integración) y Playwright (e2e y capturas) como dependencias de desarrollo, con scripts `test` y `test:e2e`.
  4. Crear el repo privado y conectar el proyecto Vercel existente para que cada rama tenga vista previa.
- **Test scenarios:** Test expectation: none -- configuración; se verifica con el despliegue.
- **Verification:** el repo existe en GitHub con la landing intacta y una vista previa de Vercel responde 200 en las 4 rutas.

### U2. Servidor Next y grupos de rutas sin cambiar la landing

- **Goal:** habilitar servidor, middleware y Route Handlers manteniendo idéntica la landing aprobada.
- **Requirements:** R2, R23.
- **Dependencies:** U1.
- **Files:** `next.config.ts`, `app/(marketing)/page.tsx`, `app/(marketing)/agencias/`, `app/(marketing)/privacidad/`, `app/(marketing)/terminos/`, `components/marketing/`, `tests/visual/landing.spec.ts`.
- **Approach:** quitar `output: "export"` (KTD2); mover las 4 páginas a `(marketing)` y sus componentes a `components/marketing/` sin editar estilos; guardar capturas base de la v5 antes del cambio.
- **Execution note:** tomar capturas de referencia de escritorio 1440 y móvil 390 antes de mover archivos y compararlas después.
- **Test scenarios:**
  - `/`, `/agencias`, `/privacidad`, `/terminos` responden 200 y su captura coincide con la v5 (diferencia de píxeles ≈ 0).
  - 390 px sin scroll horizontal.
- **Verification:** comparación visual contra `previews-v5/` revisada una por una; lint y build sin errores.

### U3. Supabase, migraciones base y clientes

- **Goal:** base de datos con las tablas de la Fase 1 y RLS activa.
- **Requirements:** R6, R13, R15.
- **Dependencies:** U1.
- **Files:** `supabase/migrations/0001_base.sql`, `supabase/tests/rls_fase1.sql`, `lib/supabase/browser.ts`, `lib/supabase/server.ts`, `lib/supabase/admin.ts`, `lib/db/types.ts`.
- **Approach:** crear `profiles`, `travel_groups`, `group_members`, `travelers`, `visa_schemas`, `applications`, `coherence_flags`, `orders`, `payments`, `payment_events`, `consent_logs`, `event_logs` con los constraints del esquema; RLS según la tabla de roles; tipos generados.
- **Test scenarios:**
  - Una sesión anónima A no puede leer la aplicación de la sesión B.
  - Un usuario autenticado no puede leer filas de otro titular.
  - Insertar una bandera `source = 'ia'` sin `citation` falla por CHECK.
  - Insertar dos eventos de pago con el mismo (`wompi_tx_id`, `status`, `checksum`) falla por único.
  - UPDATE o DELETE sobre `consent_logs` es rechazado.
- **Verification:** pruebas pgTAP de RLS en verde; asesores de seguridad de Supabase sin alertas críticas.

### U4. Sesión anónima y conversión a cuenta

- **Goal:** empezar sin registro y guardar el progreso al crear la cuenta.
- **Requirements:** R3, R6.
- **Dependencies:** U2, U3.
- **Files:** `proxy.ts`, `app/auth/callback/route.ts`, `app/(app)/cuenta/`, `app/api/consent/route.ts`, `lib/vault/consent.ts`, `tests/e2e/auth.spec.ts`.
- **Approach:** KTD9 y KTD15; la ruta de autorizaciones y la cadena de hashes nacen aquí; enlace mágico por correo y Google; al vincular, el progreso anónimo queda en el mismo usuario.
- **Test scenarios:**
  - Abrir `/escaner` crea una sesión anónima sin pedir datos personales.
  - Sin autorización de datos personales, las respuestas quedan solo en el teléfono y no se guardan en el servidor.
  - Aceptar datos personales no marca la autorización de datos sensibles.
  - Responder 5 tarjetas, crear cuenta con enlace mágico y ver las mismas 5 respuestas.
  - Un enlace mágico vencido muestra un mensaje claro y permite pedir otro.
- **Verification:** recorrido real en navegador móvil simulado, de anónimo a cuenta, sin pérdida de datos.

### U5. Motor declarativo `us-b1b2` y Termómetro

- **Goal:** tarjetas, reglas de coherencia y cálculo de 4 ejes como funciones puras.
- **Requirements:** R4, R5, R19.
- **Dependencies:** U1.
- **Files:** `lib/visa-engine/schemas/us-b1b2.co.json`, `lib/visa-engine/rules.ts`, `lib/visa-engine/thermometer.ts`, `lib/visa-engine/types.ts`, `tests/unit/visa-engine/*.test.ts`.
- **Approach:** 10 tarjetas y 12 reglas de la spec v1; cálculo por eje de la spec v1 convertido a palabra con umbrales fijos; cada regla trae pregunta del cónsul y fuente.
- **Execution note:** implementar el motor con pruebas primero, porque todo el producto depende de sus resultados.
- **Test scenarios:**
  - Ingreso bajo, viaje de más de 30 días pagado por la misma persona → bandera roja en Coherencia con la pregunta del cónsul.
  - Corregir la duración → la bandera se resuelve y el eje sube de palabra.
  - Ninguna salida del motor contiene porcentajes ni la palabra "aprobación".
  - `show_if` oculta tarjetas que no aplican al motivo elegido.
- **Verification:** pruebas unitarias en verde y tabla de casos revisada contra las reglas escritas.

### U7. Cifrado por campo con llave de entorno

- **Goal:** que las respuestas sensibles nunca queden en claro en la base.
- **Requirements:** R16.
- **Dependencies:** U3.
- **Files:** `lib/vault/crypto.ts`, `lib/vault/keys/provider.ts`, `lib/vault/keys/env-provider.ts`, `tests/unit/vault/crypto.test.ts`.
- **Approach:** KTD8; AES-256-GCM con llave por titular envuelta por la llave maestra de entorno; `dek_provider = 'env'`.
- **Test scenarios:**
  - Cifrar y descifrar devuelve el mismo valor.
  - Alterar un byte del texto cifrado hace fallar la verificación de integridad.
  - La columna `answers_enc` en la base no contiene texto legible de las respuestas.
- **Verification:** pruebas unitarias y consulta directa a la base que muestra solo texto cifrado.

### U6. Escáner de coherencia y resultado

- **Goal:** el diagnóstico gratis de 2 minutos con el Termómetro en vivo.
- **Requirements:** R3, R5, R23, R24, R25, R26.
- **Dependencies:** U4, U5, U7.
- **Files:** `app/(app)/escaner/`, `app/(app)/resultado/`, `components/app/card.tsx`, `components/app/thermometer.tsx`, `tests/e2e/escaner.spec.ts`.
- **Approach:** una pregunta por pantalla, opciones grandes, guardado en cada respuesta (local siempre; en Supabase solo con autorización vigente, cifrado por U7); diseño desde Impeccable y tokens D1; las cards siguen el lenguaje visual aprobado de la landing.
- **Test scenarios:**
  - Completar el escáner en menos de 120 s en un Android emulado de gama media.
  - Una contradicción muestra la bandera con "Dejarlo claro".
  - Recargar a mitad del escáner retoma en la misma tarjeta.
  - El resultado muestra solo palabras por eje.
- **Verification:** Lighthouse móvil con LCP < 1,5 s; detector de Impeccable sin hallazgos nuevos; revisión de capturas.

### U8. Precios Opción A y pedidos por grupo

- **Goal:** un único cálculo de precio por grupo.
- **Requirements:** R8, R9, R10, R11, R12.
- **Dependencies:** U3.
- **Files:** `lib/payments/pricing.ts`, `lib/payments/orders.ts`, `app/api/checkout/quote/route.ts`, `tests/unit/payments/pricing.test.ts`.
- **Approach:** KTD5, KTD6; 1 persona = 199.000; n personas = 199.000 + (n − 1) × 149.000; adelantamiento 100.000 por grupo aparte; segundo intento = 0 por cada persona negada; los demás miembros del grupo pagan su precio normal.
- **Test scenarios:**
  - Covers AE1. Grupo de 3 → COP 497.000 y USD 555 aparte.
  - Grupo de 6 → COP 944.000; intentar 7 miembros es rechazado.
  - Covers AE6. Segundo intento → COP 0 de servicio.
  - Un monto enviado por el cliente se ignora.
- **Verification:** pruebas unitarias con la tabla de precios de 1 a 6 personas igual a la calculadora de la landing.

### U9. Checkout Wompi sandbox y webhook idempotente

- **Goal:** pagar en sandbox de punta a punta con PSE, Nequi, Bancolombia o tarjeta.
- **Requirements:** R9, R13, R14.
- **Dependencies:** U8.
- **Files:** `app/(app)/checkout/`, `app/api/checkout/route.ts`, `app/api/wompi/webhook/route.ts`, `app/api/cron/reconcile-payments/route.ts`, `vercel.json`, `lib/payments/wompi.ts`, `tests/integration/wompi-webhook.test.ts`.
- **Approach:** firma de integridad al crear la transacción; verificación de firma del evento; KTD11; conciliación cada 15 minutos de pagos pendientes con Vercel Cron (Trigger.dev entra en la Fase 2); detrás de bandera (KTD7); en Fase 1 el estado `ds160_listo` se prepara con datos de prueba, porque el expediente real llega en la Fase 2.
- **Test scenarios:**
  - Pago aprobado en sandbox → pedido `pagado` y acceso desbloqueado.
  - Covers AE2. Evento repetido → sin cambios ni evento duplicado en PostHog.
  - Firma inválida → 401 y nada se escribe.
  - PSE pendiente que luego aprueba → la conciliación cierra el pedido.
  - Monto del evento distinto al del pedido → se marca para revisión y no se desbloquea.
- **Verification:** pago real en sandbox con cada medio; `interrogate` sobre pagos antes de cerrar la unidad.

### U10. PostHog con proxy y flags en servidor

- **Goal:** medición propia desde el primer día.
- **Requirements:** R27.
- **Dependencies:** U2.
- **Files:** `next.config.ts`, `proxy.ts`, `lib/analytics/server.ts`, `lib/analytics/client.ts`, `tests/e2e/analytics.spec.ts`.
- **Approach:** KTD12; eventos aprobados de la spec v1; grabaciones con todos los campos enmascarados.
- **Test scenarios:**
  - Los eventos salen por `/ingest` del propio dominio.
  - La variante de un flag llega en el primer render sin parpadeo.
  - Ningún evento contiene respuestas ni datos del pasaporte.
- **Verification:** inspección de red en navegador y revisión de propiedades recibidas en PostHog.

### U11. CTA de la landing al escáner y cierre de Fase 1

- **Goal:** conectar la landing con el producto y cerrar la fase.
- **Requirements:** R2, R24.
- **Dependencies:** U6, U9, U10.
- **Files:** `components/marketing/s1.tsx`, `components/marketing/s3.tsx`, `components/marketing/shared.tsx`, `tests/visual/landing.spec.ts`.
- **Approach:** los CTA "Haz tu diagnóstico gratis" pasan de `/#termometro` a `/escaner` sin cambiar texto ni estilo; corregir el margen izquierdo del carrusel del recorrido en móvil solo si David lo pide.
- **Test scenarios:**
  - Cada CTA principal abre `/escaner`.
  - La landing se ve igual a la v5 salvo el destino del enlace.
- **Verification:** criterios de salida de la Fase 1 (Verification Contract).

### Fase 2 · Entregar el valor pagado

### U12. Autorización separada de datos sensibles

- **Goal:** pedir y registrar la autorización separada para pasaporte y datos sensibles antes del escaneo, sobre el `consent_logs` creado en U4.
- **Requirements:** R15.
- **Dependencies:** U4.
- **Files:** `components/app/consent-sensitive.tsx`, `lib/vault/consent.ts`, `supabase/tests/consent.sql`.
- **Approach:** pantalla propia antes del pasaporte, con finalidad explicada y opción de seguir sin escanear escribiendo los datos; versión del texto guardada.
- **Test scenarios:**
  - Rechazar la autorización sensible permite continuar con captura manual y no bloquea la compra.
  - Inserciones concurrentes mantienen una sola cadena verificable.
  - Sin autorización sensible vigente, `/api/vault/passport` responde 403.
- **Verification:** verificación de la cadena completa en verde; revisión legal de los textos de autorización.

### U13. AWS KMS y migración de llaves

- **Goal:** pasar la llave maestra a KMS sin perder datos.
- **Requirements:** R16.
- **Dependencies:** U7.
- **Files:** `lib/vault/keys/kms-provider.ts`, `trigger/rewrap-deks.ts`, `tests/integration/vault-rewrap.test.ts`.
- **Approach:** re-envolver cada llave de titular con KMS y marcar `dek_provider = 'kms'`; lectura compatible con ambos proveedores durante la migración.
- **Test scenarios:**
  - Un dato cifrado antes de la migración se descifra después.
  - Si KMS no responde, la lectura falla cerrada y no devuelve datos parciales.
- **Verification:** migración ejecutada en entorno de prueba con conteo de llaves re-envueltas igual al total.

### U14. Escaneo MRZ en el navegador

- **Goal:** leer el pasaporte sin digitar y sin sacar la imagen del teléfono.
- **Requirements:** R15, R29.
- **Dependencies:** U12, U13.
- **Files:** `app/(app)/pasaporte/`, `lib/mrz/parse.ts`, `lib/mrz/icao9303.ts`, `tests/unit/mrz/*.test.ts`.
- **Approach:** explicación del porqué, permiso de cámara, marco guía; tesseract.js con modelo MRZ; si fallan los dígitos de control se pide otra foto con una instrucción concreta; respaldo de visión solo con aceptación.
- **Test scenarios:**
  - MRZ válido de prueba → campos correctos y dígitos verificados.
  - Dígito de control alterado → se rechaza y se pide otra foto.
  - En el caso feliz no hay ninguna petición de red con la imagen.
  - Usuario menor registrado por su representante exige autorización `menor_representado`.
- **Verification:** prueba en un celular Android y un iPhone reales con pasaportes de prueba.

### U15. Bóveda: TTL, exportar y borrar

- **Goal:** derechos del titular y conservación limitada.
- **Requirements:** R16, R17, R18.
- **Dependencies:** U13.
- **Files:** `app/api/vault/export/route.ts`, `app/api/vault/delete/route.ts`, `trigger/retention.ts`, `app/(app)/cuenta/`, `tests/integration/vault-rights.test.ts`.
- **Approach:** bucket privado con archivos cifrados y URL firmada de 60 s; borrado criptográfico de la llave; TTL diario.
- **Test scenarios:**
  - Covers AE4. Eliminar cuenta → la llave desaparece y el contenido queda ilegible.
  - Exportar devuelve todos los datos del titular y ninguno de otro.
  - Documento con `expires_at` vencido se elimina en la corrida diaria.
- **Verification:** `interrogate` sobre la bóveda; prueba de borrado y lectura posterior.

### U16. Expediente DS-160 y grupo familiar básico

- **Goal:** completar en español los datos que exige el DS-160 para 1 a 6 personas.
- **Requirements:** R4, R8, R28.
- **Dependencies:** U6, U14.
- **Files:** `app/(app)/expediente/`, `app/(app)/grupo/`, `lib/visa-engine/mapping.ts`, `tests/e2e/expediente.spec.ts`.
- **Approach:** campos mapeados con `maps_to.ds160`; el titular agrega acompañantes y paga por el grupo; invitaciones entre dispositivos quedan para U26.
- **Test scenarios:**
  - Datos del MRZ precargan nombres, número y fechas del pasaporte.
  - Grupo de 3 muestra el precio de AE1.
  - Campo obligatorio faltante impide pasar a `ds160_listo`.
- **Verification:** expediente completo de un caso de prueba por persona.

### U17. Cruce con IA y citas 9 FAM

- **Goal:** detectar contradicciones que las reglas no anticipan, sin inventar.
- **Requirements:** R7, R19.
- **Dependencies:** U16.
- **Files:** `lib/visa-engine/ai-review/`, `trigger/ai-review.ts`, `tests/integration/ai-review.test.ts`.
- **Approach:** modelo por AI Gateway con salida estructurada; se descarta toda bandera sin cita textual verificable en el corpus oficial cargado.
- **Test scenarios:**
  - Covers AE3. Bandera sin cita → descartada.
  - Cita que no existe en el corpus → descartada.
  - La IA nunca cambia las palabras del Termómetro.
  - Falla del proveedor → el expediente sigue con las reglas deterministas.
- **Verification:** conjunto de expedientes de prueba con contradicciones conocidas revisado a mano.

### U18. Copiloto DS-160 y PDF

- **Goal:** copiar el DS-160 a CEAC sin errores y verificar antes de firmar.
- **Requirements:** R20, R28.
- **Dependencies:** U16, U17.
- **Files:** `app/(app)/ds160/`, `lib/ds160/pdf.tsx`, `tests/e2e/ds160.spec.ts`.
- **Approach:** valores en inglés en el orden de cada página de CEAC, copiar por campo, aviso para guardar a los 15 minutos, captura del Application ID cifrada, PDF espejo; declaración honesta de asistencia.
- **Test scenarios:**
  - Cada campo aparece en la página y orden de CEAC.
  - La pregunta de asistencia muestra "sí" con Vistoly como preparador.
  - Con una bandera roja abierta no se puede marcar `ds160_signed`.
- **Verification:** comparación manual del PDF contra el formulario CEAC vigente; Impeccable en las pantallas.

### U19. Checkout en producción en el momento del DS-160 listo

- **Goal:** abrir el cobro real en el punto que dicen los términos.
- **Requirements:** R13, R14.
- **Dependencies:** U9, U18.
- **Files:** `app/(app)/checkout/`, `lib/payments/orders.ts`.
- **Approach:** el checkout se ofrece al llegar a `ds160_listo`; retracto visible; llaves de producción de Wompi.
- **Test scenarios:**
  - Antes de `ds160_listo` el checkout no se ofrece.
  - Pago aprobado → `pagado` y copiloto desbloqueado.
  - Retracto dentro de 5 días hábiles sin DS-160 final generado queda registrado para devolución.
- **Verification:** un pago real de bajo riesgo en producción aprobado por David y su devolución.

### U20. Práctica de entrevista

- **Goal:** practicar con preguntas ligadas al propio DS-160.
- **Requirements:** R19, R23, R24.
- **Dependencies:** U18.
- **Files:** `app/(app)/practica/`, `lib/interview/`, `tests/e2e/practica.spec.ts`.
- **Approach:** tarjetas de práctica silenciosa con retroalimentación "Clara" / "Genera dudas" y la razón; sin porcentajes.
- **Test scenarios:**
  - Las preguntas se generan a partir de las respuestas del expediente.
  - Una respuesta contradictoria con el DS-160 recibe "Genera dudas" con la razón.
- **Verification:** sesión completa en móvil; Impeccable.

### U21. Secuencias Ley 2300, segundo intento y contador de IVA

- **Goal:** seguimiento automático legal y operación de segundo intento y tope de IVA.
- **Requirements:** R12, R21, R22.
- **Dependencies:** U19.
- **Files:** `lib/messaging/schedule.ts`, `lib/messaging/templates/`, `trigger/sequences/`, `trigger/revenue-alert.ts`, `tests/unit/messaging/schedule.test.ts`.
- **Approach:** una sola función de horario; cada secuencia relee el estado antes de enviar; correo con Resend en Fase 2 y WhatsApp en Fase 3.
- **Test scenarios:**
  - Un envío de mercadeo programado un domingo se mueve al lunes 7:00.
  - Segundo contacto de mercadeo el mismo día → bloqueado.
  - Usuario que ya avanzó → no recibe el recordatorio.
  - Resultado 214(b) → habilita segundo intento sin costo.
  - Ingresos acumulados al 80 % del tope → alerta a David.
- **Verification:** simulación de reloj para una semana completa de secuencias.

### Fase 3 · Radar, WhatsApp, agencias y familia

### U22. Mandato y activación del radar

- **Goal:** activar el adelantamiento con mandato expreso y credenciales protegidas.
- **Requirements:** R15, R16, R30.
- **Dependencies:** U12, U15.
- **Files:** `app/(app)/radar/`, `supabase/migrations/0003_radar.sql`, `tests/e2e/radar-activar.spec.ts`.
- **Approach:** rango de fechas, sedes incluida ASC, mandato registrado en `consent_logs` con propósito `radar_mandato`; credenciales cifradas en la bóveda.
- **Test scenarios:**
  - Sin mandato aceptado no se guardan credenciales.
  - Cancelar el radar borra credenciales y cookies.
- **Verification:** activación y cancelación completas en entorno de prueba.

### U23. Motor del radar AIS con freno

- **Goal:** vigilar cupos sin caer en soft-ban.
- **Requirements:** R30.
- **Dependencies:** U22.
- **Files:** `lib/ais-radar/`, `trigger/radar/`, `tests/unit/ais-radar/*.test.ts`.
- **Approach:** parámetros de la spec v1: intervalo aleatorio de 12 a 20 minutos entre 5:00 y 23:00, ≤ 70 consultas y ≤ 2 logins en 24 h, pausa por 3 respuestas vacías, freno global al 20 %, proxy fijo por sesión, parser que falla cerrado.
- **Test scenarios:**
  - Superar 70 consultas en 24 h → no se agenda otra consulta ese día.
  - 3 respuestas vacías en 5 minutos → pausa de 1 hora.
  - HTML inesperado → se detiene el agendamiento y se alerta.
  - Más del 20 % de cuentas en soft-ban → ritmo a la mitad.
- **Verification:** 7 días con una cuenta de prueba sin soft-ban; `interrogate` sobre AIS.

### U24. WhatsApp Cloud API

- **Goal:** avisos y botones por WhatsApp.
- **Requirements:** R21.
- **Dependencies:** U21.
- **Files:** `app/api/whatsapp/webhook/route.ts`, `lib/messaging/whatsapp.ts`, `tests/integration/whatsapp.test.ts`.
- **Approach:** plantillas de utilidad aprobadas; verificación de firma; bajas respetadas.
- **Test scenarios:**
  - Verificación GET con token correcto devuelve el challenge.
  - Firma inválida → 401.
  - Botón de respuesta actualiza el estado correspondiente una sola vez.
- **Verification:** mensaje real a un número de prueba.

### U25. Confirmación, verificación y cobro COP 100.000

- **Goal:** cobrar el adelantamiento solo cuando la cita quedó más cercana.
- **Requirements:** R10, R13.
- **Dependencies:** U23, U24.
- **Files:** `lib/payments/radar-charge.ts`, `trigger/radar/verify-slot.ts`, `tests/integration/radar-charge.test.ts`.
- **Approach:** confirmar → reprogramar → releer la cita en AIS → si cambió, un solo pedido `radar` por grupo; se cobra con la fuente de pago guardada si el titular la autorizó, y si no, con un link de pago Wompi enviado por WhatsApp o correo.
- **Test scenarios:**
  - Covers AE5. Cupo ya no disponible → aviso, radar sigue, sin cobro.
  - Cita verificada más cercana → un cobro de COP 100.000 para el grupo.
  - Segundo cupo confirmado del mismo grupo → no se genera otro cobro.
- **Verification:** reprogramación real verificada y cobrada en sandbox.

### U26. Grupo familiar completo

- **Goal:** que cada acompañante complete su parte desde su propio celular.
- **Requirements:** R8, R15.
- **Dependencies:** U16.
- **Files:** `app/(app)/grupo/`, `supabase/migrations/0004_invites.sql`, `tests/e2e/grupo.spec.ts`.
- **Approach:** invitaciones con enlace; acompañante adulto con su propia cuenta; menores gestionados por su representante.
- **Test scenarios:**
  - Invitado acepta y ve solo su expediente.
  - El titular ve el avance de todos sin ver datos sensibles de un adulto que no autorizó.
  - Un grupo con 6 miembros rechaza un séptimo.
- **Verification:** grupo de 3 completado desde 2 dispositivos.

### U27. Links de afiliado y atribución

- **Goal:** atribuir clientes a agencias.
- **Requirements:** R31.
- **Dependencies:** U19.
- **Files:** `app/a/[codigo]/route.ts`, `supabase/migrations/0005_agencies.sql`.
- **Approach:** cookie propia de 90 días; atribución guardada al pagar.
- **Test scenarios:**
  - Visita por `/a/CODIGO` y pago 30 días después → atribuido.
  - Código inexistente → redirige a inicio sin cookie.
- **Verification:** recorrido con link de prueba.

### U28. Panel de agencias B2B2C

- **Goal:** panel ligero con estado de clientes y comisiones.
- **Requirements:** R24, R31.
- **Dependencies:** U27.
- **Files:** `app/(agencias)/agencia/`, `supabase/migrations/0006_agency_view.sql`, `supabase/tests/rls_agencias.sql`.
- **Approach:** vista `agency_client_progress` sin campos sensibles; logo y color de la agencia dentro de los límites de marca.
- **Test scenarios:**
  - Una agencia no ve clientes de otra.
  - La vista no expone respuestas, pasaporte ni contacto cifrado.
- **Verification:** pruebas RLS de agencias en verde; Impeccable.

### U29. PWA, rendimiento y observabilidad

- **Goal:** instalable, rápida y observable.
- **Requirements:** R26.
- **Dependencies:** U11.
- **Files:** `app/manifest.ts`, `public/sw.js`, `lib/observability/`.
- **Approach:** manifest con identidad D1; service worker mínimo; Sentry con limpieza de datos personales.
- **Test scenarios:**
  - La app es instalable en Android.
  - Un error simulado llega a Sentry sin datos personales.
- **Verification:** Lighthouse PWA y rendimiento en Android de gama media.

### U30. Skill de verificación punta a punta y cierre

- **Goal:** dejar una verificación repetible del flujo completo.
- **Requirements:** R3, R13, R16, R28.
- **Dependencies:** U25, U26, U28, U29.
- **Files:** skill de verificación del repo, `tests/e2e/full-flow.spec.ts`.
- **Approach:** `create-verification-skill` de pstack para recorrer escáner → cuenta → pasaporte → DS-160 listo → pago → copiloto → firma.
- **Test scenarios:**
  - El flujo completo pasa en sandbox sin intervención humana.
  - Borrar la cuenta al final deja los datos ilegibles.
- **Verification:** criterios de salida de la Fase 3.

---

## Verification Contract

| Compuerta | Cuándo | Criterio medible |
|---|---|---|
| Lint, tipos y build | Cada unidad | `npm run lint` y `npm run build` sin errores |
| Pruebas | Cada unidad con lógica | `npm test` (Vitest) y `npm run test:e2e` (Playwright) en verde |
| RLS | U3, U12, U15, U28 | Pruebas pgTAP en verde; asesores de Supabase sin alertas críticas |
| Landing intacta | U2, U11 | Capturas 1440 y 390 iguales a `previews-v5/` |
| Impeccable | Toda unidad con interfaz | `/home/box/.impeccable` desde el inicio; detector sin hallazgos nuevos; capturas revisadas una por una |
| Copy prohibido | Toda unidad con texto | Búsqueda sin "1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo", "garantizado" ni "% de aprobación" |
| `ce-code-review` | Cierre de cada fase | Sin hallazgos críticos abiertos |
| `interrogate` | U9, U15, U19, U23, U25 | Pagos, bóveda y AIS revisados adversarialmente |
| Rendimiento | U6, U29 | LCP < 1,5 s y JS inicial < 150 KB en Android de gama media por 4G |

**Salida de Fase 1:** un usuario nuevo ve su Termómetro en menos de 2 minutos sin registro, crea su cuenta sin perder progreso y paga en sandbox de Wompi con PSE o Nequi de punta a punta; la landing sigue igual a la v5.
**Salida de Fase 2:** un expediente pasa de escáner a DS-160 firmado sin humanos, el cobro real funciona en el momento del DS-160 listo y borrar la cuenta deja ilegibles sus datos.
**Salida de Fase 3:** una cuenta de prueba corre el radar 7 días sin soft-ban, una reprogramación real se verifica y se cobra una sola vez por grupo, y una agencia ve solo el avance de sus clientes.

**Compuertas de bloqueo:**
- Producción con clientes reales: revisión legal de textos de autorización, términos y política de datos, y datos de razón social, NIT y domicilio.
- Cobro real: Wompi producción aprobado y salida de Fase 2.
- Radar en producción: revisión legal de los términos de AIS y del mandato antes de activar la Fase 3.

---

## Definition of Done

- Todas las unidades de la fase cumplen su verificación y las compuertas del Verification Contract.
- Ninguna decisión aprobada (precios Opción A, copy, identidad, cumplimiento) fue alterada.
- El código de intentos abandonados se eliminó.
- Lo aprendido en la fase queda documentado en el repo con `ce-compound`.
- David recibió la vista previa con capturas revisadas y dio su visto bueno antes de producción.

---

## Risks & Dependencies

| Riesgo | Mitigación |
|---|---|
| Quitar la exportación estática cambia algo en la landing | Capturas antes y después, comparación visual (U2) |
| Cobrar antes de poder entregar el DS-160 | Cobro real solo al final de la Fase 2 (KTD7) |
| Datos sensibles en claro durante la Fase 1 | Cifrado por campo desde el primer guardado (KTD8) |
| AIS cambia su HTML o endurece límites | Parser que falla cerrado, kill switch y presupuestos (KTD14) |
| Términos de AIS y CEAC no contemplan terceros | Radar solo con mandato; CEAC lo llena y firma el solicitante; revisión legal |
| La IA inventa banderas | Solo banderas con cita verificable (R7) |
| OCR falla con fotos malas | Guía en vivo, dígitos ICAO 9303 y respaldo de visión aceptado |
| Superar el tope de IVA | Contador con alerta al 80 % (R22) |
| Cuentas externas no listas | Checklist por fase; la Fase 1 solo requiere GitHub, Supabase, Vercel, Wompi sandbox y PostHog |

---

## Appendix

### Cambios frente a la especificación técnica v1

| Tema | Spec v1 (12 dic) | Este plan |
|---|---|---|
| Precio familiar | "Pack Familiar −20 %" (159.200 / 239.200) | Opción A: COP 199.000 + COP 149.000 por adicional |
| Adelantamiento | COP 100.000 | COP 100.000 fijos por grupo, una sola vez, tras verificar la cita |
| Copy | "1 toque" en varias pantallas | Lenguaje natural; frases prohibidas de R25 |
| Imágenes | Higgsfield | APIMart (`gemini-nano-banana-3`) |
| Landing | Por construir | v5 aprobada, se integra sin cambios visuales |
| Momento de pago | Checkout tras escanear pasaporte (S13) | Cuando el DS-160 queda listo para revisión, según términos publicados |
