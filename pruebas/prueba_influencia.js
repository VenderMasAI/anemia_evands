/* Prueba de "Qué influyó": reglas por persona (casos a mano) y comparación por grupos (datos ficticios con efecto conocido).
   node pruebas/prueba_influencia.js */
const assert = require('assert'), L = require('../js/logica.js'), { datosFicticios } = require('./datos_ficticios.js');
const cfg = { FUENTE_HB: 'tamizaje', AJUSTE_ALTITUD: 0.4, MIN_CASOS: 10, TOTAL_VISITAS: 8, MEJORA_MIN_GDL: 0.5 }, HOY = '2026-12-28';
const v = (id, n, fecha, hb, x) => Object.assign({ id, n, fecha, registro: null, agente: null, hbInicio: null, hbTamizaje: hb, viviendaSaludable: true, agua: 'Agua hervida', consumeSup: true, supNoMotivo: null, frec: { higado: 'a) Todos los días' } }, x);
const no = { agua: 'Otra fuente de agua', consumeSup: false, supNoMotivo: 'b) No recibe', frec: { higado: 'd) Casi nunca' } }, fin = { consumeSup: false, supNoMotivo: 'a) No, terminó su esquema de 6 meses' };
const P = ['2026-09-01', '2026-10-01', '2026-11-01'], ent = (id, fechas, hb) => ({ id, fechaNac: null, sexo: null, hbInicial: hb, hbResultado: null, hbFinal: null, finalTexto: null, fechaFinal: null, filas: 1, entregas: fechas.map((f, i) => ({ n: i + 1, fecha: f, fechaTexto: null, items: [{ producto: 'Papillas', cantidad: 3 }] })) });
const d = { version: 5, generado: HOY, ccpp: [{ codigo: '1', nombre: 'Centro' }], agentes: [], entregasPorNino: 3, columnasAlimentos: {}, sesiones: [], alimentos: [],
  beneficiarios: 'ABCDEF'.split('').map(a => ({ id: a, alias: a, edad: 9, unidadEdad: 'Meses', ccpp: '1', fechaRegistro: '2026-08-15' })),
  viviendas: [{ id: 'A', agua: '5. Pozo', saneamiento: '3. Pozo séptico' }, { id: 'B', agua: '7. Otro', saneamiento: '4. Pozo ciego o negro letrina' }],
  visitas: [v('A', 1, P[0], 9.5), v('A', 2, P[1], null), v('A', 3, P[2], null), v('A', 4, '2026-11-15', null), v('A', 5, '2026-11-22', null), v('A', 6, '2026-12-01', 11.2), v('A', 7, '2026-12-10', null), v('A', 8, '2026-12-20', null),          // cumple todo y sale
    v('B', 1, P[0], 9.5, no), v('B', 2, '2026-10-15', 9.6, no),                                                            // no cumple y no mejora
    v('C', 1, P[0], 10.8, fin), v('C', 2, P[1], 11.3, fin),                                                                // terminó su esquema; +0.5 exacto
    v('D', 1, '2026-10-10', 10.2),                                                                                         // una Hb de visita + Hb inicial de Alimentos
    v('E', 1, P[0], 9.5)],                                                                                                 // una sola Hb; F no tiene visitas
  entregasAlimentos: [ent('A', ['2026-09-05', '2026-10-05', '2026-11-05'], 9.5), ent('B', ['2026-09-05', '2026-10-15', '2026-11-20'], 9.5), ent('D', ['2026-09-05'], 9.4), ent('E', ['2026-12-20'], 9.5)] };
const r = L.analizar(d, {}, cfg, HOY), x = r.influencia, q = a => x.personas.find(p => p.alias === a), f = (a, k) => L.analizar(d, { beneficiario: a }, cfg, HOY).ficha.practicas.find(p => p.clave === k);
assert.deepStrictEqual('ABCDEF'.split('').map(a => q(a).color), ['verde', 'rojo', 'verde', 'ambar', 'gris', 'gris']);
assert.deepStrictEqual([q('A').puntaje, q('A').reforzar], ['5 de 5', 'Nada pendiente']);
assert.strictEqual(f('B', 'entregas').si, 1, 'solo la entrega anterior a la última Hb: ni la del mismo día ni la posterior');
assert.deepStrictEqual([f('B', 'entregas').ok, f('B', 'visitas').ok, f('B', 'agua').ok, f('B', 'desague').ok, f('A', 'desague').ok, f('E', 'desague').ok], [false, false, false, false, true, null]);
assert.strictEqual(f('C', 'hierro').ok, true, 'terminó su esquema: no es una falta'); assert.strictEqual(q('C').sube, true, '10.8 a 11.3 es +0.5');
assert.deepStrictEqual([q('D').hbInicial, q('D').hbActual, q('D').cambio], [9.4, 10.2, 0.8]);
assert.deepStrictEqual([f('E', 'entregas').ok, f('E', 'visitas').ok, f('F', 'agua').ok], [null, null, null], 'en curso o sin dato no es falta');
assert.deepStrictEqual([f('A', 'visitas').ok, f('A', 'visitas').texto], [true, '8 de 8 visitas'], 'cumple solo con las 8, aunque la última Hb sea anterior');
assert.ok(x.factores.every(y => !y.claro && /Pocos|Todos|Nadie|Sin casos/.test(y.lectura)), 'con pocos casos no se concluye');
// Datos ficticios: el generador da +0.9 g/dL a quien toma hierro y nada a las comidas ni a la vivienda
const R = L.analizar(datosFicticios(), {}, cfg, HOY), y = R.influencia, g = k => y.factores.find(z => z.clave === k);
assert.strictEqual(g('hierro').claro, 1); assert.strictEqual(g('vivienda').claro, 0);
assert.strictEqual(y.total.n, R.resultados.conDosHb); assert.strictEqual(y.centros.reduce((s, c) => s + c.n, 0), y.total.n);
y.factores.forEach(z => assert.ok(z.siN + z.noN <= y.total.n));
assert.strictEqual(y.colores.reduce((s, c) => s + c.personas, 0), R.resumen.registrados);
assert.strictEqual(+y.total.sale.split(' ')[0], R.resultados.salieron); assert.strictEqual(+y.total.mejora.split(' ')[0], R.resultados.mejoraron);
['agua', 'vivienda', 'hierro'].forEach((k, i) => { const viejo = R.impacto.factores.filter(z => z.factor.startsWith(['Agua', 'Vivienda', 'Toma'][i])); assert.deepStrictEqual(viejo.map(z => [z.n, z.cambioProm]), [[g(k).siN, g(k).siCambio], [g(k).noN, g(k).noCambio]], 'igual que la pestaña Impacto: ' + k); });
const c1 = L.analizar(datosFicticios(), { ccpp: '2' }, cfg, HOY).influencia; assert.deepStrictEqual(c1.factores, y.porCentro['Anexo Ejemplo A'], 'filtro Ámbito = selector de centro');
// Sin hoja Alimentos (API anterior): no inventa "No recibió"
const sin = datosFicticios(); sin.version = 3; ['entregasAlimentos', 'columnasAlimentos'].forEach(k => delete sin[k]);
const z = L.analizar(sin, {}, cfg, HOY).influencia; assert.ok(!z.claves.includes('entregas') && !z.factores.some(k => k.clave === 'suma'));
if (process.argv[2]) console.table(y.factores.map(k => ({ f: k.corto, si: k.siN, c: k.siCambio, no: k.noN, cn: k.noCambio, l: k.lectura })));
console.log('OK influencia');
