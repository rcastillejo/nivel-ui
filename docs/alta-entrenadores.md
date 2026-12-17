# Alta de entrenadores

El alta de un entrenador es un **paso manual de un administrador** (decisión del cliente, hito 7 del QA de
lanzamiento). La app no tiene pantalla para esto a propósito: el rol de entrenador da acceso a las agendas de los
clientes, y desde el cambio `20261228000000_user_profiles_role_guard` ninguna cuenta con sesión puede cambiar su
propio rol.

## Por qué hacen falta dos pasos

- `public.trainers.user_id` es obligatorio y apunta a `auth.users`: la fila de entrenador solo se puede crear
  **después** de que la persona exista como usuaria.
- Al registrarse, el perfil recibe el rol `trainer` solo si ya había una fila activa en `public.trainers` con el
  mismo correo. En un alta nueva eso no ocurre, así que la persona entra primero como **cliente** y el
  administrador la convierte.

## Procedimiento (producción)

Necesitas acceso al **SQL Editor** del proyecto de Supabase (rol de administrador del proyecto).

1. **La persona entra una vez** a la app con su correo (Google o correo y contraseña). Queda como cliente. El
   correo tiene que estar confirmado: Google lo confirma al entrar; si la creas tú en *Authentication → Add user*,
   marca *Auto Confirm User*.
2. **Comprueba que existe** (cambia el correo):

   ```sql
   select id, email, email_confirmed_at
   from auth.users
   where lower(email) = lower('entrenador@ejemplo.com');
   ```

   Si no devuelve filas, la persona todavía no entró: vuelve al paso 1.
3. **Da de alta al entrenador y súbele el rol** (una sola sentencia; correrla otra vez no duplica nada):

   ```sql
   with usuario as (
     select id, email,
            coalesce(nullif(raw_user_meta_data->>'full_name', ''), split_part(email, '@', 1)) as nombre
     from auth.users
     where lower(email) = lower('entrenador@ejemplo.com') and email_confirmed_at is not null
     order by created_at
     limit 1
   ), entrenador as (
     insert into public.trainers (user_id, name, email)
     select u.id, u.nombre, u.email from usuario u
     where not exists (select 1 from public.trainers t where t.user_id = u.id)
     returning id
   )
   update public.user_profiles p set role = 'trainer'
   from usuario u
   where p.id = u.id and p.role is distinct from 'trainer';
   ```

   Es la misma lógica de `scripts/staging-entrenador.sh`, que hace esto en staging.
4. **Verifica**:

   ```sql
   select t.id, t.name, t.email, t.is_active, p.role
   from public.trainers t
   join public.user_profiles p on p.id = t.user_id
   where lower(t.email) = lower('entrenador@ejemplo.com');
   ```

   Debe aparecer una fila con `is_active = true` y `role = 'trainer'`.
5. Pídele que **cierre sesión y vuelva a entrar**: verá el panel de entrenador y podrá registrar su horario.

## Dar de baja a un entrenador

```sql
update public.trainers set is_active = false where lower(email) = lower('entrenador@ejemplo.com');
update public.user_profiles p set role = 'client'
from public.trainers t
where t.user_id = p.id and lower(t.email) = lower('entrenador@ejemplo.com');
```

Las citas ya reservadas con esa persona **no se borran**; revísalas antes y avisa a los clientes afectados.

## Errores frecuentes

| Síntoma | Causa | Qué hacer |
|---|---|---|
| El paso 3 no cambia nada | La persona no ha entrado nunca o su correo no está confirmado | Repite desde el paso 1 |
| Entra pero sigue viendo la vista de cliente | Sesión anterior abierta | Cerrar sesión y volver a entrar |
| El entrenador no aparece al reservar | Sin horario registrado o `is_active = false` | Que registre su horario; revisa el paso 4 |
