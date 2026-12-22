# Panel de estadísticas y notificaciones de pedidos

## 1. Aplicar la migración de base de datos

En Supabase abrí **SQL Editor**, pegá el contenido de `database/migracion-panel-admin.sql` y ejecutalo una sola vez. Esto crea la tabla donde se guardan los dispositivos que aceptan notificaciones.

## 2. Generar las claves VAPID

Desde una terminal, dentro de la carpeta `node.js`, ejecutá:

```bash
npm install
npx web-push generate-vapid-keys
```

El comando devuelve una clave pública y una privada. No compartas la clave privada ni la publiques en el repositorio.

## 3. Configurar Vercel

En **Vercel → Project → Settings → Environment Variables**, agregá estas variables para Production (y Preview si corresponde):

- `VAPID_PUBLIC_KEY`: la clave pública generada.
- `VAPID_PRIVATE_KEY`: la clave privada generada.
- `VAPID_SUBJECT`: `mailto:tu-correo@ejemplo.com` (reemplazalo por un correo tuyo).

Guardá los cambios y hacé un nuevo deploy. No pongas las claves dentro del código ni en archivos públicos.

## 4. Activar las notificaciones en el celular

1. Abrí `https://elpibedeloscalcos.vercel.app/admin.html` en el celular e iniciá sesión como administrador.
2. En la pestaña **Pedidos**, tocá **Activar notificaciones en este celular** y aceptá el permiso del navegador.
3. En Android, Chrome puede recibir notificaciones con el sitio instalado o desde el navegador. En iPhone, agregá primero la web a la pantalla de inicio desde Safari, abrí la app instalada y activá las notificaciones desde ahí (iOS/iPadOS 16.4 o posterior).

Cada dispositivo debe activar el permiso por separado. Si cambiás de navegador o celular, repetí el proceso. Al tocar la notificación, se abrirá la administración directamente en el pedido nuevo.

## 5. Estadísticas y pedidos

La pestaña **Estadísticas** muestra pedidos totales por estado, facturación de pedidos confirmados y entregados, ticket promedio, ventas mensuales de los últimos seis meses y los cinco productos más vendidos. Los pedidos cancelados no suman a la facturación. El detalle de cada pedido muestra la foto actual del producto si el producto todavía existe en el catálogo.

La eliminación de un pedido requiere confirmación y elimina también sus renglones de detalle. Es una acción irreversible. Los datos de estadísticas se calculan a partir de los pedidos que sigan guardados; al eliminar uno, deja de contarse.
