-- Ejecutar una sola vez en Supabase SQL Editor.
-- Almacena los dispositivos que aceptaron recibir notificaciones de nuevos pedidos.
CREATE TABLE IF NOT EXISTS admin_push_subscriptions (
    id BIGSERIAL PRIMARY KEY,
    endpoint TEXT NOT NULL UNIQUE,
    subscription JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
