# Lectura de la prueba piloto: ¿publicar, ajustar o volver al chat?

Guía del hito 5 del PRD `.claude/prds/adopcion-app-vs-chat.prd.md` (plan:
`.claude/plans/adopcion-app-vs-chat-hito-5.plan.md`). Se usa al terminar las 4 semanas de la
prueba descrita en `docs/adopcion-piloto.md`, para decidir con datos entre tres caminos:

1. **Publicar a todos**: la app reemplaza al chat como canal de reservas.
2. **Ajustar**: la app se queda con los piloto y se corrige lo que la prueba mostró antes de abrirla.
3. **Volver al chat**: el chat sigue siendo el canal de reservas y la app queda para el entrenador.

> **Estado**: la regla de la sección 3 es una **propuesta**. Las metas del PRD siguen en TBD; Diego y
> JP las fijan en la entrevista inicial (`docs/adopcion-piloto.md` 3.1) y se escriben aquí antes de
> leer los datos, para que el resultado no cambie la meta.

---

## 1. Qué juntar

| Dato | De dónde sale | Quién |
|---|---|---|
| Reservas de los piloto por origen, canceladas y primeras reservas hechas solos, por semana | Función `pilot_weekly_report` (sección 2) | Ricardo |
| Mensajes de asistencia en el grupo por semana | Conteo del chat (`docs/adopcion-piloto.md` 3.4) | Ricardo o Diego |
| Tiempo y toques de la app frente al mensaje, en la repetición | Observación de los clientes (3.2) | Observador |
| Tiempo de Diego y JP en registrar una asistencia avisada por chat | Observación de los entrenadores (3.3) | Observador |
| Minutos semanales de Diego y JP confirmando y contando aforo, antes y después | Entrevista (3.1 y 3.3) | Ricardo |

## 2. Los números de la app

En Supabase, **SQL Editor**, con el proyecto de producción, se corre esta consulta cambiando los
correos de los piloto y el lunes en que empezó la prueba:

```sql
select *
from public.pilot_weekly_report(
  array['cliente1@…', 'cliente2@…'],  -- correos de los piloto, como figuran en la app
  date '2027-01-04',                   -- lunes de la semana 1
  4                                    -- semanas (1 a 12)
);
```

Devuelve una fila por semana, de lunes a lunes, por la fecha en que se creó la reserva:

| Columna | Qué cuenta |
|---|---|
| `week`, `week_start` | Número de semana y su lunes |
| `booked_by_client` | Reservas vigentes que hizo el propio piloto en la app |
| `registered_by_trainer` | Reservas vigentes que registró Diego o JP (por ejemplo, desde un aviso del chat) |
| `cancelled` | Reservas creadas esa semana que hoy están canceladas |
| `first_self_booked` | Piloto cuya primera reserva en la app cae en esa semana y la hicieron solos |

Antes de leerla, conviene correrla con un solo correo a la vez: si un piloto no devuelve nada en
ninguna semana, revisar que el correo esté bien escrito (no distingue mayúsculas). Las reservas
anteriores al registro rápido del entrenador (hito 2b) no guardan quién las hizo y cuentan como
hechas por el cliente; por eso la prueba empieza después.

Con la tabla de la función y el conteo del chat se llena la tabla de `docs/adopcion-piloto.md` 3.4.
El porcentaje de adopción de cada semana es
`booked_by_client / (booked_by_client + registered_by_trainer)`.

## 3. Regla de decisión (propuesta)

Se mira la **semana 4** (la de hábito, no la de novedad) y la **repetición** de la observación.

| Camino | Se elige si… |
|---|---|
| **Publicar a todos** | La app no es más lenta ni tiene más toques que el mensaje en la repetición; el % de reservas hechas por el cliente alcanza la meta de Diego y JP; los mensajes de asistencia en el grupo bajaron frente a la línea base; y Diego y JP dicen dedicar menos tiempo que antes a confirmar y contar. |
| **Ajustar** | La mayoría de los piloto reservan solos, pero algo no cumple: la app es más lenta o tiene más toques que el mensaje, el entrenador sigue registrando buena parte de las reservas, o Diego y JP no ahorran tiempo. Se anota la fricción observada que lo explica y se corrige antes de abrir a todos. |
| **Volver al chat** | Pocos piloto reservan solos en la semana 4 (casi todo lo registra el entrenador o sigue por el chat), o Diego y JP dedican más tiempo que antes, sin una fricción concreta que corregir. |

Metas acordadas con Diego y JP (se llenan antes de leer los datos):

| Meta | Valor | Fecha en que se acordó |
|---|---|---|
| % de reservas hechas por el cliente en la semana 4 | | |
| Baja de mensajes de asistencia en el grupo frente a la línea base | | |
| Piloto que completan la primera reserva solos | | |

## 4. Acta de la decisión

| Fecha | Camino elegido | Datos que lo sostienen | Ajustes a hacer (si se ajusta) | Quiénes decidieron |
|---|---|---|---|---|
| | | | | |

Si el camino es **publicar a todos**, el paso siguiente es repetir el lanzamiento de
`docs/lanzamiento-grupo.md` con el resto de los clientes. Si es **ajustar**, cada ajuste se trata
como un hito nuevo del PRD y la lectura se repite con los mismos piloto.
