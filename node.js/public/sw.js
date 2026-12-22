self.addEventListener('push', event => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (_) {}
    event.waitUntil(self.registration.showNotification(data.title || 'Nuevo pedido', {
        body: data.body || 'Entró una nueva compra en El Pibe de los Calcos.',
        data: { url: data.url || '/admin.html' },
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `nuevo-pedido-${Date.now()}`, 
        renotify: true
    }));
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    const destino = new URL(event.notification.data?.url || '/admin.html', self.location.origin).href;
    event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ventanas => {
        for (const ventana of ventanas) { if (ventana.url.startsWith(self.location.origin)) return ventana.focus().then(() => ventana.navigate(destino)); }
        return clients.openWindow(destino);
    }));
});
