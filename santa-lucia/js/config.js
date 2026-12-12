/* Configuración del dashboard — SANTA LUCÍA
   Para clonar a otro distrito, copie la carpeta y cambie estos valores. */
window.CONFIG = {
  DISTRITO: 'Santa Lucía',
  PROVINCIA: 'Tocache',

  // URL de la aplicación web de Apps Script (termina en /exec). Ver README, paso 3.
  API_URL: 'https://script.google.com/macros/s/AKfycbyzCJYi214p22WfWH8bIltC45tbIEhvuRME95yf_FNa48iJizgiGKVEJU7zzXdvU78/exec',

  // Hemoglobina de cada visita:
  //  'combinada' = vis_tamizaje_hmg_res si existe; si no, vis_hmg_inicio
  //  'inicio'    = solo vis_hmg_inicio
  //  'tamizaje'  = solo vis_tamizaje_hmg_res
  FUENTE_HB: 'tamizaje',

  TOTAL_VISITAS: 8,
  ALTITUD_MSNM: 500,          // < 1000 msnm: sin ajuste de Hb
  DIAS_SIN_VISITA: 30,        // alerta si la última visita tiene más de estos días
  MEJORA_MIN_GDL: 0.5,        // aumento mínimo de Hb para contar como "mejora"
  HB_VALIDA: [3, 20]          // valores fuera de este rango van a "revisar dato"
};
