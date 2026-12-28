/* Prueba de la hoja Alimentos, el corte de la NTS 213 y los suplementos sin duplicar. Casos inventados.
   node pruebas/prueba_alimentos.js [tablas.json "Santa Lucía"]   (tablas.json: ver excel_a_json.py) */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { payload } = require('./prueba_logica.js');
const L = require('../js/logica.js');
const cfg = { FUENTE_HB: 'tamizaje', TOTAL_VISITAS: 8, DIAS_SIN_VISITA: 30, MEJORA_MIN_GDL: 0.5, AJUSTE_ALTITUD: 0.4 };
const HOY = '2026-12-27';
const libro = (hoja, cab, filas, visitas) => {
  const f = path.join(os.tmpdir(), 'alim_' + process.pid + '.json');
  const dni = i => String(40000001 + i);
  fs.writeFileSync(f, JSON.stringify({
    datos_personales: [['dat_dni', 'dat_pseudonimo', 'dat_nombresapellidos', 'dat_edad_paciente', 'dat_tipo_Edad', 'dat_centropoblado', 'dat_fecha', 'dat_dni_agente']]
      .concat(['A', 'B', 'C', 'D', 'E'].map((a, i) => [dni(i), a, 'Niño ' + a, 9, 'Meses', '1', { $fecha: '2026-08-10' }, '50000001'])),
    consumo_alimentos: [['alim_dni', 'alim_frecuencia_higado'], [dni(0), 'a) todos los días']],
    [hoja]: [cab].concat(filas, [cab.map(() => '')]),
    visitas: [['vis_dni', 'vis_prod_entregado_nro', 'vis_fecha_visita', 'vis_tamizaje_hmg_res', 'suplementos_entregados', 'suplementos_cantidad']].concat(visitas || []),
    personal_responsable: [['resp_dni', 'resp_nombre_apellidos'], ['50000001', 'Agente']],
    santa_lucia: [['anda_codigo', 'anda_categoria', 'anda_ccpp'], ['1', 'Capital', 'Centro']]
  }));
  const d = JSON.parse(JSON.stringify(payload(f, 'Prueba'))); fs.unlinkSync(f); return d;
};
const SL = 'alim_dni alim_distrito alim_fecha_nac alim_sexo alim_hb_inicial alim_hb_resultado alim_fecha_entrega_1 alim_entrega_1 alim_fecha_entrega_2 alim_entrega_2 alim_fecha_entrega_3 alim_entrega_3 alim_resultado_final_tamizaje'.split(' ');
const fila = (dni, hb, ents, fin) => [dni, 'SANTA', '10/11/2025', 'MASCULINO', hb, 'MODERADA', ...[0, 1, 2].flatMap(i => ents[i] || ['', '']), fin === undefined ? '' : fin];
const P = '3 PAPILLAS';
const tres = [['16/8/2026', P], ['17/09/2026', P], ['19/10/2026', P]];

// 1) Corte de la norma: 10.5 + 0.4 en 6-23 meses, 11 + 0.4 desde 24 meses, con la edad del día de la medición
const n = m => ({ tipo: 'nino', edadMeses: m, fechaRegistro: '2026-01-01' }), sev = (hb, b, f) => L.severidad(hb, L.umbrales(b, f || '2026-01-01', cfg));
assert.deepStrictEqual([10.9, 10.8, 9.9, 9.8, 7.4, 7.3].map(h => sev(h, n(12))), ['sin', 'leve', 'leve', 'moderada', 'moderada', 'severa']);
assert.deepStrictEqual([11.4, 11.3, 10.4, 10.3].map(h => sev(h, n(30))), ['sin', 'leve', 'leve', 'moderada']);
assert.strictEqual(sev(11, n(23)), 'sin'); assert.strictEqual(sev(11, n(23), '2026-03-01'), 'leve', 'al cumplir 24 meses cambia el corte');

// 2) Lectura, estados y cruce por DNI
const d = libro('Alimentos', SL, [
  fila('40000001', 8, tres), fila('40000002', 8, [['8/10/2026', P], ['7/11/2026', '']]), fila('40000003', 8, [['20/12/2026', '2 papillas y 1 chocolate']]),
  fila('40000004', 8, tres, 11.2), fila('49999999', 8, tres.slice(0, 1))
], [['40000001', 'Visita 1', { $fecha: '2026-08-10' }, 8.2, '', ''], ['40000001', 'Visita 2', { $fecha: '2026-09-20' }, '', 'Papillas', 3], ['40000001', 'Visita 3', { $fecha: '2026-11-30' }, '', 'Papillas', 2]]);
assert.strictEqual(d.hojas.consumo_alimentos, 'consumo_alimentos'); assert.strictEqual(d.hojas.entregas_alimentos, 'Alimentos');
assert.strictEqual(d.entregasAlimentos[0].entregas[0].fecha, '2026-08-16', 'día/mes/año sin cero');
assert.strictEqual(d.entregasAlimentos[1].entregas[0].fecha, '2026-10-08', 'no se invierte día y mes');
const r = L.analizar(d, {}, cfg, HOY), a = r.alimentos, q = x => a.filas.find(f => f.alias === x);
assert.strictEqual(a.personas, 4); assert.strictEqual(a.sinRegistro.ninos, 1); assert(r.revisar.some(x => x.dni === '49999999' && /Alimentos/.test(x.motivo)));
assert.strictEqual(q('A').estado, 'Falta último tamizaje'); assert.strictEqual(q('A').hbActual, null, 'sin tamizaje la Hb actual no se actualiza');
assert.strictEqual(q('B').estado, 'Atrasada'); assert.strictEqual(q('B').siguienteN, 2); assert.strictEqual(q('B').diasAtraso, 50);
assert.strictEqual(q('C').estado, 'Al día'); assert.deepStrictEqual(q('C').porProducto, { Papillas: 2, Chocolates: 1 });

// 3) Último tamizaje: actualiza la Hb actual en todo el dashboard solo cuando se llena
assert.strictEqual(q('D').hbActual, 11.2); assert.strictEqual(q('D').mejora, 3.2); assert.strictEqual(q('D').resultado, 'Sale de anemia');
assert.strictEqual(r.beneficiarios.find(b => b.alias === 'D').resultado, 'Sale de anemia'); assert.strictEqual(r.resultados.salieron, 1);
assert.strictEqual(r.beneficiarios.find(b => b.alias === 'C').resultado, 'Sin Hb', 'con el último tamizaje vacío nada cambia');
const pD = r.seguimiento.personas.find(p => p.alias === 'D'); assert.strictEqual(pD.hbEstado, 'Hb sin fecha'); assert(/Anotar la fecha/.test(pD.accion));
const conFecha = libro('Alimentos', SL.concat('alim_fecha_final_tamizaje'), [fila('40000001', 8, tres, '10,5 LEVE').concat('20/12/2026')], [['40000001', 'Visita 1', { $fecha: '2026-08-10' }, 8.2, '', '']]);
const rf = L.analizar(conFecha, {}, cfg, HOY); assert.strictEqual(rf.beneficiarios[0].hbActual, 10.5); assert.strictEqual(rf.beneficiarios[0].resultado, 'Sigue con anemia');
assert.strictEqual(rf.seguimiento.personas.find(p => p.alias === 'A').hbEstado, 'Al día');
assert.strictEqual(L.analizar(conFecha, { hasta: '2026-12-01' }, cfg, HOY).beneficiarios.find(b => b.alias === 'A').hbActual, 8.2, 'antes de la fecha del tamizaje sigue la Hb anterior');

// 4) Suplementos entregados: Alimentos + Visitas sin contar dos veces la misma entrega
const s = r.suplementos, tot = p => s.totales.find(t => t.producto === p).cantidad;
assert.strictEqual(s.repetidas, 1, 'la visita del 20/09 es la entrega del 17/09');
assert.strictEqual(tot('Papillas'), 9 + 2 + 3 + 2 + 9); assert.strictEqual(tot('Chocolates'), 1);
assert.strictEqual(s.beneficiarios, 4); assert.strictEqual(s.deAlimentos, 8);
const oct = L.analizar(d, { desde: '2026-10-01', hasta: '2026-10-31' }, cfg, HOY); assert.strictEqual(oct.suplementos.totales[0].cantidad, 9, 'respeta el periodo filtrado');

// 5) Otra localidad con sus propios nombres de columnas, y una fila por entrega
const uch = libro('ALIMENTOS ', ['Row ID', 'uch_dni_agente', 'uch_dni', 'Hemoglobina inicial', 'Fecha de entrega 1', 'Producto entregado 1', 'Cantidad entregada 1', 'fecha_entrega2', 'entrega2', 'Tamizaje final'],
  [['x', '50000001', '40000001', 9, '1/12/2026', 'Papillas', 4, '20/12/2026', '1 chocolate', '']]);
assert.deepStrictEqual(uch.entregasAlimentos[0].entregas.map(e => [e.fecha, e.items[0].producto, e.items[0].cantidad]), [['2026-12-01', 'Papillas', 4], ['2026-12-20', 'Chocolates', 1]]);
assert.strictEqual(uch.columnasAlimentos.dni, 'uch_dni'); assert.strictEqual(uch.columnasAlimentos.final, 'Tamizaje final'); assert.strictEqual(uch.entregasPorNino, 2);
const larga = libro('Alimentos', ['alim_dni', 'alim_fecha_entrega', 'alim_entrega'], [['40000001', '17/9/2026', P], ['40000001', '16/8/2026', P]]);
assert.deepStrictEqual(larga.entregasAlimentos[0].entregas.map(e => [e.n, e.fecha]), [[1, '2026-08-16'], [2, '2026-09-17']]);

// 6) Filtro por beneficiario y Apps Script anterior (sin la hoja)
r.beneficiarios.forEach(b => {
  const u = L.analizar(d, { beneficiario: b.id }, cfg, HOY); assert.strictEqual(u.alimentos.personas, q(b.alias) ? 1 : 0);
  assert.strictEqual(!!u.ficha.alimentos, !!q(b.alias)); if (q(b.alias)) assert.deepStrictEqual(u.ficha.alimentos, q(b.alias));
});
const viejo = Object.assign({}, d, { version: 3 }); ['entregasAlimentos', 'entregasPorNino', 'columnasAlimentos'].forEach(k => delete viejo[k]);
assert.strictEqual(L.analizar(viejo, {}, cfg, HOY).alimentos.personas, 0);

// 7) Con los datos exportados del Sheet
if (process.argv[2]) {
  const x = L.analizar(payload(process.argv[2], process.argv[3] || 'Prueba'), {}, cfg, HOY), z = x.alimentos;
  assert.strictEqual(z.porNumero.reduce((t, k) => t + k.personas, 0), z.personas); assert.strictEqual(z.porEstado.reduce((t, k) => t + k.personas, 0), z.personas);
  console.log({ personas: z.personas, entregas: z.entregas, productos: z.productos, sinRegistro: z.sinRegistro }); console.table(z.porEstado);
}
console.log('OK alimentos');
