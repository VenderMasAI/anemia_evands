/* Prueba del impacto de los alimentos en la Hb, con las columnas exactas de Santa Lucía (28/12/2026). Casos inventados.
   node pruebas/prueba_impacto_alimentos.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { payload } = require('./prueba_logica.js');
const L = require('../js/logica.js');
const cfg = { FUENTE_HB: 'tamizaje', AJUSTE_ALTITUD: 0.4, MIN_CASOS: 3 }, HOY = '2026-12-28', P = '3 PAPILLAS';
const CAB = 'alim_dni alim_fecha_nac alim_sexo alim_hb_inicial alim_hb_resultado alim_fecha_entrega_1 alim_entrega_1 alim_fecha_entrega_2 alim_entrega_2 alim_fecha_entrega_3 alim_entrega_3 alim_resultado_final'.split(' ');
const dni = i => String(40000001 + i);
const fila = (i, hb, ents, fin) => [dni(i), '10/11/2025', 'FEMENINO', hb, 'MODERADA', ...[0, 1, 2].flatMap(k => ents[k] ? [ents[k], P] : ['', '']), fin];
const f = path.join(os.tmpdir(), 'imp_' + process.pid + '.json');
fs.writeFileSync(f, JSON.stringify({
  datos_personales: [['dat_dni', 'dat_pseudonimo', 'dat_edad_paciente', 'dat_tipo_Edad', 'dat_centropoblado', 'dat_fecha']].concat('ABCDEFGH'.split('').map((a, i) => [dni(i), a, 9, 'Meses', '1', { $fecha: '2026-08-10' }])),
  alimentos: [CAB,
    fila(0, 9, ['16/8/2026', '17/9/2026', '19/10/2026'], 11.5),          // 3 a tiempo, sale
    fila(1, 9, ['16/8/2026', '17/9/2026', '30/11/2026'], '10,5'),        // 3 con atraso, sigue
    fila(2, 10, ['1/11/2026', '1/12/2026'], 11),                         // 2 a tiempo, sale
    fila(3, 9, ['1/9/2026'], 9.5),                                       // 1, la 2.ª nunca llegó: atraso
    fila(4, 9, ['16/8/2026', '17/9/2026', '19/10/2026'], ''),            // sin final; visita tras la 1.ª entrega
    fila(5, 9, ['16/8/2026', '17/9/2026'], ''),                          // Hb el mismo día de la 1.ª entrega: no cuenta
    fila(6, '', ['16/8/2026'], 11), fila(7, 11.5, [], 11.6)],            // sin Hb inicial; sin entregas y sin anemia
  visitas: [['vis_dni', 'vis_prod_entregado_nro', 'vis_fecha_visita', 'vis_tamizaje_hmg_res'], [dni(4), 'Visita 1', { $fecha: '2026-09-10' }, 9.4], [dni(5), 'Visita 1', { $fecha: '2026-08-16' }, 9.9]],
  santa_lucia: [['anda_codigo', 'anda_categoria', 'anda_ccpp'], ['1', 'Capital', 'Centro']]
}));
const d = JSON.parse(JSON.stringify(payload(f, 'Prueba'))); fs.unlinkSync(f);
assert.strictEqual(d.version, 5); assert.strictEqual(d.columnasAlimentos.final, 'alim_resultado_final'); assert.strictEqual(d.columnasAlimentos.fechaFinal, null);
const a = L.analizar(d, {}, cfg, HOY).alimentos, x = a.impacto, q = n => x.casos.find(c => c.alias === n), g = n => x.grupos.find(y => y.grupo === n);
assert.strictEqual(a.version, true); assert.strictEqual(a.personas, 8);
assert.deepStrictEqual([x.total.n, x.sinInicial, x.sinPosterior], [6, 1, 1]);
assert.deepStrictEqual(['A', 'B', 'C', 'D', 'E', 'H'].map(n => q(n).puntualidad), ['A tiempo', 'Con atraso', 'A tiempo', 'Con atraso', 'A tiempo', 'Sin fecha']);
assert.strictEqual(q('E').entregas, 1, 'solo las entregas anteriores a la Hb'); assert.strictEqual(q('B').cambio, 1.5);
assert.deepStrictEqual(['0-1 entregas', '2 entregas', '3 entregas'].map(n => g(n).n), [3, 1, 2]);
assert.deepStrictEqual([g('3 entregas').cambio, g('3 entregas').salenPct, g('3 entregas').desviacion], [2, 50, 0.7]);
assert.deepStrictEqual([g('0-1 entregas').cambio, g('0-1 entregas').conAnemia, g('0-1 entregas').pocos, g('0-1 entregas').pocosAnemia], [0.3, 2, false, true]);
assert.deepStrictEqual([g('A tiempo').n, g('Con atraso').n], [3, 2]);
assert.deepStrictEqual([x.total.conAnemia, x.total.salen, x.total.salenPct], [5, 2, 40]);
// API publicada con el Code.gs anterior: aviso, no ceros
const viejo = Object.assign({}, d, { version: 3 }); ['entregasAlimentos', 'entregasPorNino', 'columnasAlimentos'].forEach(k => delete viejo[k]);
const v = L.analizar(viejo, {}, cfg, HOY).alimentos; assert.strictEqual(v.version, false); assert.strictEqual(v.versionApi, 3); assert.strictEqual(v.impacto.total.n, 0);
console.log('OK impacto de alimentos');
