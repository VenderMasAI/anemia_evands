/* Prueba del tablero Seguimiento y del resumen de 4 números.
   node pruebas/prueba_seguimiento.js tablas.json "Uchiza" [aaaa-mm-dd]   (tablas.json: ver excel_a_json.py) */
const assert = require('assert');
const L = require('../js/logica.js');
const cfg = { FUENTE_HB: 'tamizaje', TOTAL_VISITAS: 8, DIAS_SIN_VISITA: 30, MEJORA_MIN_GDL: 0.5 };

// 1) Casos inventados con resultado conocido
const REF = '2026-12-22';
const ben = (id, edad, reg, x) => Object.assign({ id, alias: id, edad, unidadEdad: 'Meses', ccpp: '1', agente: 'g', fechaRegistro: reg }, x);
const vis = (id, n, fecha, hb, sup) => ({ id, n, fecha, hbTamizaje: hb, hbInicio: null, agente: 'g', consumeSup: sup === undefined ? null : sup, frec: {} });
const caso = {
  ccpp: [{ codigo: '1', nombre: 'Centro', categoria: 'Capital' }], agentes: [{ id: 'g', nombre: 'Agente' }],
  beneficiarios: [ben('alta', 10, '2026-05-01'), ben('nunca', 8, '2026-12-20'), ben('chico', 3, '2026-12-20'), ben('vencida', 12, '2026-06-01'), ben('severa', 12, '2026-12-01'),
    ben('mayor', 40, '2026-09-01'), ben('crecio', 5, '2026-08-01'), ben('gest', 25, '2026-11-01', { unidadEdad: 'Años' }), ben('alDia', 12, '2026-12-01')],
  visitas: [vis('alta', 1, '2026-06-01', 10, true), vis('alta', 2, '2026-07-01', 11, true), vis('alta', 3, '2026-09-01', 11.5, true), vis('alta', 4, '2026-12-01', 12, true),
    vis('vencida', 1, '2026-06-01', 12), vis('severa', 1, '2026-12-20', 6.5, true), vis('mayor', 1, '2026-11-20', 10, false), vis('gest', 1, '2026-12-01', 10, true), vis('alDia', 1, '2026-12-10', 12)]
};
const s0 = L.analizar(caso, {}, cfg, REF).seguimiento, q = id => s0.personas.find(p => p.id === id);
assert(q('alta').completo && q('alta').controles.map(c => c.estado).join() === 'hecho,no,hecho,hecho', JSON.stringify(q('alta')));
assert.strictEqual(q('nunca').hbEstado, 'Nunca medida');
assert.strictEqual(q('chico').hbEstado, 'Aún no le toca');
assert.strictEqual(q('crecio').hbEstado, 'Nunca medida', 'la edad avanza desde el registro');
assert.strictEqual(q('vencida').hbEstado, 'Vencida');
assert.strictEqual(q('severa').prioridad, 'Urgente');
assert.strictEqual(q('mayor').controles[1].estado, 'na', 'control de 2 meses solo hasta 35 meses');
assert.strictEqual(q('mayor').controles[0].estado, 'toca'); assert(q('mayor').noToma);
assert.strictEqual(q('gest').proximaHb, '2026-12-29', 'gestante con anemia: cada 28 días');
assert(!s0.accion.some(p => p.id === 'alDia'), 'quien está al día no sale en la lista');

// 2) Coherencia con los datos exportados del Sheet
if (process.argv[2]) {
  const { payload } = require('./prueba_logica.js');
  const d = payload(process.argv[2], process.argv[3] || 'Prueba'), HOY = process.argv[4] || '2026-12-13';
  const r = L.analizar(d, {}, cfg, HOY), s = r.seguimiento, c = s.cascada;
  for (let i = 1; i < c.length; i++) assert(c[i].personas <= c[i - 1].personas, 'la cascada nunca crece');
  assert.strictEqual(c[1].personas, r.resumen.conVisita); assert.strictEqual(c[2].personas, r.resumen.conHbActual); assert.strictEqual(c[4].personas, r.resultados.salieron);
  assert.strictEqual(s.atrasados, r.alertas.filter(a => a.tipo === 'Sin visita reciente').length); assert.strictEqual(s.sinMejora, r.alertas.filter(a => a.tipo === 'Hb sin mejora').length);
  const t = s.tamizaje; assert.strictEqual(t.alDia + t.vencida + t.nunca, t.n); assert.strictEqual(t.n + t.aunNo, r.resumen.registrados);
  assert.strictEqual(s.porGrupo.reduce((x, g) => x + g.total, 0), t.n);
  r.beneficiarios.forEach(b => {
    const u = L.analizar(d, { beneficiario: b.id }, cfg, HOY); assert.strictEqual(u.seguimiento.personas.length, 1);
    assert.deepStrictEqual(u.seguimiento.personas[0], s.personas.find(p => p.id === b.id)); assert(!/undefined|NaN|null/.test(u.ficha.seguimiento.motivos + u.ficha.seguimiento.accion));
  });
  const ag = L.analizar(d, { desde: '2026-11-01' }, cfg, HOY).seguimiento; assert.deepStrictEqual(ag.personas, s.personas, '"desde" no cambia el estado de las personas');
  console.table(c); console.table(s.porGrupo); console.table(s.controles); console.table(s.porAgente);
  console.log({ ...t, fuente: undefined }, 'lista', s.accion.length, 'urgentes', s.urgentes, 'no toman', s.noToman, 'sin mejora', s.sinMejora, 'atrasados', s.atrasados);
  console.table(r.cuatro.map(x => ({ i: x.indicador, v: x.valor, casos: x.casos, n: x.n, color: x.color })));
}
console.log('OK seguimiento');
