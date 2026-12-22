const db = require('../config/db');
const webpush = require('web-push');

async function notificarNuevoPedido(pedido) {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;
    webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:contacto@elpibedeloscalcos.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const [filas] = await db.query('SELECT endpoint, subscription FROM admin_push_subscriptions');
    const payload = JSON.stringify({
        title: `¡Nuevo pedido #${pedido.id}!`,
        body: `${pedido.clienteNombre || 'Nuevo cliente'} · $${Number(pedido.total).toLocaleString('es-AR')}`,
        url: `/admin.html?pedido=${encodeURIComponent(pedido.id)}`
    });
    await Promise.all(filas.map(async fila => {
        try { await webpush.sendNotification(typeof fila.subscription === 'string' ? JSON.parse(fila.subscription) : fila.subscription, payload); }
        catch (error) {
            if (error.statusCode === 404 || error.statusCode === 410) {
                await db.query('DELETE FROM admin_push_subscriptions WHERE endpoint = ?', [fila.endpoint]);
            } else console.error('No se pudo enviar push:', error.message);
        }
    }));
}
module.exports = { notificarNuevoPedido };
