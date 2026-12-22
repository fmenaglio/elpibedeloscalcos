
const express = require('express');
const router = express.Router();

const Producto = require('../models/productoModel');
const Categoria = require('../models/categoriaModel');
const Pedido = require('../models/pedidoModel');
const db = require('../config/db');
const { soloAdmin } = require('../middlewares/authMiddleware');
const { supabaseAdmin } = require('../config/supabase');
const crypto = require('crypto');
const webpush = require('web-push');
const { notificarPrueba } = require('../services/pushNotifications');

function configurarWebPush() {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
    webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:contacto@elpibedeloscalcos.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    return true;
}

const estadosPermitidos = [
    'pendiente',
    'confirmado',
    'entregado',
    'cancelado'
];


router.use(soloAdmin);

// ---------------- CLIENTES ----------------
// Se combinan perfiles con usuarios de Supabase Auth para mostrar también el email.
router.get('/clientes', async (req, res) => {
    try {
        const usuarios = [];
        let pagina = 1;
        const porPagina = 1000;
        while (true) {
            const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: pagina, perPage: porPagina });
            if (error) throw error;
            const lote = data?.users || [];
            usuarios.push(...lote);
            if (lote.length < porPagina) break;
            pagina += 1;
        }

        const clientesAuth = usuarios.filter(u => u.email);
        const perfiles = [];
        for (let i = 0; i < clientesAuth.length; i += 200) {
            const ids = clientesAuth.slice(i, i + 200).map(u => u.id);
            if (!ids.length) continue;
            const { data, error } = await supabaseAdmin.from('profiles')
                .select('id, nombre, apellido, domicilio, localidad, telefono, rol')
                .in('id', ids);
            if (error) throw error;
            perfiles.push(...(data || []));
        }

        const porId = new Map(perfiles.map(p => [p.id, p]));
        const resultado = clientesAuth
            .map(u => {
                const perfil = porId.get(u.id);
                if (!perfil || perfil.rol === 'admin') return null;
                return {
                    id: u.id,
                    email: u.email || '',
                    nombre: perfil.nombre || '',
                    apellido: perfil.apellido || '',
                    domicilio: perfil.domicilio || '',
                    localidad: perfil.localidad || '',
                    telefono: perfil.telefono || '',
                    creado: u.created_at || null,
                    ultimo_acceso: u.last_sign_in_at || null
                };
            })
            .filter(Boolean)
            .sort((a, b) => String(b.creado || '').localeCompare(String(a.creado || '')));

        res.json({ clientes: resultado });
    } catch (error) {
        console.error('Error al listar clientes:', error.message);
        res.status(500).json({ mensaje: 'No se pudieron cargar los clientes.' });
    }
});

router.delete('/clientes/:id', async (req, res) => {
    try {
        const id = String(req.params.id || '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
            return res.status(400).json({ mensaje: 'El identificador del cliente no es válido.' });
        }
        if (id === req.session.usuario.id) {
            return res.status(400).json({ mensaje: 'No podés eliminar tu propia cuenta administradora.' });
        }

        const { data: perfil, error: perfilConsultaError } = await supabaseAdmin
            .from('profiles').select('id, rol').eq('id', id).maybeSingle();
        if (perfilConsultaError) throw perfilConsultaError;
        if (!perfil || perfil.rol === 'admin') {
            return res.status(404).json({ mensaje: 'No se encontró un cliente para eliminar.' });
        }

        const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(id);
        if (authError) throw authError;
        // Limpieza explícita por si el esquema no tiene ON DELETE CASCADE.
        const { error: borrarPerfilError } = await supabaseAdmin.from('profiles').delete().eq('id', id);
        if (borrarPerfilError) console.error('No se pudo limpiar perfil tras eliminar Auth:', borrarPerfilError.message);

        res.json({ mensaje: 'Cliente eliminado correctamente. Los pedidos históricos se conservan.' });
    } catch (error) {
        console.error('Error al eliminar cliente:', error.message);
        res.status(500).json({ mensaje: 'No se pudo eliminar el cliente. Revisá la configuración de Supabase.' });
    }
});

// ---------------- NOTIFICACIONES PUSH ----------------
router.get('/notificaciones/clave-publica', (req, res) => {
    if (!process.env.VAPID_PUBLIC_KEY) return res.status(503).json({ mensaje: 'Falta configurar VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en Vercel.' });
    res.json({ clavePublica: process.env.VAPID_PUBLIC_KEY });
});

router.post('/notificaciones/prueba', async (req, res) => {
    try {
        const resultado = await notificarPrueba();
        if (resultado.registrados === 0) {
            return res.status(409).json({ mensaje: 'Todavía no hay dispositivos registrados. Activá las notificaciones primero.' });
        }
        if (resultado.enviados === 0) {
            return res.status(502).json({ mensaje: 'El servidor intentó enviar la prueba, pero ningún dispositivo la aceptó. Revisá las claves VAPID y volvé a activar la suscripción.' });
        }
        res.json({ mensaje: `Prueba enviada a ${resultado.enviados} de ${resultado.registrados} dispositivo(s).`, resultado });
    } catch (error) {
        console.error('Error al enviar prueba push:', error.message);
        res.status(500).json({ mensaje: 'No se pudo enviar la prueba. Revisá las variables VAPID y la conexión con la base de datos.' });
    }
});

router.post('/notificaciones/suscripcion', async (req, res) => {
    try {
        if (!configurarWebPush()) return res.status(503).json({ mensaje: 'Configurá las claves VAPID en las variables de entorno de Vercel.' });
        const suscripcion = req.body?.suscripcion;
        if (!suscripcion?.endpoint || !suscripcion?.keys?.p256dh || !suscripcion?.keys?.auth) {
            return res.status(400).json({ mensaje: 'La suscripción del dispositivo no es válida.' });
        }
        await db.query(`INSERT INTO admin_push_subscriptions (endpoint, subscription, updated_at)
            VALUES (?, ?::jsonb, NOW())
            ON CONFLICT (endpoint) DO UPDATE SET subscription = EXCLUDED.subscription, updated_at = NOW()`,
            [suscripcion.endpoint, JSON.stringify(suscripcion)]);
        res.status(201).json({ mensaje: 'Este dispositivo recibirá avisos de nuevos pedidos.' });
    } catch (error) {
        console.error('Error al guardar suscripción push:', error.message);
        res.status(500).json({ mensaje: 'No se pudo activar la notificación en este dispositivo.' });
    }
});

// Subida segura de fotografías de productos a Supabase Storage.
router.post('/imagenes', async (req, res) => {
    try {
        const { tipo, contenido, nombre } = req.body || {};
        const tiposPermitidos = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' };
        if (!tiposPermitidos[tipo] || typeof contenido !== 'string' || !contenido) {
            return res.status(400).json({ mensaje:'Seleccioná una imagen JPG, PNG o WEBP válida.' });
        }
        const buffer = Buffer.from(contenido, 'base64');
        if (!buffer.length || buffer.length > 3 * 1024 * 1024) {
            return res.status(400).json({ mensaje:'La imagen está vacía o supera el límite de 3 MB.' });
        }
        // Verificación básica de firma para no confiar únicamente en el MIME del navegador.
        const firmas = { 'image/jpeg':buffer[0] === 0xff && buffer[1] === 0xd8, 'image/png':buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])), 'image/webp':buffer.toString('ascii',8,12) === 'WEBP' };
        if (!firmas[tipo]) return res.status(400).json({ mensaje:'El contenido del archivo no coincide con el formato declarado.' });

        const extension = tiposPermitidos[tipo];
        const nombreSeguro = `${crypto.randomUUID()}.${extension}`;
        const { error } = await supabaseAdmin.storage.from('productos').upload(nombreSeguro, buffer, { contentType:tipo, cacheControl:'3600', upsert:false });
        if (error) {
            console.error('Error al subir imagen a Supabase Storage:', error.message);
            return res.status(500).json({ mensaje:'No se pudo subir la imagen. Verificá que exista el bucket público "productos" en Supabase Storage.' });
        }
        const { data } = supabaseAdmin.storage.from('productos').getPublicUrl(nombreSeguro);
        res.status(201).json({ mensaje:'Imagen subida correctamente.', url:data.publicUrl, nombre:nombre || nombreSeguro });
    } catch (error) {
        console.error('Error al procesar imagen:', error.message);
        res.status(500).json({ mensaje:'No se pudo procesar la imagen.' });
    }
});

async function validarCategoria(categoriaId) {
    if (categoriaId === null) return true;
    if (!Number.isSafeInteger(categoriaId) || categoriaId < 1) return false;

    const [filas] = await db.query(
        'SELECT id FROM categorias WHERE id = ? LIMIT 1',
        [categoriaId]
    );
    return filas.length === 1;
}

// ---------------- CATEGORÍAS ----------------

router.get('/categorias', async (req, res) => {
    try {
        res.json(await Categoria.getAll());
    } catch (error) {
        console.error('Error al listar categorías:', error.message);
        res.status(500).json({ mensaje: 'No se pudieron cargar las categorías.' });
    }
});

router.post('/categorias', async (req, res) => {
    try {
        const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
        if (!nombre || nombre.length > 60) {
            return res.status(400).json({ mensaje: 'Ingresá un nombre de categoría de hasta 60 caracteres.' });
        }

        const id = await Categoria.create(nombre);
        res.status(201).json({ mensaje: 'Categoría creada correctamente.', id });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({ mensaje: 'Ya existe una categoría con ese nombre.' });
        }
        console.error('Error al crear categoría:', error.message);
        res.status(500).json({ mensaje: 'No se pudo crear la categoría.' });
    }
});

router.put('/categorias/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
        if (!Number.isSafeInteger(id) || id < 1 || !nombre || nombre.length > 60) {
            return res.status(400).json({ mensaje: 'Revisá el identificador y el nombre de la categoría.' });
        }

        const cantidad = await Categoria.update(id, nombre);
        if (!cantidad) return res.status(404).json({ mensaje: 'No se encontró la categoría.' });
        res.json({ mensaje: 'Categoría actualizada correctamente.' });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({ mensaje: 'Ya existe una categoría con ese nombre.' });
        }
        console.error('Error al editar categoría:', error.message);
        res.status(500).json({ mensaje: 'No se pudo actualizar la categoría.' });
    }
});

router.delete('/categorias/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return res.status(400).json({ mensaje: 'El identificador no es válido.' });
        }

        const cantidad = await Categoria.delete(id);
        if (!cantidad) return res.status(404).json({ mensaje: 'No se encontró la categoría.' });
        res.json({ mensaje: 'Categoría eliminada. Los productos asociados quedaron sin categoría.' });
    } catch (error) {
        console.error('Error al eliminar categoría:', error.message);
        res.status(500).json({ mensaje: 'No se pudo eliminar la categoría.' });
    }
});


// ---------------- PRODUCTOS ----------------

// Listar productos
router.get('/productos', async (req, res) => {
    try {
        const productos = await Producto.getAll();
        res.json(productos);
    } catch (error) {
        console.error(error);
        res.status(500).json({
            mensaje: 'Error al cargar los productos.'
        });
    }
});

// Crear producto
router.post('/productos', async (req, res) => {
    try {
        const { nombre, precio } = req.body;

        if (
            typeof nombre !== 'string' ||
            !nombre.trim() ||
            nombre.trim().length > 100 ||
            req.body.precio === '' ||
            !Number.isFinite(Number(precio)) ||
            Number(precio) < 0
        ) {
            return res.status(400).json({
                mensaje: 'Revisá el nombre y el precio.'
            });
        }

        const descripcion = String(req.body.descripcion || '').trim();
        const imagen = String(req.body.imagen || '').trim();
        const categoria_id = req.body.categoria_id === '' || req.body.categoria_id === undefined || req.body.categoria_id === null
            ? null
            : Number(req.body.categoria_id);

        if (!(await validarCategoria(categoria_id))) {
            return res.status(400).json({ mensaje: 'La categoría seleccionada no existe.' });
        }

        if (descripcion.length > 255 || imagen.length > 255) {
            return res.status(400).json({
                mensaje: 'La descripción o la imagen son demasiado largas.'
            });
        }

        const id = await Producto.create({
            nombre: nombre.trim(),
            descripcion,
            precio: Number(precio),
            imagen,
            categoria_id
        });

        res.status(201).json({
            mensaje: 'Producto creado correctamente.',
            id
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            mensaje: 'No se pudo crear el producto.'
        });
    }
});

// Editar producto
router.put('/productos/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { nombre, precio } = req.body;

        if (
            !Number.isInteger(id) || id < 1 ||
            typeof nombre !== 'string' ||
            !nombre.trim() ||
            nombre.trim().length > 100 ||
            req.body.precio === '' ||
            !Number.isFinite(Number(precio)) ||
            Number(precio) < 0
        ) {
            return res.status(400).json({
                mensaje: 'Revisá el nombre y el precio del producto.'
            });
        }

        const descripcion = String(req.body.descripcion || '').trim();
        const imagen = String(req.body.imagen || '').trim();
        const categoria_id = req.body.categoria_id === '' || req.body.categoria_id === undefined || req.body.categoria_id === null
            ? null
            : Number(req.body.categoria_id);

        if (!(await validarCategoria(categoria_id))) {
            return res.status(400).json({ mensaje: 'La categoría seleccionada no existe.' });
        }

        if (descripcion.length > 255 || imagen.length > 255) {
            return res.status(400).json({
                mensaje: 'La descripción o la imagen son demasiado largas.'
            });
        }

        const cantidad = await Producto.update(id, {
            nombre: nombre.trim(),
            descripcion,
            precio: Number(precio),
            imagen,
            categoria_id
        });

        if (!cantidad) {
            return res.status(404).json({
                mensaje: 'No se encontró el producto.'
            });
        }

        res.json({
            mensaje: 'Producto actualizado correctamente.'
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            mensaje: 'No se pudo actualizar el producto.'
        });
    }
});

// Eliminar producto
router.delete('/productos/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id < 1) {
            return res.status(400).json({
                mensaje: 'El identificador no es válido.'
            });
        }

        const cantidad = await Producto.delete(id);

        if (!cantidad) {
            return res.status(404).json({
                mensaje: 'No se encontró el producto.'
            });
        }

        res.json({
            mensaje: 'Producto eliminado correctamente.'
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            mensaje: 'No se pudo eliminar el producto.'
        });
    }
});

// ---------------- PEDIDOS ----------------

// Generar o recuperar el enlace privado de lectura de un pedido.
router.get('/pedidos/:id/enlace-publico', async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return res.status(400).json({ mensaje: 'El número de pedido no es válido.' });
        }
        const tokenNuevo = crypto.randomBytes(32).toString('base64url');
        const [resultado] = await db.query(
            `UPDATE pedidos SET token_publico = COALESCE(token_publico, ?)
             WHERE id = ? RETURNING token_publico`,
            [tokenNuevo, id]
        );
        const fila = resultado.rows?.[0];
        if (!fila) return res.status(404).json({ mensaje: 'No se encontró el pedido.' });
        return res.json({ token: fila.token_publico });
    } catch (error) {
        console.error('Error al generar enlace de pedido:', error.message);
        return res.status(500).json({ mensaje: 'No se pudo generar el enlace. Verificá que ejecutaste la migración de enlaces públicos.' });
    }
});

// Listar todos los pedidos
router.get('/pedidos', async (req, res) => {
    try {
        const [pedidos] = await db.query(
            `SELECT id, cliente_nombre, apellido, dni, domicilio, localidad, telefono, total, estado, fecha
             FROM pedidos
             ORDER BY fecha DESC, id DESC`
        );

        res.json(pedidos);
    } catch (error) {
        console.error('Error al cargar pedidos:', error);
        res.status(500).json({
            mensaje: 'No se pudieron cargar los pedidos.'
        });
    }
});

// Consultar un pedido y sus productos
router.get('/pedidos/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            return res.status(400).json({
                mensaje: 'El número de pedido no es válido.'
            });
        }

        const [pedidos] = await db.query(
            `SELECT id, cliente_nombre, apellido, dni, domicilio, localidad, telefono, total, estado, fecha
             FROM pedidos
             WHERE id = ?
             LIMIT 1`,
            [id]
        );

        if (!pedidos.length) {
            return res.status(404).json({
                mensaje: 'No se encontró el pedido.'
            });
        }

        const [productos] = await db.query(
            `SELECT dp.producto_id, dp.nombre_producto, dp.cantidad,
                    dp.precio_unitario, dp.subtotal, p.imagen,
                    p.descripcion, c.nombre AS categoria
             FROM detalle_pedido dp
             LEFT JOIN productos p ON p.id = dp.producto_id
             LEFT JOIN categorias c ON c.id = p.categoria_id
             WHERE dp.pedido_id = ?
             ORDER BY dp.id ASC`,
            [id]
        );

        res.json({
            pedido: pedidos[0],
            productos
        });
    } catch (error) {
        console.error('Error al consultar detalle del pedido:', error);
        res.status(500).json({
            mensaje: 'No se pudo cargar el detalle del pedido.'
        });
    }
});

// Eliminar pedido y sus detalles en una única transacción.
router.delete('/pedidos/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ mensaje: 'El número de pedido no es válido.' });
    const conexion = await db.getConnection();
    try {
        await conexion.beginTransaction();
        const [existente] = await conexion.query('SELECT id FROM pedidos WHERE id = ? FOR UPDATE', [id]);
        if (!existente.length) {
            await conexion.rollback();
            return res.status(404).json({ mensaje: 'No se encontró el pedido.' });
        }
        await conexion.query('DELETE FROM detalle_pedido WHERE pedido_id = ?', [id]);
        await conexion.query('DELETE FROM pedidos WHERE id = ?', [id]);
        await conexion.commit();
        res.json({ mensaje: `Pedido #${id} eliminado correctamente.` });
    } catch (error) {
        await conexion.rollback();
        console.error('Error al eliminar pedido:', error.message);
        res.status(500).json({ mensaje: 'No se pudo eliminar el pedido.' });
    } finally { conexion.release(); }
});

// Resumen de ventas: las ventas excluyen pedidos cancelados; el volumen de pedidos incluye todos.
router.get('/estadisticas', async (req, res) => {
    try {
        const [[resumen]] = await db.query(`SELECT
            COUNT(*)::int AS pedidos_totales,
            COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
            COUNT(*) FILTER (WHERE estado = 'confirmado')::int AS confirmados,
            COUNT(*) FILTER (WHERE estado = 'entregado')::int AS entregados,
            COUNT(*) FILTER (WHERE estado = 'cancelado')::int AS cancelados,
            COALESCE(SUM(total) FILTER (WHERE estado IN ('confirmado','entregado')), 0)::numeric AS ventas_confirmadas,
            COALESCE(AVG(total) FILTER (WHERE estado IN ('confirmado','entregado')), 0)::numeric AS ticket_promedio
            FROM pedidos`);
        const [mensuales] = await db.query(`SELECT TO_CHAR(mes, 'Mon YYYY') AS mes,
            COALESCE(SUM(total),0)::numeric AS ventas,
            SUM(cantidad)::int AS pedidos
            FROM (SELECT date_trunc('month', fecha) AS mes, SUM(total) FILTER (WHERE estado IN ('confirmado','entregado')) AS total,
                COUNT(*) AS cantidad FROM pedidos WHERE fecha >= date_trunc('month', NOW()) - INTERVAL '5 months'
                GROUP BY date_trunc('month', fecha)) t GROUP BY mes ORDER BY mes`);
        const [masVendidos] = await db.query(`SELECT dp.nombre_producto AS nombre,
            SUM(dp.cantidad)::int AS unidades, COALESCE(SUM(dp.subtotal),0)::numeric AS importe
            FROM detalle_pedido dp JOIN pedidos p ON p.id = dp.pedido_id
            WHERE p.estado IN ('confirmado','entregado')
            GROUP BY dp.nombre_producto ORDER BY unidades DESC, importe DESC LIMIT 5`);
        res.json({ resumen, mensuales, masVendidos });
    } catch (error) {
        console.error('Error al calcular estadísticas:', error.message);
        res.status(500).json({ mensaje: 'No se pudieron cargar las estadísticas.' });
    }
});

// Cambiar el estado de un pedido.
router.put('/pedidos/:id/estado', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { estado } = req.body;

        if (!Number.isSafeInteger(id) || id < 1) {
            return res.status(400).json({
                mensaje: 'El número de pedido no es válido.'
            });
        }

        if (!estadosPermitidos.includes(estado)) {
            return res.status(400).json({
                mensaje: 'El estado seleccionado no es válido.'
            });
        }

        const resultado = await Pedido.actualizarEstado(id, estado);

        return res.json({
            mensaje: resultado.sinCambios
                ? `El pedido #${id} ya estaba "${estado}".`
                : `El pedido #${id} ahora está "${estado}".`,
            estado: resultado.estado
        });
    } catch (error) {
        console.error('Error al actualizar estado del pedido:', error);

        const status = error.status || 500;

        return res.status(status).json({
            mensaje: status === 500
                ? 'No se pudo actualizar el estado del pedido.'
                : error.message
        });
    }
});

module.exports = router;
