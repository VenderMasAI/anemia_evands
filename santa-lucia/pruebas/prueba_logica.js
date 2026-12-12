/* Prueba de la lógica con datos del Sheet exportados a JSON (sin publicar datos reales).
   Uso: node pruebas/prueba_logica.js tablas.json
   tablas.json = { "datos_personales": [[cabecera...], [fila...]], "visitas": [...], ... } */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const ctx = { module: { exports: {} } }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
const gs = ctx.module.exports;
const L = require('../js/logica.js');
const t = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const d = gs.construirPayload(t, { hash: x => crypto.createHash('sha256').update('prueba' + x).digest('hex').slice(0, 10),
  fecha: gs.fechaDesdeTexto, ahora: new Date().toISOString(), distrito: 'Santa Lucía', hojaCatalogo: 'santa_lucia' });
const r = L.analizar(d, {}, { FUENTE_HB: 'tamizaje', TOTAL_VISITAS: 8, DIAS_SIN_VISITA: 30, MEJORA_MIN_GDL: 0.5 });
console.log('Resumen', { ...r.resumen, distVisitas: undefined, porCentro: undefined });
console.table(r.evolucion.map(e => ({ visita: e.visita, n: e.n, hb: e.hbProm, anemia: e.anemiaPct })));
console.table(r.revisar);
