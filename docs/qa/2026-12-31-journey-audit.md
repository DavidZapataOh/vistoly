# Auditoría del viaje del cliente — 2026-12-31

Alcance: landing → `/escaner` → `/resultado` → `/cuenta` → `/expediente` y cada capítulo → `/pasaporte` → `/grupo` → `/expediente/revision` → `/checkout` → `/ds160` → `/practica` → `/radar` → `/agencia` y `/a/[codigo]` → exportar/borrar cuenta.

Método: lectura de código y tests; `npx vitest run`; Playwright local (desktop 1440×900 y móvil 390×844) con sesión e2e; comprobaciones de solo lectura en `https://vistoly.com` (sin pagos reales, sin datos de clientes).

Hallazgo de dinero (prioridad 1): un expediente con campos obligatorios llenos pero inválidos (correo `no-es-un-correo`, fecha `2020-99-99`, sexo `Z`, teléfono `abc`, pasaporte `!`) llegaba a `ds160_listo`, `POST /api/checkout` creaba el cobro Bold (HTTP 200) y, después del pago, el PDF final se generaba aunque se vaciaran apellidos y correo. Los campos vacíos sí bloqueaban revisión y checkout. El servidor no validaba formato ni revalidaba al generar el DS-160.

## Bugs

### 1. Valores inválidos podían pagarse y generar el DS-160
- Severidad: money
- Repro: guardar un expediente completo sustituyendo correo, fecha, sexo, teléfono y pasaporte por valores inválidos; validar; `POST /api/checkout`; marcar pagado; vaciar apellidos; `GET /api/ds160/[id]/pdf`.
- Archivos: `lib/visa-engine/mapping.ts`, `lib/ds160/service.ts`, `app/api/checkout/route.ts`, `app/api/checkout/quote/route.ts`, `app/api/ds160/[travelerId]/pdf/route.ts`
- Estado: corregido en https://github.com/DavidZapataOh/vistoly/pull/26

### 2. La cotización no exigía expediente listo
- Severidad: money
- Repro: `POST /api/checkout/quote` con un grupo cuyo expediente no está en `ds160_listo`. Antes devolvía el precio igual.
- Archivos: `app/api/checkout/quote/route.ts`
- Estado: corregido en https://github.com/DavidZapataOh/vistoly/pull/26

### 3. El checkout del titular no podía releer las respuestas de un adulto invitado
- Severidad: money
- Repro: grupo con acompañante adulto dueño de su propio viajero, ambos en `ds160_listo`. El checkout del titular descifraba con `owner_id !== userId` y trataba las respuestas como vacías, así que el grupo no podía pagar.
- Archivos: `lib/ds160/service.ts`
- Estado: corregido en https://github.com/DavidZapataOh/vistoly/pull/26 (el servidor relee para validar y no devuelve PII)

### 4. «Continuar» avanza con campos obligatorios vacíos y la barra de preguntas se pinta
- Severidad: UX
- Repro: abrir `/expediente/pasaporte-personal`, pulsar Continuar sin escribir. Pasa a Nombres. Los segmentos `.ex-q-progress span.on` se marcan por el paso, no por respuestas válidas. El e2e `wizard navigation moves between focused questions` depende de ese avance.
- Archivos: `components/app/expediente-wizard.tsx`, `app/(app)/expediente/expediente.css`
- Estado: abierto. La revisión y el cobro siguen bloqueando en servidor. El rediseño visual en curso cubre la validación de capítulo; este PR no restiliza la UI.

### 5. Un guardado del asistente reenviaba todas las respuestas en memoria
- Severidad: data
- Repro: dos pestañas del mismo capítulo. La pestaña atrasada cambia un campo y el PUT manda el snapshot viejo completo; el merge pisa campos que la otra pestaña ya había guardado.
- Archivos: `components/app/expediente-wizard.tsx`
- Estado: corregido en este PR. Cada cambio envía solo el campo editado y los guardados se serializan.

### 6. El radar guardaba credenciales AIS sin consentimiento de datos personales
- Severidad: data
- Repro: sesión permanente sin `datos_personales`; `POST /api/radar` con mandato y credenciales. El servidor no respondía `consent_required`.
- Archivos: `app/api/radar/route.ts`, `app/api/radar/confirm/route.ts`
- Estado: corregido en este PR. La revocación (`DELETE /api/radar`) sigue disponible para borrar credenciales.

### 7. `/radar` en producción abría el formulario AIS sin cuenta
- Severidad: data
- Repro: GET `https://vistoly.com/radar` sin sesión. Se veían campos de correo y contraseña AIS. Las APIs sí exigían sesión.
- Archivos: `app/(app)/radar/page.tsx`, `lib/auth/journey.ts`
- Estado: corregido en este PR. La página pide cuenta permanente, igual que expediente y checkout.

### 8. Quitar a un miembro del grupo no exigía consentimiento
- Severidad: data
- Repro: crear expediente y un menor; borrar el consentimiento `datos_personales`; `DELETE /api/grupo/members/[id]`. Respondía 200 y sacaba al miembro.
- Archivos: `app/api/grupo/members/[memberId]/route.ts`
- Estado: corregido en este PR.

### 9. Tras editar, el estado puede seguir en `ds160_listo`
- Severidad: money
- Repro: dejar el expediente listo; vaciar apellidos. `status` permanece `ds160_listo` y `readyForCheckout` pasa a false. El RPC no permite volver de `ds160_listo` a `expediente`.
- Archivos: `lib/expediente/service.ts`, `supabase/migrations/0008_messaging_revenue.sql`
- Estado: mitigado. Checkout, cotización y PDF revalidan respuestas en servidor (PR 26). No se cambió el RPC en este PR.

### 10. Snapshots visuales de landing desfasados en este entorno
- Severidad: UX
- Repro: `npx playwright test tests/visual/landing.spec.ts`. 7 fallos por diferencia de alto/píxeles frente a baselines; las rutas responden 200.
- Archivos: `tests/visual/landing.spec.ts`, `tests/visual/baselines/`
- Estado: abierto. No es un fallo de cobro ni de datos. No se regeneraron baselines.

## Comprobado sin bug de bloqueo

- Campos vacíos: revisión no marca `ds160_listo`; checkout responde 409 `dossier_not_ready`.
- Checkout ignora el monto del cliente; 1 persona = COP 199.000; 3 personas = COP 497.000; tasa `USD 185 × n` aparte.
- Doble envío de checkout: el botón se deshabilita; `create_or_get_ds160_order` reutiliza el pedido pendiente.
- Webhook Bold: firma, idempotencia y desajuste de monto mandan el pedido a revisión, no desbloquean.
- Radar: el cobro de COP 100.000 ocurre solo después de verificar en AIS una cita anterior.
- Anónimo: APIs del viaje responden 401 `Cuenta requerida`; páginas de expediente, pasaporte, checkout y DS-160 redirigen a `/cuenta`.
- Acompañante adulto: el titular no ve respuestas ajenas.
- Copy de producción en landing, escáner, radar, privacidad y agencias: sin «1 toque», «Toca una respuesta», «Demostración» ni «Ejemplo ilustrativo»; la visa no se promete; USD 185 se muestra aparte.
- Exportar y borrar cuenta exigen sesión; el borrado pide la frase `ELIMINAR MI CUENTA`.

## Verificación de esta pasada

- Playwright: 101 e2e de viaje pasaron; 7 snapshots visuales fallaron (bug 10).
- Producción, solo lectura: `/`, `/escaner`, `/resultado`, `/cuenta`, `/checkout`, `/expediente`, `/pasaporte`, `/radar`, `/agencias`, `/privacidad`.
