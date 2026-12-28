/* Prueba de la lógica con datos del Sheet exportados (sin publicar datos reales).
   1) python3 pruebas/excel_a_json.py anemia.xlsx tablas.json
   2) node pruebas/prueba_logica.js tablas.json "Uchiza"
   tablas.json = { "Nombre de hoja": [[cabecera...], [fila...]], ... }  (fechas como {"$fecha":"aaaa-mm-dd"}) */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const ctx = { module: { exports: {} } }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
const gs = ctx.module.exports;
const L = require('../js/logica.js');

function payload(archivo, distrito) {
  const hojas = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  return gs.construirPayload(hojas, {
    hash: x => crypto.createHash('sha256').update('prueba' + x).digest('hex').slice(0, 10),
    esFecha: v => !!v && typeof v === 'object' && '$fecha' in v,
    isoFecha: v => v.$fecha, ahora: new Date().toISOString(), distrito
  });
}
module.exports = { payload };

if (require.main === module) {
  const d = payload(process.argv[2], process.argv[3] || 'Prueba');
  const cfg = { FUENTE_HB: 'tamizaje', TOTAL_VISITAS: 8, DIAS_SIN_VISITA: 30, MEJORA_MIN_GDL: 0.5 };
  const r = L.analizar(d, {}, cfg, '2026-12-13');
  console.log('Hojas usadas', d.hojas);
  console.log('Avisos', d.avisos);
  console.log('Visitas leídas', d.visitas.length, '· fechas', d.visitas.map(v => v.fecha).sort()[0], 'a', d.visitas.map(v => v.fecha).sort().pop());
  console.log('Resumen', { ...r.resumen, distVisitas: undefined, porCentro: undefined, porLocalidad: undefined });
  console.table(r.resumen.porLocalidad);
  console.table(r.semaforo.map(s => ({ indicador: s.indicador, valor: s.valor, n: s.n, color: s.color })));
  console.table(r.suplementos.filas);
  console.log('Centros en el filtro (con beneficiarios):', r.opciones.centros.length, 'de', d.ccpp.length, '· capital con beneficiarios:', r.opciones.hayCapital);
  console.table(r.evolucion.map(e => ({ visita: e.visita, n: e.n, hb: e.hbProm, anemia: e.anemiaPct })));
  console.log('Resultados', { conDosHb: r.resultados.conDosHb, hbIni: r.resultados.hbInicialProm, hbAct: r.resultados.hbActualProm, salen: r.resultados.salenPct });
  console.log('Alertas', r.alertas.length, '· por revisar', r.revisar.length);
  console.table(r.revisar.slice(0, 15).map(x => ({ motivo: x.motivo, alias: x.alias })));
}
