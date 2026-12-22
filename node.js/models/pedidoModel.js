const crypto = require('crypto');

const db = require('../config/db');

async function crearPedido({ usuarioId, clienteNombre, apellido, domicilio, localidad, telefono, productos }) {
    const campos = {
        clienteNombre: String(clienteNombre || '').trim(),
        apellido: String(apellido || '').trim(),
        domicilio: String(domicilio || '').trim(),
        localidad: String(localidad || '').trim(),
        telefono: String(telefono || '').trim()
    };
    if (Object.values(campos).some(valor => !valor)) {
        const error = new Error('Faltan datos del cliente para registrar el pedido.');
        error.status = 400;
        throw error;
    }
    const tokenPublico = crypto.randomBytes(32).toString('base64url');
    const conexion = await db.getConnection();

    try {
        await conexion.beginTransaction();

        let total = 0;
        const detalles = [];
        const cantidades = new Map();

        // Consolidar productos repetidos para evitar duplicados.
        for (const item of productos) {
            const productoId = Number(item.productoId);
            const cantidad = Number(item.cantidad);

            if (
                !Number.isSafeInteger(productoId) || productoId < 1 ||
                !Number.isSafeInteger(cantidad) || cantidad < 1 || cantidad > 100
            ) {
                throw new Error('Producto o cantidad inválidos.');
            }

            const acumulada = (cantidades.get(productoId) || 0) + cantidad;

            if (acumulada > 100) {
                throw new Error('La cantidad solicitada es demasiado grande.');
            }

            cantidades.set(productoId, acumulada);
        }

        // Verificar que los productos existan y guardar el precio vigente.
        for (const [productoId, cantidad] of cantidades) {
            const [filas] = await conexion.query(
                `SELECT id, nombre, precio
                 FROM productos
                 WHERE id = ?`,
                [productoId]
            );

            if (!filas.length) {
                throw new Error('Uno de los productos no existe.');
            }

            const producto = filas[0];
            const precio = Number(producto.precio);

            if (!Number.isFinite(precio) || precio < 0) {
                throw new Error('El precio de un producto no es válido.');
            }

            const subtotal = Math.round(precio * cantidad * 100) / 100;
            total += subtotal;

            detalles.push({
                productoId: producto.id,
                nombre: producto.nombre,
                cantidad,
                precio,
                subtotal
            });
        }

        total = Math.round(total * 100) / 100;

        const [resultado] = await conexion.query(
            `INSERT INTO pedidos
             (cliente_auth_id, cliente_nombre, apellido, domicilio, localidad, telefono, total, estado, stock_descontado, token_publico)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente', FALSE, ?)`,
            [
                usuarioId,
                campos.clienteNombre,
                campos.apellido,
                campos.domicilio,
                campos.localidad,
                campos.telefono,
                total,
                tokenPublico
            ]
        );

        for (const detalle of detalles) {
            await conexion.query(
                `INSERT INTO detalle_pedido
                 (pedido_id, producto_id, nombre_producto,
                  cantidad, precio_unitario, subtotal)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    resultado.insertId,
                    detalle.productoId,
                    detalle.nombre,
                    detalle.cantidad,
                    detalle.precio,
                    detalle.subtotal
                ]
            );
        }

        await conexion.commit();

        return {
            id: resultado.insertId,
            total,
            estado: 'pendiente',
            token_publico: tokenPublico
        };
    } catch (error) {
        await conexion.rollback();
        throw error;
    } finally {
        conexion.release();
    }
}

async function obtenerPedidosPorUsuario(usuarioId) {
    const [pedidos] = await db.query(
        `SELECT id, cliente_nombre, apellido, domicilio, localidad, telefono, total, estado, fecha
         FROM pedidos
         WHERE cliente_auth_id = ?
         ORDER BY fecha DESC, id DESC`,
        [usuarioId]
    );

    for (const pedido of pedidos) {
        const [detalles] = await db.query(
            `SELECT dp.nombre_producto, dp.cantidad, dp.precio_unitario, dp.subtotal,
                    p.imagen
             FROM detalle_pedido dp
             LEFT JOIN productos p ON p.id = dp.producto_id
             WHERE dp.pedido_id = ?
             ORDER BY dp.id ASC`,
            [pedido.id]
        );

        pedido.productos = detalles;
    }

    return pedidos;
}

// Consulta pública de un pedido mediante un token aleatorio no enumerable.
async function obtenerPedidoCompartido(token) {
    const [pedidos] = await db.query(
        `SELECT id, total, estado, fecha
         FROM pedidos
         WHERE token_publico = ?
         LIMIT 1`,
        [token]
    );
    if (!pedidos.length) return null;

    const pedido = pedidos[0];
    const [productos] = await db.query(
        `SELECT dp.nombre_producto, dp.cantidad, dp.precio_unitario, dp.subtotal,
                p.imagen
         FROM detalle_pedido dp
         LEFT JOIN productos p ON p.id = dp.producto_id
         WHERE dp.pedido_id = ?
         ORDER BY dp.id ASC`,
        [pedido.id]
    );
    pedido.productos = productos;
    return pedido;
}

/* Cambia el estado de un pedido sin administrar existencias. */
async function actualizarEstado(id, nuevoEstado) {
    const conexion = await db.getConnection();

    const transiciones = {
        pendiente: ['confirmado', 'cancelado'],
        confirmado: ['entregado', 'cancelado'],
        entregado: [],
        cancelado: []
    };

    try {
        await conexion.beginTransaction();

        const [filasPedido] = await conexion.query(
            `SELECT id, estado
             FROM pedidos
             WHERE id = ?
             FOR UPDATE`,
            [id]
        );

        if (!filasPedido.length) {
            const error = new Error('No se encontró el pedido.');
            error.status = 404;
            throw error;
        }

        const estadoActual = filasPedido[0].estado;

        if (estadoActual === nuevoEstado) {
            await conexion.commit();
            return { estado: estadoActual, sinCambios: true };
        }

        if (!(transiciones[estadoActual] || []).includes(nuevoEstado)) {
            const error = new Error(
                `No se puede pasar un pedido de "${estadoActual}" a "${nuevoEstado}".`
            );
            error.status = 409;
            throw error;
        }

        await conexion.query(
            `UPDATE pedidos SET estado = ? WHERE id = ?`,
            [nuevoEstado, id]
        );

        await conexion.commit();
        return { estado: nuevoEstado, sinCambios: false };
    } catch (error) {
        await conexion.rollback();
        throw error;
    } finally {
        conexion.release();
    }
}

module.exports = {
    crearPedido,
    obtenerPedidosPorUsuario,
    obtenerPedidoCompartido,
    actualizarEstado
};
