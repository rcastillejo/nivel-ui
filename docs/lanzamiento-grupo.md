# Lanzamiento acompañado en el grupo (prueba piloto)

Hito 4 del PRD `adopcion-app-vs-chat`. Esta guía tiene dos partes: lo que Diego y JP comprueban
antes de invitar a los clientes piloto, y el mensaje corto que se publica en el grupo de WhatsApp.
**La app no publica nada en el grupo**: el mensaje lo envía Diego (o Ricardo) cuando la lista
previa esté completa.

## 1. Antes de publicar (Diego y JP)

- [ ] Las reglas de convivencia de `docs/adopcion-piloto.md` (sección 4) están confirmadas.
- [ ] **Avisos activos en el celular de cada entrenador.** Entrar a la app como entrenador y tocar
      **Activar avisos** hasta que diga *Avisos activados*. En iPhone, primero *Compartir* →
      *Agregar a inicio* y abrir Nivel desde ese ícono.
- [ ] **Reserva de prueba.** Con una cuenta de cliente de prueba, reservar una hora en el horario de
      Diego: a Diego le llega "Nueva reserva: {cliente} reservó el …". Cancelarla después.
- [ ] **Registro cruzado.** JP registra una cita en el horario de Diego con «Registrar una cita»:
      a Diego le llega "{JP} registró la cita de {cliente} el …". Quien registra en su propio
      horario no recibe aviso (ya lo sabe).
- [ ] SMTP propio de producción configurado (`docs/correo-acceso.md`), o los piloto entran con Google.
- [ ] Lista de los 5–8 clientes piloto y en qué tanda entra cada uno (2 o 3 por día).

Qué avisa la app al entrenador de cada cita en su horario:

| Quién hace qué | Aviso al dueño del horario |
|---|---|
| El cliente reserva, cancela o cambia | Sí |
| Otro entrenador registra la cita de un cliente | Sí, con el nombre de quien la registró |
| El mismo entrenador registra en su horario | No |
| Un entrenador cancela la cita de un cliente | No al entrenador; el cliente recibe el suyo |

## 2. Mensaje para el grupo

Mensaje sugerido para los clientes piloto (por privado o en el grupo, según decidan Diego y JP).
Corto a propósito: una sola pantalla de WhatsApp.

> ¡Hola! Estamos probando la app de reservas de Nivel con un grupo pequeño y te elegimos.
>
> 1. Entra a **nivel-ui.vercel.app** y toca **Continuar con Google** (no necesitas crear contraseña).
> 2. Elige el día, la hora y la zona, y confirma. Listo.
> 3. La próxima vez, tu hora de siempre aparece arriba: reservas en un toque.
>
> Si prefieres, puedes seguir avisando por aquí como siempre; solo avisa por un lado, no por los dos.
> Cualquier duda, nos escribes.

Ajustes posibles antes de enviarlo:

- Si ya hay un dominio propio, reemplazar `nivel-ui.vercel.app`.
- En iPhone, sumar: "Para tenerla como app: Compartir → Agregar a inicio".
- Si la regla de convivencia cambia (sección 4 de `docs/adopcion-piloto.md`), ajustar la última línea.

## 3. Después de publicar

- Anotar fecha y hora del envío y quién lo recibió (tabla de 3.4 en `docs/adopcion-piloto.md`).
- Revisar al día siguiente quién entró y quién reservó; a quien no entró, preguntarle en persona qué
  le frenó (es la medición de "primera reserva sin ayuda").
