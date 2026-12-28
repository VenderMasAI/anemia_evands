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
      API_URL: 'https://script.google.com/macros/s/AKfycbyrRW64A7klZH4pYrqQ0rLLiL9tzllrP9RcAS_bRvlSaarTHGQ68lnf3vqlNMEY7fpE/exec',
      ALTITUD_MSNM: 500,
      AJUSTE_ALTITUD: 0.4   // g/dL que la NTS 213 resta a la Hb medida entre 500 y 999 msnm
    },
    {
      id: 'uchiza',
      nombre: 'Uchiza',
      // URL /exec del Apps Script del Sheet de Uchiza
      API_URL: 'https://script.google.com/macros/s/AKfycbxvIGQf5M6I5zOse57s1krb1JqafxnJq7OdP7VAyCHfu8PqWm6S5oMDHzxDpyCgGbB0/exec',
      ALTITUD_MSNM: 544,
      AJUSTE_ALTITUD: 0.4
    }
  ],

  // Hemoglobina de cada visita:
  //  'tamizaje'  = solo vis_tamizaje_hmg_res   (decisión del equipo)
  //  'combinada' = vis_tamizaje_hmg_res si existe; si no, vis_hmg_inicio
  //  'inicio'    = solo vis_hmg_inicio
  FUENTE_HB: 'tamizaje',

  TOTAL_VISITAS: 8,
  // Anemia según la NTS N.º 213-MINSA/DGIESP-2024 (decisión de Julio, 27/12/2026). Valores en g/dL ANTES de sumar AJUSTE_ALTITUD:
  // con 0.4 de ajuste, un niño/a de 6 a 23 meses tiene anemia si la Hb medida es < 10.9, y uno de 24 a 59 meses si es < 11.4.
  // Se usa la edad que tenía el día de la medición. gestante2T solo si existe dat_semanas_gestacion.
  // Si el puesto de salud ya anota la Hb corregida por altitud, ponga AJUSTE_ALTITUD: 0 en la localidad.
  CORTES: {
    ninos6a23:  { anemia: 10.5, leveDesde: 9.5 },
    ninos24a59: { anemia: 11,   leveDesde: 10 },
    gestante:   { anemia: 11,   leveDesde: 10 },
    gestante2T: { anemia: 10.5, leveDesde: 10 },
    severaBajo: 7
  },
  // Hoja "Alimentos": días entre entregas, días de gracia antes de "Atrasada" y días de diferencia
  // para considerar que una entrega anotada en Visitas y en Alimentos es la misma (se cuenta una vez).
  ALIMENTOS: { DIAS_ENTRE_ENTREGAS: 30, TOLERANCIA_DIAS: 7, DIAS_MISMA_ENTREGA: 15 },
  DIAS_SIN_VISITA: 30,        // alerta si la última visita tiene más de estos días
  MEJORA_MIN_GDL: 0.5,        // aumento mínimo de Hb para contar como "mejora"
  HB_VALIDA: [3, 20],         // valores fuera de este rango van a "Revisar datos"

  // ------------------------------------------------------------------ Tablero SEGUIMIENTO
  // Plazos según la NTS N.º 213-MINSA/DGIESP-2024 (RM 251-2024/MINSA, modificada por RM 429-2024/MINSA).
  // La norma fija MOMENTOS de medición; aquí se traducen a "días máximos desde la última Hb". Son EDITABLES:
  // si el puesto de salud o una norma nueva indica otro plazo, cambie solo el número.
  NORMA: {
    // Tabla 4 de la norma (tamizaje). Días máximos desde la última Hb para estar "al día".
    PLAZO_HB_DIAS: {
      ninos6a11: 90,          // a los 6 meses, al 3.er mes de suplementación y al término
      ninos12a23: 90,         // antes de iniciar, al 3.er mes y al término
      ninos24a35: 180,        // 2 veces al año
      ninos36a59: 180,        // antes de iniciar y al término de la suplementación
      gestante: 90,           // 3 en el embarazo: 1.er control, semanas 25-28 y 37-40
      ninoConAnemia: 30,      // Tabla 20: control mensual mientras siga con anemia
      gestanteConAnemia: 28,  // Tabla 20: cada 4 semanas hasta alcanzar el valor normal
      recuperado: 90          // salió de anemia, pero sigue en los 6 meses de tratamiento
    },
    EDAD_MIN_TAMIZAJE_MESES: 6,   // antes de los 6 meses no se exige Hb (salvo prematuros o bajo peso: lo ve el puesto)
    TOLERANCIA_DIAS: 7,           // días de gracia antes de marcar "vencida"
    // Tabla 20 (control del tratamiento). Se cuenta desde la primera Hb con anemia.
    // desde/hasta = días en que una Hb vale como ese control. edadMaxMeses: solo para esas edades.
    CONTROLES: [
      { mes: 1, desde: 20, hasta: 45 },
      { mes: 2, desde: 46, hasta: 74, edadMaxMeses: 35 },
      { mes: 3, desde: 75, hasta: 120 },
      { mes: 6, desde: 165, hasta: 210 }
    ],
    DIAS_TRATAMIENTO: 180,        // 6 meses continuos; alta = 6 meses y última Hb normal
    DIAS_SEMANA: 7                // la lista semanal incluye lo que vence en estos días
  },
  // Pestaña "Qué influyó": desde cuántas visitas (decisión de Julio, 28/12/2026: las 8) y entregas antes de la última Hb se considera que cumplió,
  // y cuántos de los 5 factores clave hacen un buen cumplimiento.
  INFLUENCIA: { VISITAS_MIN: 8, ENTREGAS_MIN: 2, CLAVE_MIN: 4 },
  MIN_CASOS: 10,                  // con menos casos, el porcentaje se marca "pocos casos"

  // Semáforo (opcional). meta = verde; alerta = límite entre ámbar y rojo.
  // Anemia: Plan Nacional 2017-2021 (meta 2021: 19 %; línea de base 2016: 43.6 %).
  METAS: {
    anemiaNinos:     { meta: 19, alerta: 43.6, fuente: 'Meta 2021 del Plan: 19 % · línea de base nacional 2016: 43.6 %' },
    anemiaGestantes: { meta: 19, alerta: 27.9, fuente: 'Meta de referencia 19 % · nacional 2016 (ENDES): 27.9 %' },
    cobertura:       { meta: 90, alerta: 70,   fuente: 'Meta del programa: 90 % con al menos una visita' },
    avanceVisitas:   { meta: 75, alerta: 50,   fuente: 'Meta del programa: 75 % de las visitas esperadas' },
    saleAnemia:      { meta: 70, alerta: 40,   fuente: 'Valor de referencia editable: ni el Plan ni la norma fijan esta meta' },
    hbAlDia:         { meta: 90, alerta: 70,   fuente: 'Valor de referencia editable: ni el Plan ni la norma fijan esta meta' }
  }
};
