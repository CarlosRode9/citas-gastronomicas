// Configuración pública de Supabase y Web Push (VAPID) para Citas Gastronómicas.
// Tanto la clave publishable como VAPID_PUBLIC_KEY son públicas por diseño;
// los datos y suscripciones están protegidos por RLS en Postgres.

export const APP_CONFIG = {
  SUPABASE_URL: 'https://mnvsuizlqtsrvpwbjrmh.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_WzeEIHed0nC0TOOXVtWNGw_joID7x3E',
  VAPID_PUBLIC_KEY: 'BB7gdwZ_ZqyjDlEmS8twKWv9GzxsgAImwFIh_EQ_ATDwOYvzF3Q_xFVyK2Gwd8uZ8I0-moxxm86oDOgbkzMhvz8',
};
