/* Libro inventado (70 niños/as, 6 centros poblados) con las mismas columnas de los Sheets. Sirve para pruebas y capturas; ningún dato es real.
   node pruebas/datos_ficticios.js salida.json  -> JSON listo para window.DATOS_LOCALES['santa-lucia'] */
const fs = require('fs'), os = require('os'), path = require('path'), { payload } = require('./prueba_logica.js');
let s = 20261228; const az = () => (s = (s * 16807) % 2147483647) / 2147483647, uno = l => l[Math.floor(az() * l.length)];
const gauss = () => Math.sqrt(-2 * Math.log(az())) * Math.cos(6.2832 * az());
const F = n => ({ $fecha: new Date(Date.parse('2026-08-03') + n * 864e5).toISOString().slice(0, 10) }), DMA = n => F(n).$fecha.split('-').reverse().join('/');
const N = 'Alba Bruno Camila Dante Elena Fabio Gael Hilda Iker Julia Kiara Luz Mateo Nora Oscar Paz Quilla Rosa Saul Talia Urpi Vera Wayra Ximena Yaku Zoe'.split(' ');
const AP = ['Ficticio Ejemplo', 'Inventado Prueba', 'Muestra Demo'], C = [['1', 'Capital', 'Santa Lucía (capital)', 26], ['2', 'Caserio', 'Anexo Ejemplo A', 14], ['3', 'Caserio', 'Anexo Ejemplo B', 11], ['4', 'Caserio', 'Anexo Ejemplo C', 9], ['5', 'Caserio', 'Anexo Ejemplo D', 6], ['6', 'Caserio', 'Anexo Ejemplo E', 4]];
const per = [['dat_dni', 'dat_nombresapellidos', 'dat_edad_paciente', 'dat_tipo_Edad', 'dat_pseudonimo', 'dat_centropoblado', 'dat_direccion', 'dat_fecha', 'dat_dni_agente']];
const vis = [['vis_dni', 'vis_resp_dni', 'vis_prod_entregado_nro', 'vis_fecha_visita', 'vis_tamizaje_hmg_res', 'vis_vivienda_saludable', 'vis_agua_segura', 'vis_consume_sup', 'vis_consume_sup_no', 'vis_frecuencia_higado', 'vis_frecuencia_vaso', 'vis_frecuencia_sangresita']];
const viv = [['viv_dni', 'viv_abastecimientoagua', 'viv_serviciohigienico', 'viv_vivienda_saludable']];
const ali = ['alim_dni alim_fecha_nac alim_sexo alim_hb_inicial alim_hb_resultado alim_fecha_entrega_1 alim_entrega_1 alim_fecha_entrega_2 alim_entrega_2 alim_fecha_entrega_3 alim_entrega_3 alim_resultado_final'.split(' ')];
let i = 0;
C.forEach(c => { for (let k = 0; k < c[3]; k++, i++) {
  const dni = String(90000101 + i), alias = N[i % 26] + (i >= 26 ? ' ' + String.fromCharCode(65 + Math.floor(i / 26)) : ''), edad = 6 + Math.floor(az() * 26);
  const hierro = az() < .68, agua = az() < .7, comidas = az() < .45, nv = Math.min(8, 2 + Math.floor(az() * 9)), ne = Math.floor(az() * 4), casa = az() < .65, ini = Math.round((10 + .8 * gauss()) * 10) / 10;
  per.push([dni, N[i % 26] + ' ' + uno(AP), edad, 'Meses', alias, c[0], 'Jr. Ejemplo ' + (100 + i), F(0), '99000001']);
  const sube = .1 + (hierro ? .9 : 0) + ne * .15 + (agua ? .2 : 0) + (10 - ini) * .3 + .4 * gauss(), con2 = az() < .82;
  for (let n = 1; n <= nv; n++) { const t = n / nv, si = p => az() < (p ? .92 : .12);
    vis.push([dni, '99000001', 'Visita ' + n, F(5 + n * 17), n === 1 ? ini : n === nv && con2 ? Math.round((ini + sube * t) * 10) / 10 : '', casa ? 'Si' : 'No', si(agua) ? uno(['Agua hervida', 'Agua tratada']) : 'Otra fuente de agua',
      ...(si(hierro) ? ['Y', ''] : ['N', i % 9 === 0 ? 'a) No, terminó su esquema de 6 meses (ya completó su tratamiento).' : 'b) No recibe (nunca le han recetado o decidió no darle).']), si(comidas) ? 'b) De 3 a 5 veces por semana.' : 'd) Casi nunca.', 'e) No consume.', 'e) No consume.']); }
  viv.push([dni, uno(['1. Red publica dentro de la vivienda', '5. Pozo', '6. Rio, acequia, manantial o similar']), uno(['1. Red publica dentro de la vivienda', '4. Pozo ciego o negro letrina', '3. Pozo séptico']), casa ? 'Si' : 'No']);
  if (ne) ali.push([dni, '', uno(['FEMENINO', 'MASCULINO']), ini, '', ...[0, 1, 2].flatMap(e => e < ne ? [DMA(10 + e * 31), e % 2 ? '4 CHOCOLATES' : '3 PAPILLAS'] : ['', '']), '']);
} });
const hojas = { datos_personales: per, visitas: vis, datos_viviendas: viv, alimentos: ali, personal_responsable: [['resp_dni', 'resp_nombre_apellidos'], ['99000001', 'Agente Ficticio']], santa_lucia: [['anda_codigo', 'anda_categoria', 'anda_ccpp']].concat(C.map(c => c.slice(0, 3))) };
function datosFicticios() { const f = path.join(os.tmpdir(), 'fic_' + process.pid + '.json'); fs.writeFileSync(f, JSON.stringify(hojas)); const d = JSON.parse(JSON.stringify(payload(f, 'Ficticio'))); fs.unlinkSync(f); d.generado = '2026-12-28T15:00:00.000Z'; return d; }
module.exports = { datosFicticios };
if (require.main === module) fs.writeFileSync(process.argv[2], JSON.stringify(datosFicticios()));
