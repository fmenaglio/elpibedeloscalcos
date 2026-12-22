const db = require('../config/db');
const webpush = require('web-push');

function configurarWebPush() {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
        throw new Error('Faltan VAPID_PUBLIC_KEY o VAPID_PRIVATE_KEY en las variables de entorno.');
    }
    webpush.setVapidDetails(
        VAPID_SUBJECT || 'mailto:contacto@elpibedeloscalcos.com',
        VAPID_PUBLIC_KEY,
        VAPID_PRIVATE_KEY
    );
}

async function enviarAAdministradores(payload) {
    configurarWebPush();
    const [filas] = await db.query('SELECT endpoint, subscription FROM admin_push_subscriptions');
    if (!filas.length) return { registrados: 0, enviados: 0, fallidos: 0 };

    let enviados = 0;
    let fallidos = 0;
    await Promise.all(filas.map(async fila => {
        try {
            const suscripcion = typeof fila.subscription === 'string'
                ? JSON.parse(fila.subscription)
                : fila.subscription;
            await webpush.sendNotification(suscripcion, JSON.stringify(payload));
            enviados += 1;
        } catch (error) {
            fallidos += 1;
            if (error.statusCode === 404 || error.statusCode === 410) {
                await db.query('DELETE FROM admin_push_subscriptions WHERE endpoint = ?', [fila.endpoint]);
            } else {
                console.error('No se pudo enviar push al dispositivo:', error.statusCode || '', error.message);
            }
        }
    }));
    return { registrados: filas.length, enviados, fallidos };
}

async function notificarNuevoPedido(pedido) {
    return enviarAAdministradores({
        title: `¡Nuevo pedido #${pedido.id}!`,
        body: `${pedido.clienteNombre || 'Nuevo cliente'} · $${Number(pedido.total).toLocaleString('es-AR')}`,
        url: `/admin.html?pedido=${encodeURIComponent(pedido.id)}`
    });
}

async function notificarPrueba() {
    return enviarAAdministradores({
        title: 'El Pibe de los Calcos',
        body: '¡La prueba de notificaciones llegó correctamente a este dispositivo!',
        url: '/admin.html'
    });
}

module.exports = { notificarNuevoPedido, notificarPrueba };
