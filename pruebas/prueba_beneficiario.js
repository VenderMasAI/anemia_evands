/* Prueba del filtro por beneficiario, la ficha y el ranking.
   node pruebas/prueba_beneficiario.js tablas.json "Uchiza"   (tablas.json: ver excel_a_json.py) */
const assert = require('assert');
const { payload } = require('./prueba_logica.js');
const L = require('../js/logica.js');
const cfg = { FUENTE_HB: 'tamizaje', TOTAL_VISITAS: 8, DIAS_SIN_VISITA: 30, MEJORA_MIN_GDL: 0.5 };
const d = payload(process.argv[2], process.argv[3] || 'Prueba');
const HOY = '2026-12-13', todo = L.analizar(d, {}, cfg, HOY), rk = todo.beneficiarios;

assert(d.beneficiarios.every(b => /^\d{8}$/.test(b.dni)), 'DNI de 8 dígitos');
assert(d.beneficiarios.every(b => b.nombre), 'todos con nombres y apellidos');
for (let i = 1; i < rk.length; i++) {
  assert(rk[i - 1].visitas >= rk[i].visitas, 'orden por visitas');
  if (rk[i - 1].visitas === rk[i].visitas) assert((rk[i - 1].ultimaVisita || '') >= (rk[i].ultimaVisita || ''), 'desempate por última visita');
}
const ops = todo.opciones.beneficiarios;
assert.deepStrictEqual(ops.map(o => o.valor), rk.map(b => b.id), 'el filtro sigue el mismo orden que el ranking');
assert.strictEqual(new Set(ops.map(o => o.texto)).size, ops.length, 'no hay dos opciones iguales');
ops.forEach(o => { const b = rk.find(x => x.id === o.valor); assert(!o.texto.includes(b.dni) && (b.nombre === b.alias || !o.texto.includes(b.nombre)), 'el filtro solo muestra alias'); });
assert.strictEqual(todo.porResultado.reduce((s, r) => s + r.beneficiarios, 0), rk.length);
assert.strictEqual(todo.porResultado[0].beneficiarios, todo.resultados.salieron, '"Sale de anemia" coincide con Resultados');
rk.forEach(b => {
  const r = L.analizar(d, { beneficiario: b.id }, cfg, HOY);
  assert.strictEqual(r.resumen.registrados, 1); assert.strictEqual(r.ficha.id, b.id);
  assert.strictEqual(r.ficha.detalle.length, b.visitas); assert.strictEqual(r.opciones.beneficiarios.length, ops.length);
  assert(r.alertas.every(a => a.id === b.id) && r.revisar.every(a => a.codigo === b.id));
  assert(!/undefined|NaN|null/.test(r.ficha.frase), r.ficha.frase);
});
const ej = {}; rk.forEach(b => { if (!ej[b.resultado]) ej[b.resultado] = L.analizar(d, { beneficiario: b.id }, cfg, HOY).ficha.frase; });
console.log('OK', rk.length, 'beneficiarios'); console.table(todo.porResultado); console.log(ej);
console.log(ops.slice(0, 6).map(o => o.texto));
