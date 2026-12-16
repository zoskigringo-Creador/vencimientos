// ======================================================================
//  CONFIGURACIÓN  ·  Es lo único que tenés que editar en el código.
//  Estos dos datos de Supabase SON PÚBLICOS por diseño (la seguridad real
//  está en las reglas de la base de datos). NUNCA pegues acá la clave "service_role".
// ======================================================================
window.APP_CONFIG = {
  SUPABASE_URL: 'https://gwlykensdmhcbqnrfszs.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd3bHlrZW5zZG1oY2JxbnJmc3pzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczNDMxMTEsImV4cCI6MjExMjkxOTExMX0.FPh8sioYkZi4ugGYV_nYD1HXLwIXuHwgEXQazWNbWeM',
  EMPRESA: 'Mi Empresa',                  // aparece en el PDF y en el Excel
  EMAIL_DOMAIN: 'vto.example.com',        // no cambiar (debe coincidir con la función admin-users)
  MINUTOS_INACTIVIDAD: 30                 // cierre automático de sesión por inactividad
};
