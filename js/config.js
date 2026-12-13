/* Configuración del dashboard de anemia — Provincia de Tocache
   Cada localidad tiene su PROPIO Google Sheet y su PROPIO Apps Script (mismo Code.gs).
   Los datos nunca se mezclan: al cambiar de pestaña se leen de la API de esa localidad.
   La contraseña del equipo es UNA sola: la propiedad CLAVE debe ser igual en todos los scripts. */
window.CONFIG = {
  PROVINCIA: 'Tocache',

  LOCALIDADES: [
    {
      id: 'santa-lucia',
      nombre: 'Santa Lucía',
      // URL de la aplicación web de Apps Script del Sheet de Santa Lucía (termina en /exec)
      API_URL: 'https://script.google.com/macros/s/AKfycbyzCJYi214p22WfWH8bIltC45tbIEhvuRME95yf_FNa48iJizgiGKVEJU7zzXdvU78/exec',
      ALTITUD_MSNM: 500
    },
    {
      id: 'uchiza',
      nombre: 'Uchiza',
      // Pegue aquí la URL /exec del Apps Script del Sheet de Uchiza (README, "Agregar Uchiza").
      // Mientras esté vacía, la pestaña Uchiza muestra un aviso.
      API_URL: 'https://script.google.com/macros/s/AKfycbxvIGQf5M6I5zOse57s1krb1JqafxnJq7OdP7VAyCHfu8PqWm6S5oMDHzxDpyCgGbB0/exec',
      ALTITUD_MSNM: 544
    }
  ],

  // Hemoglobina de cada visita:
  //  'tamizaje'  = solo vis_tamizaje_hmg_res   (decisión del equipo)
  //  'combinada' = vis_tamizaje_hmg_res si existe; si no, vis_hmg_inicio
  //  'inicio'    = solo vis_hmg_inicio
  FUENTE_HB: 'tamizaje',

  TOTAL_VISITAS: 8,
  // Ambas localidades están a menos de 1 000 msnm: no se ajusta la Hb por altitud.
  // Corte 11 g/dL (niños/as y gestantes); 10.5 en gestantes del 2.º trimestre si existe dat_semanas_gestacion.
  DIAS_SIN_VISITA: 30,        // alerta si la última visita tiene más de estos días
  MEJORA_MIN_GDL: 0.5,        // aumento mínimo de Hb para contar como "mejora"
  HB_VALIDA: [3, 20],         // valores fuera de este rango van a "Revisar datos"

  // Semáforo (opcional). meta = verde; alerta = límite entre ámbar y rojo.
  // Anemia: Plan Nacional 2017-2021 (meta 2021: 19 %; línea de base 2016: 43.6 %).
  METAS: {
    anemiaNinos:     { meta: 19, alerta: 43.6, fuente: 'Meta 2021 del Plan: 19 % · línea de base nacional 2016: 43.6 %' },
    anemiaGestantes: { meta: 19, alerta: 27.9, fuente: 'Meta de referencia 19 % · nacional 2016 (ENDES): 27.9 %' },
    cobertura:       { meta: 90, alerta: 70,   fuente: 'Meta del programa: 90 % con al menos una visita' },
    avanceVisitas:   { meta: 75, alerta: 50,   fuente: 'Meta del programa: 75 % de las visitas esperadas' }
  }
};
