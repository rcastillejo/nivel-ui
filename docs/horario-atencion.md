# Horario de atención del gimnasio

El horario semanal de atención decide qué días se pueden reservar, qué horas se ofrecen a los
clientes y qué horas puede marcar un entrenador como disponibles. Lo cambia un **administrador del
gimnasio** desde el panel del entrenador, en la pestaña **Horario del gimnasio**.

PRD: `.claude/prds/horario-atencion-gym.prd.md`.

## Qué puede hacer el administrador

1. Ver el horario que rige hoy y los cambios ya programados.
2. Armar un horario nuevo: para cada día, si abre, la hora de apertura y la del último inicio
   (la última sesión que se puede reservar). Las horas van en punto o y media.
3. Elegir desde qué fecha rige (hoy o una fecha futura). Hasta esa fecha sigue el horario anterior.
   Guardar otra vez con la misma fecha reemplaza ese cambio.
4. Antes de guardar, ver cuántas reservas confirmadas quedan fuera del horario nuevo. **No se
   cancelan**: el gimnasio avisa a esos clientes y las mueve si hace falta.
5. Ver el historial: cuándo se hizo cada cambio, quién lo hizo y desde cuándo rige.

La base vuelve a validar todo (fecha, días, horas) y solo deja guardar a quien es administrador,
aunque alguien llame a la base sin pasar por la app.

## Dar o quitar el permiso de administrador

El permiso no depende del rol de la cuenta: un entrenador o cualquier otra cuenta puede ser
administrador. Se da a mano en el **SQL Editor** de Supabase del proyecto de producción. La persona
tiene que haber iniciado sesión en la app al menos una vez, para que exista su cuenta.

Dar el permiso (por correo, por ejemplo a Diego y a Jean Pierre):

```sql
INSERT INTO public.gym_admins (user_id)
SELECT id FROM auth.users
WHERE lower(email) IN (lower('correo-de-diego@ejemplo.com'), lower('correo-de-jp@ejemplo.com'))
ON CONFLICT (user_id) DO NOTHING
RETURNING user_id;
```

Si `RETURNING` no devuelve una fila por persona, ese correo no tiene cuenta todavía.

La cuenta ricardo@nivel.gym recibe el permiso con la migración `20261225000000_gym_admin_ricardo.sql`
(no hace nada si la cuenta no existe al desplegar; en ese caso, usar el SQL de arriba).

Ver quién es administrador:

```sql
SELECT a.user_id, u.email, a.created_at
FROM public.gym_admins a
JOIN auth.users u ON u.id = a.user_id
ORDER BY a.created_at;
```

Quitar el permiso:

```sql
DELETE FROM public.gym_admins
WHERE user_id = (SELECT id FROM auth.users WHERE lower(email) = lower('correo@ejemplo.com'));
```

La pestaña aparece o desaparece la próxima vez que esa persona abre el panel.

## Límites conocidos

- La grilla de disponibilidad del entrenador usa el horario que rige **hoy**. Si un día abre recién
  desde una fecha futura (por ejemplo, el domingo), el entrenador podrá marcarlo cuando ese horario
  empiece a regir.
- Al guardar la disponibilidad, las horas que un horario futuro cierra se guardan como no
  disponibles en esas fechas.
- El historial no se puede borrar desde la app.

## Preguntas abiertas para el gimnasio

Las decisiones que se tomaron con supuestos están en el PRD (sección de preguntas abiertas):
horario real de cada día, qué hacer con reservas que quedan fuera, feriados, desde cuándo rige el
primer cambio, si el cierre es la última hora de inicio o la de salida, intervalo de 30 o 60 minutos
y el límite de reservas a 2 meses.
