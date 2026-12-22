-- Ejecutar una sola vez en Supabase SQL Editor.
-- Permite compartir por WhatsApp un enlace privado, aleatorio y de solo lectura para cada pedido.
ALTER TABLE pedidos
ADD COLUMN IF NOT EXISTS token_publico TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS pedidos_token_publico_unique
ON pedidos (token_publico)
WHERE token_publico IS NOT NULL;
