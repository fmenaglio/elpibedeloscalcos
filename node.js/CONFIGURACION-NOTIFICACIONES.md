# Notificaciones de nuevos pedidos – El Pibe de los Calcos

El proyecto incluye notificaciones push para avisar al administrador cuando se registra una compra. Cada equipo (computadora, Android o iPhone) debe suscribirse una sola vez desde su propio navegador.

## 1. Crear la tabla de suscripciones en Supabase

1. Entrá a tu proyecto de Supabase.
2. Abrí **SQL Editor** → **New query**.
3. Pegá el contenido de `database/migracion-panel-admin.sql`.
4. Tocá **Run**. Se crea `admin_push_subscriptions`, donde se guardan las suscripciones de los dispositivos que aceptan recibir avisos.

Ejecutalo una sola vez. Si la tabla ya existe, el `CREATE TABLE IF NOT EXISTS` no la duplica.

## 2. Generar las claves VAPID en tu computadora

Las claves identifican al servidor que envía las notificaciones. La privada es secreta: no la subas a GitHub ni la compartas por WhatsApp o chat.

1. Abrí la carpeta del proyecto en Visual Studio Code.
2. Abrí una terminal en la carpeta `node.js` (la misma donde está `package.json`).
3. Ejecutá:

```powershell
npm install
npx web-push generate-vapid-keys
```

4. El comando muestra `Public Key` y `Private Key`. Copialas temporalmente en un lugar privado. No las pegues en archivos de `public/` ni en el código.

Si Windows pregunta si permite ejecutar `npx`, aceptá desde la terminal integrada de VS Code. Si aparece un error de política de PowerShell, usá la terminal **Command Prompt (cmd)** de VS Code y repetí los comandos.

## 3. Cargar las variables en Vercel

1. Entrá a Vercel y abrí el proyecto que publica `elpibedeloscalcos.vercel.app`.
2. Entrá a **Settings → Environment Variables**.
3. Creá estas tres variables para **Production**:

| Nombre | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | La Public Key generada |
| `VAPID_PRIVATE_KEY` | La Private Key generada (secreta) |
| `VAPID_SUBJECT` | `mailto:TU_CORREO_REAL` (reemplazalo por tu correo) |

4. Guardá las variables.
5. Andá a **Deployments** y hacé **Redeploy** del último despliegue para que la aplicación tome las variables nuevas.

No pongas estas variables en GitHub, en `admin.html`, ni en `sw.js`.

## 4. Activar en la computadora

1. Abrí `https://elpibedeloscalcos.vercel.app/admin.html` en Chrome o Edge.
2. Iniciá sesión con la cuenta administradora.
3. Entrá en la pestaña **Notificaciones**.
4. Tocá **Activar notificaciones en este dispositivo**.
5. Cuando el navegador pregunte, elegí **Permitir**.
6. El panel debe mostrar **¡Notificaciones activadas!** y aparecerá una notificación de prueba.

## 5. Activar en Android (recomendado)

1. Abrí Chrome en el celular y entrá a `https://elpibedeloscalcos.vercel.app/admin.html`.
2. Iniciá sesión como administrador.
3. Entrá a **Notificaciones** y tocá **Activar notificaciones en este dispositivo**.
4. Elegí **Permitir** cuando Android/Chrome lo pregunte.
5. Comprobá que el panel diga **¡Notificaciones activadas!**.

Podés instalar la administración en la pantalla de inicio desde el menú de Chrome → **Agregar a pantalla principal**. No es obligatorio en Android para las notificaciones de Chrome, pero facilita abrir el panel.

## 6. Activar en iPhone

Las notificaciones web en iPhone requieren iOS/iPadOS 16.4 o posterior y que la web esté agregada a la pantalla de inicio.

1. Abrí **Safari** (no una pestaña interna de Instagram/WhatsApp) y entrá a `https://elpibedeloscalcos.vercel.app/admin.html`.
2. Iniciá sesión como administrador.
3. Tocá **Compartir** → **Agregar a pantalla de inicio**. Si aparece, activá **Abrir como app web** y agregala.
4. Cerrá Safari y abrí El Pibe de los Calcos desde el nuevo ícono de la pantalla de inicio.
5. Entrá a **Notificaciones** → **Activar notificaciones en este dispositivo**.
6. Aceptá **Permitir**.

Si no aparece el pedido de permiso, comprobá que abriste la app desde el ícono de inicio y que iOS está actualizado.

## 7. Probar que llega un pedido

1. Dejá activadas las notificaciones en cada dispositivo.
2. Creá un pedido de prueba desde otra cuenta de cliente.
3. Debería llegar un aviso con el número de pedido, nombre del cliente e importe.
4. Al tocarlo, se abre la administración en ese pedido.

El servidor envía los avisos a todos los dispositivos administradores que se hayan suscripto. La computadora y el celular se registran por separado.

## Solución de problemas

- **Falta configurar VAPID:** revisá que las tres variables estén en Vercel y que hayas hecho Redeploy después de guardarlas.
- **No se concedió permiso:** habilitá las notificaciones del sitio desde los ajustes del navegador o del sistema operativo. Si el permiso quedó bloqueado, el botón no puede cambiarlo por sí solo.
- **No aparece la pestaña Notificaciones:** iniciá sesión con la cuenta administradora y actualizá la página desplegada.
- **No llega el aviso:** confirmá que ejecutaste `database/migracion-panel-admin.sql`, que el despliegue usa las variables correctas y que el dispositivo sigue suscripto.
- **iPhone:** debe ser Safari, iOS/iPadOS 16.4 o posterior y la web debe abrirse desde el ícono agregado a la pantalla de inicio.

Las notificaciones dependen de que el dispositivo tenga conexión, que el sistema no haya bloqueado el navegador y que el permiso siga concedido.
