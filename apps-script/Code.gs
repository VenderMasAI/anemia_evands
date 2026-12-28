/**
 * API del Dashboard de Anemia — un script por localidad (Santa Lucía, Uchiza, ...)
 * ---------------------------------------------------------------------------
 * Se pega ESTE MISMO archivo, sin cambios, en el Apps Script de cada Google Sheet.
 * Lee el Sheet al que está vinculado y devuelve un JSON con los datos del dashboard.
 *
 * Versión 5: lee también la hoja "Alimentos" (entregas de papillas y chocolates).
 * ATENCIÓN (desde la versión 3): el JSON incluye DNI, nombres y apellidos y dirección de los
 * beneficiarios, porque el dashboard es de uso exclusivo del personal del proyecto.
 * Solo se entregan a quien envía la CLAVE correcta. No comparta la contraseña.
 * No se envían datos del apoderado ni celulares.
 *
 * Seguridad:
 *  - La contraseña del equipo se guarda en Propiedades del script (CLAVE),
 *    nunca en el HTML ni en este archivo. Use la MISMA CLAVE en todas las localidades.
 *  - Las hojas se unen con un código interno: SHA-256(SAL + DNI), 10 caracteres.
 *    La SAL (distinta en cada script) también se guarda en Propiedades del script.
 *  - Tras 10 intentos fallidos en 10 minutos la API se bloquea 10 minutos.
 *
 * Tolerancia: las hojas se encuentran aunque cambien mayúsculas, tildes, guiones
 * o tengan errores de escritura conocidos (ej. "Presonal_responsable"). Si no
 * coincide el nombre, se reconoce la hoja por sus columnas (ej. la que tiene vis_dni).
 */

var VERSION_API = 5;

var CONFIG = {
  ZONA_HORARIA: 'America/Lima',
  MAX_FALLOS: 10
};

// ---------------------------------------------------------------- Endpoints

function doGet() {
  return json_({ ok: true, version: VERSION_API, mensaje: 'API del dashboard de anemia activa (versión ' + VERSION_API + '). Use POST con la clave.' });
}

function doPost(e) {
  try {
    var cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var props = PropertiesService.getScriptProperties();
    var clave = props.getProperty('CLAVE');
    var sal = props.getProperty('SAL');
    if (!clave || !sal) return json_({ ok: false, error: 'La API no está configurada (faltan CLAVE o SAL en Propiedades del script).' });

    var cache = CacheService.getScriptCache();
    var fallos = Number(cache.get('fallos') || 0);
    if (fallos >= CONFIG.MAX_FALLOS) return json_({ ok: false, error: 'Demasiados intentos. Espere 10 minutos.' });

    if (String(cuerpo.clave || '') !== clave) {
      cache.put('fallos', String(fallos + 1), 600);
      Utilities.sleep(800);
      return json_({ ok: false, error: 'Contraseña incorrecta.' });
    }

    var datos = construirPayload(leerHojas_(), opcionesGoogle_(sal));
    return json_({ ok: true, datos: datos });
  } catch (err) {
    return json_({ ok: false, error: 'Error en la API: ' + err.message });
  }
}

/** Ejecutar UNA vez desde el editor para crear la SAL (la CLAVE se pone a mano). */
function configurarSal() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SAL')) props.setProperty('SAL', Utilities.getUuid());
  Logger.log('SAL lista. Ahora agregue la propiedad CLAVE con la contraseña del equipo (la misma en todas las localidades).');
}

/** Prueba rápida desde el editor: muestra qué hojas encontró y cuántos registros lee. */
function probarLectura() {
  var d = construirPayload(leerHojas_(), opcionesGoogle_('prueba'));
  Logger.log('Hojas usadas: %s', JSON.stringify(d.hojas));
  Logger.log('Beneficiarios: %s | Visitas: %s | Centros poblados: %s | Agentes: %s',
    d.beneficiarios.length, d.visitas.length, d.ccpp.length, d.agentes.length);
  Logger.log('Hoja Alimentos: %s niños/as | columnas reconocidas: %s', d.entregasAlimentos.length, JSON.stringify(d.columnasAlimentos));
  Logger.log('OJO: esta prueba usa el código del editor. El dashboard usa el PUBLICADO: Implementar > Administrar implementaciones > lápiz > Nueva versión > Implementar.');
  Logger.log('Columnas de suplementos: %s | Avisos: %s', d.columnasSuplementos, JSON.stringify(d.avisos));
}

// ---------------------------------------------------------------- Lectura (Google)

function leerHojas_() {
  var hojas = {};
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (h) {
    hojas[h.getName()] = h.getLastRow() ? h.getDataRange().getValues() : [];
  });
  return hojas;
}

function opcionesGoogle_(sal) {
  return {
    hash: function (txt) { return hashHex_(sal + txt); },
    esFecha: function (v) { return Object.prototype.toString.call(v) === '[object Date]'; },
    isoFecha: function (v) { return isNaN(v.getTime()) ? null : Utilities.formatDate(v, CONFIG.ZONA_HORARIA, 'yyyy-MM-dd'); },
    ahora: new Date().toISOString(),
    distrito: SpreadsheetApp.getActiveSpreadsheet().getName()
  };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hashHex_(txt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, txt, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 10);
}

// ---------------------------------------------------------------- Lógica pura
// (sin servicios de Google: se prueba también en Node)

/** minúsculas, sin tildes, sin espacios/guiones extremos; espacios y guiones -> "_" */
function normalizar(s) {
  return String(s === null || s === undefined ? '' : s).trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s\-]+/g, '_');
}

/** Hojas que usa el dashboard: nombres aceptados (ya normalizados) y columnas que la identifican. */
var HOJAS = {
  datos_personales: { nombres: ['datos_personales', 'datos_personal', 'dato_personal', 'beneficiarios'], firma: ['dat_dni', 'dat_pseudonimo'] },
  visitas: { nombres: ['visitas', 'visita'], firma: ['vis_dni'] },
  datos_viviendas: { nombres: ['datos_viviendas', 'datos_vivienda', 'dato_vivienda', 'viviendas', 'vivienda'], firma: ['viv_dni'] },
  consumo_alimentos: { nombres: ['consumo_alimentos', 'consumo_alimento'], firma: ['alim_dni', 'alim_frecuencia_higado'] },
  // Entregas de alimentos (papillas, chocolates). Desde la versión 5. Cada localidad puede tener sus propias columnas: ver columnasEntregas().
  entregas_alimentos: { nombres: ['alimentos', 'alimento', 'entrega_alimentos', 'entregas_alimentos', 'entrega_de_alimentos', 'alimentos_entregados'], firma: ['alim_fecha_entrega_1'] },
  sesion_demostrativa: { nombres: ['sesion_demostrativa', 'sesiones_demostrativas', 'sesion'], firma: ['sesion_dat_dni'] },
  personal_responsable: { nombres: ['personal_responsable', 'presonal_responsable', 'personal_resposable', 'personal', 'agentes'], firma: ['resp_dni'] },
  catalogo: { nombres: [], firma: ['anda_codigo', 'anda_ccpp'] }   // hoja de centros poblados (santa_lucia, Uchiza, ...)
};

/** Elige qué hoja del libro corresponde a cada tabla. Devuelve { tablas, usadas, avisos }. */
function ubicarHojas(hojas) {
  var nombres = Object.keys(hojas);
  var cabeceras = {};
  nombres.forEach(function (n) { cabeceras[n] = ((hojas[n] || [])[0] || []).map(normalizar); });
  var tomadas = {}, tablas = {}, usadas = {}, avisos = [];
  Object.keys(HOJAS).forEach(function (clave) {
    var def = HOJAS[clave];
    var tieneFirma = function (n) { return def.firma.every(function (c) { return cabeceras[n].indexOf(c) >= 0; }); };
    var elegida = nombres.filter(function (n) { return !tomadas[n] && def.nombres.indexOf(normalizar(n)) >= 0 && tieneFirma(n); })[0] ||
      nombres.filter(function (n) { return !tomadas[n] && def.nombres.indexOf(normalizar(n)) >= 0; })[0] ||
      nombres.filter(function (n) { return !tomadas[n] && tieneFirma(n); })[0];
    if (elegida) { tomadas[elegida] = true; tablas[clave] = hojas[elegida]; usadas[clave] = elegida; }
    else {
      tablas[clave] = [];
      if (clave === 'entregas_alimentos') avisos.push('No se encontró la hoja "Alimentos" (entregas de papillas y chocolates).');
      else if (clave !== 'sesion_demostrativa') avisos.push('No se encontró la hoja de ' + clave.replace(/_/g, ' ') + ' (columna ' + def.firma[0] + ').');
    }
  });
  return { tablas: tablas, usadas: usadas, avisos: avisos };
}

function tabla(filas) {
  if (!filas || filas.length < 1) return { filas: [], col: function () { return -1; } };
  var cab = filas[0].map(normalizar);
  return {
    filas: filas.slice(1).filter(function (f) { return f.some(function (c) { return c !== '' && c !== null && c !== undefined; }); }),
    /** acepta uno o varios nombres posibles; devuelve el índice de la primera columna que exista */
    col: function () {
      for (var i = 0; i < arguments.length; i++) { var k = cab.indexOf(normalizar(arguments[i])); if (k >= 0) return k; }
      return -1;
    }
  };
}

function txt(f, i) { if (i < 0) return null; var v = f[i]; if (v === null || v === undefined) return null; v = String(v).trim(); return v === '' ? null : v; }
function num(f, i) { var v = txt(f, i); if (v === null) return null; var n = Number(v.replace(',', '.')); return isNaN(n) ? null : n; }
function bool(f, i) {
  if (i < 0) return null; var v = f[i];
  if (v === true || v === false) return v;
  v = normalizar(v === null || v === undefined ? '' : v);
  if (['true', 'si', 's', 'y', 'yes', 'verdadero', '1'].indexOf(v) >= 0) return true;
  if (['false', 'no', 'n', 'falso', '0'].indexOf(v) >= 0) return false;
  return null;
}
function dniTxt(f, i) {
  var v = txt(f, i); if (v === null) return null;
  v = v.replace(/\.0+$/, '').replace(/\D/g, '');
  if (v.length > 0 && v.length < 8) v = ('00000000' + v).slice(-8);
  return v || null;
}
function dniSospechoso(d) { return !d || !/^\d{8}$/.test(d) || /^(\d)\1{7}$/.test(d) || d === '12345678'; }
function codigoTxt(f, i) { var v = txt(f, i); return v === null ? null : v.replace(/\.0+$/, ''); }
function nroVisita(v) { if (v === null) return null; var m = String(v).match(/(\d+)/); return m ? Number(m[1]) : null; }
function dos(n) { return ('0' + n).slice(-2); }

/** Texto 'aaaa-mm-dd...' o 'a/b/aaaa...' -> partes. */
function partesFechaTexto(v) {
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return { iso: m[1] + '-' + dos(m[2]) + '-' + dos(m[3]) };
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) return { a: Number(m[1]), b: Number(m[2]), anio: m[3] };
  return null;
}

/** Compatibilidad: dd/mm/aaaa o aaaa-mm-dd -> 'aaaa-mm-dd' */
function fechaDesdeTexto(v) {
  var p = partesFechaTexto(v); if (!p) return null;
  if (p.iso) return p.iso;
  return p.anio + '-' + dos(p.b) + '-' + dos(p.a);
}

/**
 * Lector de fechas para todo el libro. Algunos Sheets (formularios en formato
 * mes/día y Sheet en formato día/mes) guardan "11/24/2026" como texto y convierten
 * "11/2/2026" en 11 de febrero. Se detecta el orden de los textos en todo el libro;
 * si son mes/día, las fechas con día ≤ 12 que el Sheet convirtió se corrigen (día<->mes).
 */
function crearLectorFechas(tablasFecha, opc) {
  var md = 0, dm = 0;
  tablasFecha.forEach(function (par) {
    var tb = par[0];
    par[1].forEach(function (i) {
      if (i < 0) return;
      tb.filas.forEach(function (f) {
        var v = f[i]; if (v === null || v === undefined || v === '' || opc.esFecha(v)) return;
        var p = partesFechaTexto(v); if (!p || p.iso) return;
        if (p.b > 12 && p.a <= 12) md++;
        if (p.a > 12 && p.b <= 12) dm++;
      });
    });
  });
  var ordenTexto = md > dm ? 'md' : 'dm';
  var lector = function (v) {
    if (v === null || v === undefined || v === '') return null;
    if (opc.esFecha(v)) {
      var iso = opc.isoFecha(v); if (!iso) return null;
      if (ordenTexto === 'md') {
        var d = Number(iso.slice(8, 10)), mes = Number(iso.slice(5, 7));
        if (d <= 12 && d !== mes) { lector.corregidas++; return iso.slice(0, 4) + '-' + dos(d) + '-' + dos(mes); }
      }
      return iso;
    }
    var p = partesFechaTexto(v); if (!p) return null;
    if (p.iso) return p.iso;
    var mesT = ordenTexto === 'md' ? p.a : p.b, diaT = ordenTexto === 'md' ? p.b : p.a;
    if (mesT > 12) { var x = mesT; mesT = diaT; diaT = x; }
    return p.anio + '-' + dos(mesT) + '-' + dos(diaT);
  };
  lector.corregidas = 0;
  lector.orden = ordenTexto;
  return lector;
}

/** "Papillas", "papilla", "PAPILLA" -> "Papillas"; "chocolate(s)" -> "Chocolates" */
function productoSuplemento(v) {
  if (v === null) return null;
  var n = normalizar(v);
  if (n.indexOf('papill') >= 0) return 'Papillas';
  if (n.indexOf('chocol') >= 0) return 'Chocolates';
  return v.charAt(0).toUpperCase() + v.slice(1);
}

/**
 * Reconoce las columnas de la hoja Alimentos aunque cada localidad use sus propios nombres
 * (ej. alim_fecha_entrega_1, uch_fecha_entrega1, "Fecha de entrega 1"). Devuelve índices; -1 = no existe.
 */
function columnasEntregas(cabecera) {
  var c = (cabecera || []).map(normalizar);
  var busca = function (si, no) { for (var i = 0; i < c.length; i++) if (c[i] && si.test(c[i]) && !(no && no.test(c[i]))) return i; return -1; };
  var exacta = function (n, si, no) { var k = c.indexOf(n); return k >= 0 ? k : busca(si, no); };
  var HB = '(hb|hmg|hemoglobina|tamizaje)';
  var o = {
    dni: exacta('alim_dni', /(^|_)dni(_|$)/, /apod|agente|resp/),
    fechaNac: exacta('alim_fecha_nac', /nacimiento|fecha_?(de_)?nac/),
    sexo: exacta('alim_sexo', /sexo|genero/),
    hbInicial: exacta('alim_hb_inicial', new RegExp(HB + '.*inici|inici.*' + HB), /fecha/),
    hbResultado: exacta('alim_hb_resultado', /(hb|hmg|hemoglobina)_(resultado|estado|diagnostico)|diagnostico|severidad/, /final|fecha/),
    final: exacta('alim_resultado_final_tamizaje', /final|ultimo_tamizaje/, /fecha/),
    fechaFinal: exacta('alim_fecha_final_tamizaje', /fecha.*(final|tamizaje)/),
    entregas: []
  };
  var nro = {};
  c.forEach(function (n, i) {
    if (!n || i === o.fechaFinal || i === o.final || !/entrega/.test(n)) return;
    var m = n.match(/(\d+)/), k = m ? Number(m[1]) : 1;
    var e = nro[k] = nro[k] || { n: k, fecha: -1, producto: -1, cantidad: -1 };
    var campo = /fecha/.test(n) ? 'fecha' : /cantidad|cant(_|$)/.test(n) ? 'cantidad' : 'producto';
    if (e[campo] < 0) e[campo] = i;
  });
  o.entregas = Object.keys(nro).map(function (k) { return nro[k]; }).sort(function (a, b) { return a.n - b.n; });
  return o;
}

/** "3 PAPILLAS" -> [{producto:'Papillas', cantidad:3}]; "2 papillas y 1 chocolate" -> dos productos. Vacío, "no" o "-" -> []. */
function itemsEntrega(v, cantidadAparte) {
  if (v === null || /^(no|ninguno|ninguna|nada|pendiente|-+|0)$/i.test(v)) return [];
  var out = [];
  v.split(/\s*(?:\+|,(?!\d)|;|\/|\s+y\s+)\s*/i).forEach(function (parte) {
    var m = parte.match(/\d+(?:[.,]\d+)?/), nombre = parte.replace(/\d+(?:[.,]\d+)?/, '').replace(/[()x:]+(?=\s|$)/gi, ' ').trim();
    if (!m && !nombre) return;
    out.push({ producto: nombre ? productoSuplemento(nombre) : 'Sin especificar', cantidad: m ? Number(m[0].replace(',', '.')) : null });
  });
  if (out.length === 1 && out[0].cantidad === null && cantidadAparte !== null) out[0].cantidad = cantidadAparte;
  return out;
}

/** Fechas de la hoja Alimentos: siempre día/mes/año (con o sin cero), sin la corrección día<->mes de los formularios. */
function fechaDMA(v, opc) {
  if (v === null || v === undefined || v === '') return null;
  if (opc.esFecha(v)) return opc.isoFecha(v);
  var p = partesFechaTexto(v); if (!p) return null;
  if (p.iso) return p.iso;
  return p.a >= 1 && p.a <= 31 && p.b >= 1 && p.b <= 12 ? p.anio + '-' + dos(p.b) + '-' + dos(p.a) : null;
}

/** Hoja Alimentos -> una ficha de entregas por DNI (si el DNI se repite en varias filas, se juntan sus entregas). */
function leerEntregas(filas, opc, id) {
  var tb = tabla(filas), c = columnasEntregas((filas || [])[0]), porDni = {}, lista = [], cab = (filas || [])[0] || [];
  var nombreCol = function (i) { return i < 0 ? null : String(cab[i]); };
  tb.filas.forEach(function (f) {
    var dni = dniTxt(f, c.dni); if (!dni) return;
    var hbTxt = txt(f, c.final), mHb = hbTxt === null ? null : hbTxt.match(/\d+(?:[.,]\d+)?/);
    var x = porDni[dni];
    if (!x) {
      x = porDni[dni] = { id: id(dni), dni: dni, fechaNac: null, sexo: null, hbInicial: null, hbResultado: null, hbFinal: null, finalTexto: null, fechaFinal: null, filas: 0, entregas: [] };
      lista.push(x);
    }
    x.filas++;
    var pon = function (k, v) { if (x[k] === null && v !== null) x[k] = v; };
    pon('fechaNac', c.fechaNac < 0 ? null : fechaDMA(f[c.fechaNac], opc)); pon('sexo', txt(f, c.sexo));
    pon('hbInicial', num(f, c.hbInicial)); pon('hbResultado', txt(f, c.hbResultado));
    if (hbTxt !== null) { x.finalTexto = hbTxt; x.hbFinal = mHb ? Number(mHb[0].replace(',', '.')) : null; x.fechaFinal = c.fechaFinal < 0 ? null : fechaDMA(f[c.fechaFinal], opc); }
    c.entregas.forEach(function (e) {
      var fTxt = txt(f, e.fecha), fe = e.fecha < 0 ? null : fechaDMA(f[e.fecha], opc), items = itemsEntrega(txt(f, e.producto), num(f, e.cantidad));
      if (fTxt === null && !items.length) return;
      x.entregas.push({ n: e.n, fecha: fe, fechaTexto: fe ? null : fTxt, items: items });
    });
  });
  lista.forEach(function (x) {
    if (x.filas > 1) x.entregas.sort(function (a, b) { return (a.fecha || '9').localeCompare(b.fecha || '9'); }).forEach(function (e, i) { e.n = i + 1; });
  });
  return {
    lista: lista, porNino: c.entregas.length,
    columnas: { dni: nombreCol(c.dni), fechaNac: nombreCol(c.fechaNac), sexo: nombreCol(c.sexo), hbInicial: nombreCol(c.hbInicial), hbResultado: nombreCol(c.hbResultado), final: nombreCol(c.final), fechaFinal: nombreCol(c.fechaFinal),
      entregas: c.entregas.map(function (e) { return { n: e.n, fecha: nombreCol(e.fecha), entrega: nombreCol(e.producto) }; }) }
  };
}

/**
 * Convierte las hojas del libro en el JSON del dashboard (con datos personales: solo tras validar la CLAVE).
 * hojas: { 'Nombre de hoja': [[cabecera...], [fila...], ...], ... }
 * opc: { hash(texto)->id, esFecha(v)->bool, isoFecha(v)->'aaaa-mm-dd', ahora, distrito }
 */
function construirPayload(hojas, opc) {
  var H = opc.hash;
  var ub = ubicarHojas(hojas);
  var t = ub.tablas;
  var avisos = ub.avisos.slice();
  var id = function (dni) { return dni ? H(dni) : null; };

  var cat = tabla(t.catalogo), pr = tabla(t.personal_responsable), dp = tabla(t.datos_personales), vs = tabla(t.visitas);
  var vv = tabla(t.datos_viviendas), ca = tabla(t.consumo_alimentos), sd = tabla(t.sesion_demostrativa);

  var F = crearLectorFechas([[dp, [dp.col('dat_fecha')]], [vs, [vs.col('vis_fecha_visita'), vs.col('dat_fecha')]],
    [vv, [vv.col('dat_fecha')]], [ca, [ca.col('dat_fecha')]], [sd, [sd.col('sesion_fecha')]]], opc);
  var fecha = function (f, i) { return i < 0 ? null : F(f[i]); };

  // Catálogo de centros poblados
  var ccpp = cat.filas.map(function (f) {
    return { codigo: codigoTxt(f, cat.col('anda_codigo')), categoria: txt(f, cat.col('anda_categoria')), nombre: txt(f, cat.col('anda_ccpp')) };
  }).filter(function (c) { return c.codigo; });

  // Agentes (personal responsable): se muestra su nombre, es personal de salud
  var agentes = pr.filas.map(function (f) {
    return { id: id(dniTxt(f, pr.col('resp_dni'))), nombre: txt(f, pr.col('resp_nombre_apellidos')), cobertura: codigoTxt(f, pr.col('resp_lugar_cobertura')) };
  }).filter(function (a) { return a.id; });

  // Beneficiarios
  var c = {
    dni: dp.col('dat_dni'), edad: dp.col('dat_edad_paciente'), tipo: dp.col('dat_tipo_edad'), alias: dp.col('dat_pseudonimo'),
    ccpp: dp.col('dat_centropoblado'), fecha: dp.col('dat_fecha'), agente: dp.col('dat_dni_agente'),
    sexo: dp.col('dat_sexo'), semanas: dp.col('dat_semanas_gestacion'),
    nombre: dp.col('dat_nombresapellidos', 'dat_nombres_apellidos', 'dat_nombre_apellidos'), direccion: dp.col('dat_direccion')
  };
  if (c.sexo < 0) avisos.push('No existe la columna dat_sexo: el análisis por sexo no está disponible.');
  var vistos = {};
  var beneficiarios = [];
  dp.filas.forEach(function (f) {
    var dni = dniTxt(f, c.dni);
    if (!dni) return;
    var b = {
      id: id(dni), dni: dni, nombre: txt(f, c.nombre), direccion: txt(f, c.direccion), alias: txt(f, c.alias) || '(sin alias)', edad: num(f, c.edad), unidadEdad: txt(f, c.tipo),
      ccpp: codigoTxt(f, c.ccpp), agente: id(dniTxt(f, c.agente)), fechaRegistro: fecha(f, c.fecha),
      sexo: txt(f, c.sexo), semanasGestacion: num(f, c.semanas), dniSospechoso: dniSospechoso(dni), duplicado: false
    };
    if (vistos[b.id]) { vistos[b.id].duplicado = true; return; }
    vistos[b.id] = b;
    beneficiarios.push(b);
  });

  // Visitas
  var cv = vs.col;
  var colSupProd = cv('suplementos_entregados', 'vis_suplementos_entregados', 'suplemento_entregado');
  var colSupCant = cv('suplementos_cantidad', 'vis_suplementos_cantidad', 'suplemento_cantidad');
  var visitas = vs.filas.map(function (f) {
    return {
      id: id(dniTxt(f, cv('vis_dni'))),
      n: nroVisita(txt(f, cv('vis_prod_entregado_nro'))) || nroVisita(txt(f, cv('vis_tamizaje_hmg_nro'))),
      fecha: fecha(f, cv('vis_fecha_visita')),
      registro: fecha(f, cv('dat_fecha')),
      agente: id(dniTxt(f, cv('vis_resp_dni'))),
      hbInicio: num(f, cv('vis_hmg_inicio')),
      hbTamizaje: num(f, cv('vis_tamizaje_hmg_res')),
      prodEntregado: bool(f, cv('vis_prod_entregado_res')),
      viviendaLimpia: bool(f, cv('vis_vivienda_limpia_res')),
      viviendaSaludable: bool(f, cv('vis_vivienda_saludable')),
      agua: txt(f, cv('vis_agua_segura')),
      consumeSup: bool(f, cv('vis_consume_sup')),
      supMotivo: txt(f, cv('vis_consume_sup_si')),
      supPresentacion: txt(f, cv('vis_consume_sup_si_presen')),
      supNoMotivo: txt(f, cv('vis_consume_sup_no')),
      supNoDetalle: txt(f, cv('vis_consume_sup_no_detalle')),
      consumeAlimentos: bool(f, cv('vis_alimento_consumo')),
      suplementoProducto: productoSuplemento(txt(f, colSupProd)),
      suplementoCantidad: num(f, colSupCant),
      frec: {
        higado: txt(f, cv('vis_frecuencia_higado')), bazo: txt(f, cv('vis_frecuencia_vaso', 'vis_frecuencia_bazo')),
        sangrecita: txt(f, cv('vis_frecuencia_sangresita', 'vis_frecuencia_sangrecita')), menestras: txt(f, cv('vis_frecuencia_menestras'))
      }
    };
  }).filter(function (v) { return v.id; });
  // Visitas cuyo DNI no está en datos personales: se envía el DNI para poder ubicarlas en el Sheet
  var dniSinRegistro = {};
  vs.filas.forEach(function (f) { var d = dniTxt(f, cv('vis_dni')); if (d && !vistos[id(d)]) dniSinRegistro[id(d)] = d; });

  // Entregas de alimentos
  var ent = leerEntregas(t.entregas_alimentos, opc, id);
  ent.lista.forEach(function (x) { if (!vistos[x.id]) dniSinRegistro[x.id] = x.dni; delete x.dni; });
  if (ub.usadas.entregas_alimentos) {
    var faltan = [];
    if (!ent.columnas.dni) faltan.push('DNI'); if (!ent.porNino) faltan.push('entregas'); if (!ent.columnas.hbInicial) faltan.push('Hb inicial'); if (!ent.columnas.final) faltan.push('resultado final del tamizaje');
    if (faltan.length) avisos.push('En la hoja "' + ub.usadas.entregas_alimentos + '" no se reconoció la columna de: ' + faltan.join(', ') + '.');
  }

  // Viviendas (línea de base)
  var viviendas = vv.filas.map(function (f) {
    return {
      id: id(dniTxt(f, vv.col('viv_dni'))), tenencia: txt(f, vv.col('viv_vivienda')), agua: txt(f, vv.col('viv_abastecimientoagua')),
      saneamiento: txt(f, vv.col('viv_serviciohigienico')), viviendaSaludable: bool(f, vv.col('viv_vivienda_saludable')), fecha: fecha(f, vv.col('dat_fecha'))
    };
  }).filter(function (v) { return v.id; });

  // Consumo de alimentos (línea de base)
  var alimentos = ca.filas.map(function (f) {
    return {
      id: id(dniTxt(f, ca.col('alim_dni'))), mercado: txt(f, ca.col('alim_mercado')),
      frec: { higado: txt(f, ca.col('alim_frecuencia_higado')), bazo: txt(f, ca.col('alim_frecuencia_vaso', 'alim_frecuencia_bazo')),
        sangrecita: txt(f, ca.col('alim_frecuencia_sangresita', 'alim_frecuencia_sangrecita')),
        hojasVerdes: txt(f, ca.col('alim_frecuencia_hojas verdes', 'alim_frecuencia_hojas_verdes')), menestras: txt(f, ca.col('alim_frecuencia_menestras')) },
      fecha: fecha(f, ca.col('dat_fecha'))
    };
  }).filter(function (v) { return v.id; });

  // Sesiones demostrativas
  var sesiones = sd.filas.map(function (f) {
    return { id: id(dniTxt(f, sd.col('sesion_dat_dni'))), fecha: fecha(f, sd.col('sesion_fecha')), hb: num(f, sd.col('sesion_hemoglobina')) };
  }).filter(function (s) { return s.id; });

  if (F.corregidas) avisos.push('Se corrigieron ' + F.corregidas + ' fechas con día y mes invertidos (el formulario escribe mes/día y el Sheet usa día/mes). ' +
    'Para evitarlo: en el Sheet, Archivo → Configuración → Configuración regional = Estados Unidos.');

  return {
    version: VERSION_API, distrito: opc.distrito, generado: opc.ahora, avisos: avisos, hojas: ub.usadas,
    dniSinRegistro: dniSinRegistro,
    columnasSuplementos: colSupProd >= 0 && colSupCant >= 0,
    ccpp: ccpp, agentes: agentes, beneficiarios: beneficiarios, visitas: visitas,
    viviendas: viviendas, alimentos: alimentos, sesiones: sesiones,
    entregasAlimentos: ent.lista, entregasPorNino: ent.porNino, columnasAlimentos: ub.usadas.entregas_alimentos ? ent.columnas : null
  };
}

// Para pruebas en Node (no afecta a Apps Script)
if (typeof module !== 'undefined') module.exports = { construirPayload: construirPayload, fechaDesdeTexto: fechaDesdeTexto, ubicarHojas: ubicarHojas, normalizar: normalizar,
  columnasEntregas: columnasEntregas, itemsEntrega: itemsEntrega };
