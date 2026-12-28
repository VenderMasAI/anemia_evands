/* Interfaz del dashboard de anemia (varias localidades). Requiere config.js, logica.js, Chart.js y SheetJS. */
(function () {
  'use strict';
  var CFG = window.CONFIG;
  var L = window.Logica;
  var COLOR = { bueno: '#0aac23', leve: '#fbb315', moderada: '#f18a59', severa: '#dc3c3d', serie1: '#257de0', serie2: '#f47230', texto: '#191919', texto2: '#666666', rejilla: '#eceef1' };
  var COLOR_SEV = { sin: COLOR.bueno, leve: COLOR.leve, moderada: COLOR.moderada, severa: COLOR.severa };
  var PESTANAS = ['resumen', 'influye', 'beneficiarios', 'resultados', 'evolucion', 'impacto', 'agentes', 'alertas', 'revisar', 'comova', 'tratamiento', 'alimentos', 'semana'];
  var TABLERO_DE = { comova: 'seguimiento', tratamiento: 'seguimiento', alimentos: 'seguimiento', semana: 'seguimiento' };   // las demás son de 'impacto'
  var ultimaPestana = { impacto: 'resumen', seguimiento: 'comova' };
  var NOMBRE_PESTANA = { resumen: 'Resumen', influye: 'Qué influyó', beneficiarios: 'Beneficiarios', resultados: 'Resultados', evolucion: 'Evolución', impacto: 'Impacto', agentes: 'Agentes', alertas: 'Alertas', revisar: 'Revisar datos' };
  var datos = null, resultado = null, graficos = {}, tablas = {}, pestana = 'resumen', imprimiendo = false, animOrig = null;
  var tableroRestaurado = false;
  var cache = {};           // datos ya descargados por localidad (no se mezclan)
  var LOCS = CFG.LOCALIDADES || [];
  var loc = LOCS[0];
  var $ = function (s) { return document.querySelector(s); };

  function configurada(l) { return !!(window.DATOS_LOCALES && window.DATOS_LOCALES[l.id]) || (!!l.API_URL && l.API_URL.indexOf('https://') === 0); }
  function cfgLocal() { return Object.assign({}, CFG, { DISTRITO: loc.nombre, ALTITUD_MSNM: loc.ALTITUD_MSNM, AJUSTE_ALTITUD: loc.AJUSTE_ALTITUD || 0 }); }

  // ------------------------------------------------------------ Selector de localidad
  $('#localidades').innerHTML = LOCS.map(function (l) {
    return '<button type="button" role="tab" data-loc="' + esc(l.id) + '">' + esc(l.nombre) + (configurada(l) ? '' : ' <small>(por configurar)</small>') + '</button>';
  }).join('');
  document.querySelectorAll('#localidades button').forEach(function (b) {
    b.addEventListener('click', function () { seleccionarLocalidad(b.dataset.loc); });
  });

  // ------------------------------------------------------------ Acceso y carga
  function pedirDatos(l, clave) {
    if (window.DATOS_LOCALES && window.DATOS_LOCALES[l.id]) return Promise.resolve({ ok: true, datos: window.DATOS_LOCALES[l.id] });
    if (!configurada(l)) return Promise.resolve({ ok: false, sinConfigurar: true, error: 'Falta configurar la API de ' + l.nombre + ' en js/config.js.' });
    return fetch(l.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ clave: clave }) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'No se pudo conectar con la API de ' + l.nombre + '. Revise su internet o la URL de Apps Script.' }; });
  }

  /** La contraseña se valida con la primera localidad configurada; luego se usa la misma para las demás. */
  function entrar(clave) {
    var primera = LOCS.filter(configurada)[0];
    if (!primera) { $('#login-error').textContent = 'Ninguna localidad tiene API_URL en js/config.js.'; return Promise.resolve(); }
    var btn = $('#btn-entrar'); btn.disabled = true; btn.textContent = 'Cargando…';
    $('#login-error').textContent = '';
    return pedirDatos(primera, clave).then(function (r) {
      btn.disabled = false; btn.textContent = 'Entrar';
      if (!r.ok) { $('#login-error').textContent = r.error || 'Error desconocido.'; sessionStorage.removeItem('clave'); mostrarLogin(); return; }
      sessionStorage.setItem('clave', clave);
      cache[primera.id] = { datos: r.datos, hora: new Date() };
      $('#login').hidden = true; $('#app').hidden = false;
      var guardada = sessionStorage.getItem('localidad');
      seleccionarLocalidad(LOCS.some(function (l) { return l.id === guardada; }) ? guardada : primera.id);
    });
  }
  function mostrarLogin() { $('#login').hidden = false; $('#app').hidden = true; }

  function avisoLocalidad(html) {
    resultado = null;
    $('#contenido').hidden = true; $('#aviso-localidad').hidden = false;
    $('#aviso-localidad').innerHTML = html;
    $('#info-datos').textContent = '';
  }

  function seleccionarLocalidad(id, forzar) {
    loc = LOCS.filter(function (l) { return l.id === id; })[0] || LOCS[0];
    sessionStorage.setItem('localidad', loc.id);
    document.querySelectorAll('#localidades button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.loc === loc.id); });
    document.querySelectorAll('.js-distrito').forEach(function (e) { e.textContent = loc.nombre; });
    document.title = 'Anemia · ' + loc.nombre;
    if (!configurada(loc)) {
      avisoLocalidad('<div class="tarjeta aviso-amable"><h2>' + esc(loc.nombre) + ' todavía no está conectado</h2>' +
        '<p>Cuando el Google Sheet de ' + esc(loc.nombre) + ' tenga su Apps Script publicado, pegue su URL en <code>js/config.js</code> ' +
        '(campo <code>API_URL</code> de ' + esc(loc.nombre) + ') y vuelva a subir ese archivo. Los pasos están en el README, sección "Agregar Uchiza".</p>' +
        '<p class="nota">Los datos de cada localidad se leen de su propio Sheet y nunca se mezclan.</p></div>');
      return Promise.resolve();
    }
    if (cache[loc.id] && !forzar) { mostrarDatos(cache[loc.id]); return Promise.resolve(); }
    avisoLocalidad('<div class="tarjeta aviso-amable"><p>Cargando datos de ' + esc(loc.nombre) + '…</p></div>');
    var pedido = loc;
    return pedirDatos(loc, sessionStorage.getItem('clave')).then(function (r) {
      if (pedido !== loc) return;                    // el usuario ya cambió de localidad
      if (!r.ok) {
        avisoLocalidad('<div class="tarjeta aviso-amable"><h2>No se pudieron cargar los datos de ' + esc(loc.nombre) + '</h2><p>' + esc(r.error) + '</p>' +
          (/contrase/i.test(r.error || '') ? '<p class="nota">La propiedad CLAVE del Apps Script de ' + esc(loc.nombre) + ' debe ser igual a la de las otras localidades.</p>' : '') +
          '<p><button type="button" class="sec" id="btn-reintentar">Reintentar</button></p></div>');
        $('#btn-reintentar').addEventListener('click', function () { seleccionarLocalidad(loc.id, true); });
        return;
      }
      cache[loc.id] = { datos: r.datos, hora: new Date() };
      mostrarDatos(cache[loc.id]);
    });
  }

  function mostrarDatos(c) {
    datos = c.datos;
    $('#aviso-localidad').hidden = true; $('#contenido').hidden = false;
    iniciarFiltros();
    refrescar();
    if (!tableroRestaurado) { tableroRestaurado = true; if (sessionStorage.getItem('tablero') === 'seguimiento') irA('comova'); else mostrarTablero('impacto'); }
  }

  $('#form-login').addEventListener('submit', function (e) { e.preventDefault(); entrar($('#clave').value); });
  $('#btn-salir').addEventListener('click', function () { sessionStorage.removeItem('clave'); cache = {}; datos = null; $('#clave').value = ''; mostrarLogin(); });
  $('#btn-actualizar').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Recargando…';
    seleccionarLocalidad(loc.id, true).then(function () { b.disabled = false; b.textContent = '↻ Recargar datos'; });
  });
  $('#btn-imprimir').addEventListener('click', imprimirInforme);

  // ------------------------------------------------------------ Filtros
  function opciones(sel, lista) {
    sel.innerHTML = lista.map(function (o) { return '<option value="' + esc(o.valor) + '">' + esc(o.texto) + '</option>'; }).join('');
  }
  function iniciarFiltros() {
    var base = L.analizar(datos, {}, cfgLocal());
    var centros = base.opciones.centros;
    var cap = centros.filter(function (c) { return c.capital; })[0];
    var lista = [{ valor: 'todos', texto: 'Todo el distrito' }];
    if (cap) lista.push({ valor: 'capital', texto: cap.texto.replace(/\s*\(capital.*\)/i, '') + ' (capital)' });
    if (centros.some(function (c) { return !c.capital; })) lista.push({ valor: 'anexos', texto: 'Solo anexos y centros poblados' });
    lista = lista.concat(centros.filter(function (c) { return !c.capital; }).sort(function (a, b) { return a.texto.localeCompare(b.texto); })
      .map(function (c) { return { valor: c.valor, texto: '· ' + c.texto + ' (' + c.beneficiarios + ')' }; }));
    opciones($('#f-ccpp'), lista);
    opciones($('#f-agente'), [{ valor: 'todos', texto: 'Todos' }].concat(base.opciones.agentes));
    opciones($('#f-benef'), [{ valor: 'todos', texto: 'Todos' }]);
    $('#f-ccpp').title = 'Solo se listan los centros poblados y anexos con beneficiarios registrados (' + centros.length + ').';
  }
  function filtrosActuales() {
    return { beneficiario: $('#f-benef').value || 'todos', ccpp: $('#f-ccpp').value, tipo: $('#f-tipo').value, agente: $('#f-agente').value, desde: $('#f-desde').value || null, hasta: $('#f-hasta').value || null };
  }
  function textoFiltros() {
    var f = filtrosActuales(), sel = function (id) { var s = $(id); return s.options[s.selectedIndex] ? s.options[s.selectedIndex].text.replace(/^·\s*/, '') : ''; };
    var p = [loc.nombre + ': ' + sel('#f-ccpp'), 'Beneficiario: ' + sel('#f-benef'), 'Grupo: ' + sel('#f-tipo'), 'Agente: ' + sel('#f-agente')];
    if (f.desde || f.hasta) p.push('Visitas ' + (f.desde ? 'desde ' + fecha(f.desde) + ' ' : '') + (f.hasta ? 'hasta ' + fecha(f.hasta) : ''));
    return p.join(' · ');
  }
  $('#filtros').addEventListener('change', refrescar);
  $('#btn-limpiar').addEventListener('click', function () { $('#filtros').reset(); refrescar(); });

  /** La lista de beneficiarios sigue a los demás filtros; conserva al elegido mientras siga en la lista. */
  function actualizarBeneficiarios() {
    var s = $('#f-benef'), antes = s.value || 'todos', lista = resultado.opciones.beneficiarios;
    opciones(s, [{ valor: 'todos', texto: 'Todos (' + lista.length + ')' }].concat(lista));
    var sigue = lista.some(function (o) { return o.valor === antes; });
    s.value = sigue ? antes : 'todos';
    return sigue || antes === 'todos';
  }
  function irA(tab) { var b = document.querySelector('.pestanas button[data-tab="' + tab + '"]'); if (b) b.click(); }

  document.querySelectorAll('.pestanas button').forEach(function (b) {
    b.addEventListener('click', function () {
      pestana = b.dataset.tab;
      mostrarTablero(TABLERO_DE[pestana] || 'impacto');
      document.querySelectorAll('.pestanas button').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      document.querySelectorAll('.panel').forEach(function (p) { p.hidden = p.id !== 'tab-' + pestana; });
      dibujar();
    });
  });

  // ------------------------------------------------------------ Interruptor Impacto | Seguimiento (mismos datos y filtros)
  function mostrarTablero(t) {
    ultimaPestana[t] = pestana;
    sessionStorage.setItem('tablero', t);
    document.querySelectorAll('.tableros button').forEach(function (x) { x.setAttribute('aria-selected', x.dataset.tablero === t); });
    document.querySelectorAll('.pestanas').forEach(function (n) { n.hidden = n.dataset.de !== t; });
  }
  document.querySelectorAll('.tableros button').forEach(function (b) {
    b.addEventListener('click', function () { irA(ultimaPestana[b.dataset.tablero]); });
  });

  function refrescar() {
    resultado = L.analizar(datos, filtrosActuales(), cfgLocal());
    if (!actualizarBeneficiarios()) resultado = L.analizar(datos, filtrosActuales(), cfgLocal());
    var fi = resultado.ficha;
    $('#benef-elegido').innerHTML = fi ? '<span><b>' + esc(fi.alias) + '</b> · ' + fi.visitas + '/' + CFG.TOTAL_VISITAS + ' visitas · ' + chip(fi.resultado) + '</span>' +
      '<button type="button" class="mini" data-ir="resumen">Ver ficha</button><button type="button" class="mini" data-todos="1">Ver todos</button>' : '';
    var g = new Date(datos.generado), gen = isNaN(g) ? '—' : g.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
    var ultima = (datos.visitas || []).map(function (v) { return v.fecha || ''; }).sort().pop();
    $('#info-datos').innerHTML = '<b>Última actualización:</b> ' + esc(gen) + ' · última visita registrada: ' + esc(fecha(ultima)) +
      ' · referencia para alertas: ' + esc(fecha(resultado.fechaReferencia));
    $('#n-alertas').textContent = resultado.alertas.length || '';
    $('#n-revisar').textContent = resultado.revisar.length || '';
    $('#n-semana').textContent = resultado.seguimiento.accion.length || '';
    $('#n-alimentos').textContent = resultado.alimentos.atrasadas || '';
    $('#pie-criterios').textContent = textoCortes();
    dibujar();
  }

  var DIBUJO = function () { return { resumen: pResumen, influye: pInfluye, beneficiarios: pBeneficiarios, resultados: pResultados, evolucion: pEvolucion, impacto: pImpacto, agentes: pAgentes, alertas: pAlertas, revisar: pRevisar, comova: pComoVa, tratamiento: pTratamiento, alimentos: pAlimentos, semana: pSemana }; };
  function dibujar() {
    $('#benef-elegido').hidden = !resultado.ficha || pestana === 'resumen';
    Object.keys(graficos).forEach(function (k) { graficos[k].destroy(); });
    graficos = {}; tablas = {};
    // con un beneficiario elegido el informe es solo su ficha
    if (imprimiendo && !resultado.ficha) PESTANAS.forEach(function (p) { DIBUJO()[p](); });
    else if (imprimiendo) pResumen();
    else DIBUJO()[pestana]();
  }

  // ------------------------------------------------------------ Imprimir informe (PDF) con los filtros aplicados
  function imprimirInforme() {
    if (!resultado) return;
    imprimiendo = true;
    document.body.classList.add('imprimiendo');
    $('#cab-informe').innerHTML = '<h1>' + (resultado.ficha ? 'Ficha de beneficiario' : 'Informe de seguimiento de anemia') + ' · ' + esc(loc.nombre) + ' (' + esc(CFG.PROVINCIA || '') + ')</h1>' +
      '<p>' + esc(textoFiltros()) + '</p><p>Generado el ' + esc(new Date().toLocaleString('es-PE')) + ' · datos del Sheet al ' + esc(new Date(datos.generado).toLocaleString('es-PE')) + '</p><p><b>Contiene datos personales: uso exclusivo del personal del proyecto.</b></p>';
    if (window.Chart) { animOrig = Chart.defaults.animation; Chart.defaults.animation = false; }
    document.querySelectorAll('.panel').forEach(function (p) { p.hidden = !!resultado.ficha && p.id !== 'tab-resumen'; });
    dibujar();
    setTimeout(function () { window.print(); }, 400);
  }
  window.addEventListener('afterprint', function () {
    if (!imprimiendo) return;
    imprimiendo = false;
    document.body.classList.remove('imprimiendo');
    if (window.Chart && animOrig) Chart.defaults.animation = animOrig;
    document.querySelectorAll('.panel').forEach(function (p) { p.hidden = p.id !== 'tab-' + pestana; });
    dibujar();
  });
  // ------------------------------------------------------------ Formato
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n1(x) { return x === null || x === undefined ? '—' : Number(x).toLocaleString('es-PE', { maximumFractionDigits: 1 }); }
  function p1(x) { return x === null || x === undefined ? '—' : n1(x) + ' %'; }
  function fecha(iso) { if (!iso) return '—'; var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }

  // ------------------------------------------------------------ Componentes
  function kpis(lista) {
    return '<div class="kpis">' + lista.map(function (k) {
      return '<div class="kpi"><div class="etiqueta">' + esc(k[0]) + '</div><div class="valor">' + esc(k[1]) + '</div>' + (k[2] ? '<div class="detalle">' + esc(k[2]) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function tarjetaGrafico(id, titulo, nota, leyenda, alto) {
    return '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>' + esc(titulo) + '</h2>' + (nota ? '<p class="nota">' + nota + '</p>' : '') + '</div>' +
      '<div class="botones"><button class="mini" data-png="' + id + '" title="Descargar imagen">PNG</button>' + botonesDatos(id) + '</div></div>' +
      '<div class="lienzo' + (alto === true ? ' alto' : '') + '"' + (typeof alto === 'number' ? ' style="height:' + alto + 'px"' : '') + '><canvas id="' + id + '" role="img" aria-label="' + esc(titulo) + '"></canvas></div>' +
      (leyenda ? '<div class="leyenda">' + leyenda.map(function (l) { return '<span><i style="background:' + l[1] + '"></i>' + esc(l[0]) + '</span>'; }).join('') + '</div>' : '') + '</div>';
  }
  function botonesDatos(id) { return '<button class="mini" data-xlsx="' + id + '">Excel</button><button class="mini" data-csv="' + id + '">CSV</button>'; }
  function chip(v) { return '<span class="estado" style="--c:' + colorEstado(v) + '">' + esc(v) + '</span>'; }
  /** Columnas que identifican al beneficiario en todas las tablas. Con un Apps Script anterior a la v3 solo llega el alias. */
  function colsPersona() {
    var con = (datos.version || 0) >= 3;
    return (con ? [['dni', 'DNI'], ['nombre', 'Nombres y apellidos']] : []).concat([['alias', 'Alias'], ['centro', 'Centro poblado']], con ? [['direccion', 'Dirección', 'largo']] : []);
  }
  function avisoVersion() {
    return (datos.version || 0) >= 3 ? '' : '<div class="aviso">Para ver <b>DNI, nombres y dirección</b> en las tablas falta publicar el Code.gs nuevo en el Apps Script de ' + esc(loc.nombre) + ' (README, sección B).</div>';
  }
  /** cols: [[clave, título, tipo('num'|'pct'|'fecha'|'sev'|undefined)]] */
  function tarjetaTabla(id, titulo, cols, filas, nota) {
    tablas[id] = { titulo: titulo, cols: cols, filas: filas };
    var cuerpo = filas.length ? '<div class="tabla-env"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      filas.map(function (f) {
        return '<tr' + (f._total ? ' class="total"' : '') + '>' + cols.map(function (c) {
          var v = f[c[0]];
          if (c[2] === 'num') return '<td class="num">' + n1(v) + '</td>';
          if (c[2] === 'pct') return '<td class="num">' + p1(v) + '</td>';
          if (c[2] === 'fecha') return '<td>' + fecha(v) + '</td>';
          if (c[2] === 'avance') {
            var tot = CFG.TOTAL_VISITAS || 8, pv = Math.min(100, 100 * (v || 0) / tot);
            return '<td class="avance"><span class="barra"><i style="width:' + pv + '%;background:' + (v >= tot ? COLOR.bueno : COLOR.serie1) + '"></i></span> ' + (v || 0) + '/' + tot + '</td>';
          }
          if (c[2] === 'marca') return '<td class="marca ' + (v === 'Sí' ? 'si' : v === 'No' ? 'no' : '') + '">' + (v === 'Sí' ? '✓ Sí' : v === 'No' ? '✗ No' : '–') + '</td>';
          if (c[2] === 'ver') return '<td><button type="button" class="enlace" data-benef="' + esc(f.id) + '" title="Ver su ficha">' + esc(v) + '</button></td>';
          if (c[2] === 'largo' || c[2] === 'motivo') return '<td class="' + c[2] + '">' + esc(v === null || v === undefined ? '—' : v) + '</td>';
          if (c[2] === 'sev') return '<td>' + (v ? '<span class="estado" style="--c:' + colorEstado(v) + '">' + esc(v) + '</span>' : '—') + '</td>';
          return '<td>' + esc(v === null || v === undefined ? '—' : v) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="vacio">Sin registros con los filtros actuales.</p>';
    return '<div class="tarjeta' + (filas.length > 15 ? ' larga' : '') + '"><div class="tarjeta-cab"><div><h2>' + esc(titulo) + '</h2>' + (nota ? '<p class="nota">' + nota + '</p>' : '') + '</div>' +
      '<div class="botones"><button class="mini" data-pngt="' + id + '" title="Descargar la tabla como imagen">PNG</button>' + botonesDatos(id) + '</div></div>' + cuerpo + '</div>';
  }
  /** Criterio de anemia en palabras, con los valores de config.js y el ajuste de la localidad abierta. */
  function textoCortes() {
    var K = Object.assign({}, L.CORTES, CFG.CORTES || {}), aj = loc.AJUSTE_ALTITUD || 0, c = function (k) { return n1(K[k].anemia + aj); };
    return 'Anemia según la ' + NORMA_TXT + (aj ? ', con ajuste de ' + n1(aj) + ' g/dL por altitud (' + loc.nombre + ', ' + loc.ALTITUD_MSNM + ' msnm)' : '') + ': Hb medida menor de ' + c('ninos6a23') + ' g/dL de 6 a 23 meses, de ' +
      c('ninos24a59') + ' de 24 a 59 meses y de ' + c('gestante') + ' en gestantes (2.º trimestre ' + c('gestante2T') + '). Severa: menor de ' + n1(K.severaBajo + aj) + '.';
  }
  function avisoAlimentos() {
    var a = resultado.alimentos, x = a.sinRegistro;
    if (!a.version) return '<div class="aviso"><b>Las entregas de la hoja Alimentos aún no llegan al dashboard.</b> La API publicada de ' + esc(loc.nombre) + ' responde con ' + (a.versionApi ? 'la versión ' + esc(a.versionApi) : 'una versión antigua') + ' del Code.gs y se necesita la 5. ' +
      'Guardar el código o ejecutar <b>probarLectura</b> no cambia lo publicado. En el Apps Script de ' + esc(loc.nombre) + ':<ol><li><b>Implementar → Administrar implementaciones</b>.</li><li>En la implementación activa, lápiz ✏ → <b>Versión: Nueva versión</b> → <b>Implementar</b>. No use «Nueva implementación»: crea otra URL.</li>' +
      '<li>Vuelva aquí y pulse <b>↻ Recargar datos</b>.</li></ol>Si el aviso sigue, la URL de esa implementación no es la misma que <code>API_URL</code> en <code>js/config.js</code>.</div>';
    if (!a.hayHoja) return '<div class="aviso">No se encontró la hoja <b>Alimentos</b> en el Google Sheet de ' + esc(loc.nombre) + '.</div>';
    return x.ninos ? '<div class="aviso">' + plural(x.ninos, 'niño/a de la hoja Alimentos no está', 'niños/as de la hoja Alimentos no están') + ' en datos_personales (' + plural(x.entregas, 'entrega', 'entregas') + ', ' + plural(x.cantidad, 'unidad', 'unidades') +
      '). No se cuentan aquí hasta registrarlos: vea sus DNI en <b>Revisar datos</b>.</div>' : '';
  }
  function frase(texto) { return '<p class="frase">' + texto + '</p>'; }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function colorEstado(v) {
    if (/^mejora, sigue/i.test(v)) return COLOR.leve;
    if (/^(atrasada|no mejora)/i.test(v)) return COLOR.severa;
    if (/^(tamizaje final hecho)/i.test(v)) return COLOR.bueno;
    if (/^(falta último)/i.test(v)) return COLOR.moderada;
    if (/^(pendiente|sin entregas)/i.test(v)) return '#8a8f98';
    if (/^(hecho|al día|completó)/i.test(v)) return COLOR.bueno;
    if (/^(no se hizo|urgente|cumplió 6 meses y sigue)/i.test(v)) return COLOR.severa;
    if (/^(vencida|en curso, no|esta semana|cumplió 6)/i.test(v)) return COLOR.moderada;
    if (/^(toca ahora|en curso)/i.test(v)) return COLOR.serie1;
    if (/^(desde |no aplica|nunca medida|aún no|por vencer)/i.test(v)) return '#8a8f98';
    if (/sin hb/i.test(v)) return '#c3c7cd';
    if (/falta 2/i.test(v)) return '#8a8f98';
    if (/sigue con|pasó a/i.test(v)) return COLOR.severa;
    if (/sin anemia|salió|sale de/i.test(v)) return COLOR.bueno;
    if (/leve/i.test(v)) return COLOR.leve;
    if (/moderada/i.test(v)) return COLOR.moderada;
    if (/severa|bajó/i.test(v)) return COLOR.severa;
    if (/mejoró/i.test(v)) return COLOR.serie1;
    return '#8a8f98';
  }
  var COLOR_POCOS = '#9db8dc';      // mismo azul, más claro: grupo con menos de MIN_CASOS
  var LEY_SEV = [['Sin anemia', COLOR.bueno], ['Leve', COLOR.leve], ['Moderada', COLOR.moderada], ['Severa', COLOR.severa]];

  // ------------------------------------------------------------ Descargas
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.dataset.ir) { irA(t.dataset.ir); return; }
    if (t.dataset.benef) { $('#f-benef').value = t.dataset.benef; refrescar(); irA('resumen'); window.scrollTo(0, 0); return; }
    if (t.dataset.todos) { $('#f-benef').value = 'todos'; refrescar(); return; }
    if (t.dataset.pngt && tablas[t.dataset.pngt]) { descargar(tablaAImagen(tablas[t.dataset.pngt]), nombreArchivo(t.dataset.pngt) + '.png'); return; }
    ['csv', 'xlsx'].forEach(function (k) { var id = t.dataset[k]; if (id && !tablas[id] && graficos[id]) tablas[id] = tablaDeGrafico(graficos[id]); });
    if (t.dataset.png && graficos[t.dataset.png]) {
      descargar(graficos[t.dataset.png].toBase64Image('image/png', 1), nombreArchivo(t.dataset.png) + '.png');
    } else if (t.dataset.csv && tablas[t.dataset.csv]) {
      var tb = tablas[t.dataset.csv];
      var lineas = [tb.cols.map(function (c) { return c[1]; })].concat(tb.filas.map(function (f) { return tb.cols.map(function (c) { return f[c[0]]; }); }))
        .map(function (r) { return r.map(function (v) { v = v === null || v === undefined ? '' : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); });
      descargar(URL.createObjectURL(new Blob(['﻿' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' })), nombreArchivo(t.dataset.csv) + '.csv');
    } else if (t.dataset.xlsx && tablas[t.dataset.xlsx]) {
      var tx = tablas[t.dataset.xlsx];
      var filas = tx.filas.map(function (f) { var o = {}; tx.cols.forEach(function (c) { o[c[1]] = f[c[0]] === undefined ? null : f[c[0]]; }); return o; });
      var hoja = XLSX.utils.json_to_sheet(filas, { header: tx.cols.map(function (c) { return c[1]; }) });
      var libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, 'Datos');
      XLSX.writeFile(libro, nombreArchivo(t.dataset.xlsx) + '.xlsx');
    }
  });
  /** Datos de un gráfico como tabla (para Excel y CSV). */
  function tablaDeGrafico(g) {
    var plano = function (l) { return Array.isArray(l) ? l.join(' ') : String(l); };
    return { titulo: '', cols: [['_e', 'Categoría']].concat(g.data.datasets.map(function (d, i) { return ['d' + i, d.label || 'Valor']; })),
      filas: g.data.labels.map(function (l, j) { var o = { _e: plano(l) }; g.data.datasets.forEach(function (d, i) { o['d' + i] = d.data[j]; }); return o; }) };
  }
  /** Dibuja una tabla completa en un canvas y devuelve la imagen PNG. */
  function tablaAImagen(tb) {
    var F = '13px ' + getComputedStyle(document.body).fontFamily, FB = '600 ' + F, MAX = 260, MAXM = 420, P = 8, LH = 17, M = 16;
    var cv = document.createElement('canvas'), x = cv.getContext('2d');
    var texto = function (f, c) {
      var v = f[c[0]];
      return c[2] === 'num' ? n1(v) : c[2] === 'pct' ? p1(v) : c[2] === 'fecha' ? fecha(v) : c[2] === 'avance' ? (v || 0) + '/' + CFG.TOTAL_VISITAS : v === null || v === undefined || v === '' ? '—' : String(v);
    };
    var cortar = function (s, ancho) {
      var out = [], l = '';
      s.split(/\s+/).forEach(function (w) { var p = l ? l + ' ' + w : w; if (l && x.measureText(p).width > ancho) { out.push(l); l = w; } else l = p; });
      out.push(l); return out;
    };
    var anchos = tb.cols.map(function (c) {
      x.font = FB; var w = x.measureText(c[1]).width; x.font = F;
      tb.filas.forEach(function (f) { w = Math.max(w, x.measureText(texto(f, c)).width + (c[2] === 'sev' ? 14 : 0)); });
      return Math.min(c[2] === 'motivo' ? MAXM : MAX, Math.ceil(w) + 2) + 2 * P;
    });
    var W = Math.max(anchos.reduce(function (s, a) { return s + a; }, 0), 420);
    if (W === 420) anchos[anchos.length - 1] += 420 - anchos.reduce(function (s, a) { return s + a; }, 0);
    x.font = FB; var cab = tb.cols.map(function (c, i) { return cortar(c[1], anchos[i] - 2 * P); });
    var filas = tb.filas.map(function (f) { x.font = f._total ? FB : F; return tb.cols.map(function (c, i) { return cortar(texto(f, c), anchos[i] - 2 * P - (c[2] === 'sev' ? 14 : 0)); }); });
    var alto = function (cs) { return Math.max.apply(null, cs.map(function (l) { return l.length; })) * LH + 10; };
    x.font = '700 16px ' + F.slice(5); var tit = cortar(tb.titulo, W);
    x.font = F; var sub = cortar(textoFiltros(), W);
    var y0 = M + tit.length * 21 + sub.length * LH + 8;
    var H = y0 + alto(cab) + filas.reduce(function (s, r) { return s + alto(r); }, 0) + M;
    var esc2 = Math.min(2, 16000 / H, 16000 / (W + 2 * M));
    cv.width = (W + 2 * M) * esc2; cv.height = H * esc2; x = cv.getContext('2d'); x.scale(esc2, esc2);
    x.fillStyle = '#fff'; x.fillRect(0, 0, W + 2 * M, H); x.textBaseline = 'top';
    x.fillStyle = COLOR.texto; x.font = '700 16px ' + F.slice(5); tit.forEach(function (l, i) { x.fillText(l, M, M + i * 21); });
    x.fillStyle = COLOR.texto2; x.font = F; sub.forEach(function (l, i) { x.fillText(l, M, M + tit.length * 21 + i * LH); });
    var y = y0;
    var fila = function (celdas, fondo, negrita, datosFila) {
      var h = alto(celdas), cx = M;
      celdas.forEach(function (ls, i) {
        x.fillStyle = fondo; x.fillRect(cx, y, anchos[i], h); x.strokeStyle = '#b9c0ca'; x.lineWidth = 1; x.strokeRect(cx + .5, y + .5, anchos[i], h);
        var c = tb.cols[i], der = datosFila && (c[2] === 'num' || c[2] === 'pct'), sev = datosFila && c[2] === 'sev' && datosFila[c[0]];
        if (sev) { x.fillStyle = colorEstado(datosFila[c[0]]); x.beginPath(); x.arc(cx + P + 4, y + 13, 4.5, 0, 7); x.fill(); }
        x.fillStyle = COLOR.texto; x.font = negrita ? FB : F; x.textAlign = der ? 'right' : 'left';
        ls.forEach(function (l, k) { x.fillText(l, der ? cx + anchos[i] - P : cx + P + (sev ? 14 : 0), y + 6 + k * LH); });
        cx += anchos[i];
      });
      x.textAlign = 'left'; y += h;
    };
    fila(cab, '#eef1f5', true, null);
    filas.forEach(function (r, i) { fila(r, tb.filas[i]._total ? '#eef1f5' : i % 2 ? '#fafbfc' : '#fff', tb.filas[i]._total, tb.filas[i]); });
    return cv.toDataURL('image/png');
  }
  function nombreArchivo(id) { return 'anemia_' + loc.nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-') + '_' + id + '_' + new Date().toISOString().slice(0, 10); }
  function descargar(url, nombre) { var a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); }

  // ------------------------------------------------------------ Chart.js
  if (window.Chart) {
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = COLOR.texto2;
    Chart.defaults.maintainAspectRatio = false;
    Chart.defaults.plugins.legend.display = false;
    Chart.defaults.layout.padding = { top: 22 };
    Chart.register({
      id: 'fondoBlanco',
      beforeDraw: function (c) { var x = c.ctx; x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.restore(); }
    });
    Chart.register({
      id: 'lineaCorte',
      afterDatasetsDraw: function (c, a, o) {
        if (!o || o.valor === undefined) return;
        var y = c.scales.y.getPixelForValue(o.valor), x = c.ctx, area = c.chartArea;
        x.save(); x.strokeStyle = COLOR.texto; x.lineWidth = 1.5; x.setLineDash([6, 4]);
        x.beginPath(); x.moveTo(area.left, y); x.lineTo(area.right, y); x.stroke();
        x.setLineDash([]); x.fillStyle = COLOR.texto; x.font = '600 12px ' + Chart.defaults.font.family; x.textAlign = 'right';
        x.fillText(o.texto || ('Corte ' + o.valor + ' g/dL'), area.right - 4, y - 6); x.restore();
      }
    });
    Chart.register({
      id: 'valores',
      afterDatasetsDraw: function (c, a, o) {
        if (!o || !o.mostrar) return;
        var x = c.ctx; x.save(); x.fillStyle = COLOR.texto; x.font = '600 12px ' + Chart.defaults.font.family; x.textAlign = 'center';
        c.data.datasets.forEach(function (ds, i) {
          c.getDatasetMeta(i).data.forEach(function (el, j) {
            var v = ds.data[j]; if (v === null || v === undefined) return;
            if (o.horizontal) { x.textAlign = v < 0 ? 'right' : 'left'; x.fillText((o.formato || n1)(v, j), el.x + (v < 0 ? -6 : 6), el.y + 4); }
            else x.fillText((o.formato || n1)(v), el.x, el.y - 6);
          });
        });
        x.restore();
      }
    });
  }
  function ejes(titY, extraY) {
    return {
      x: { grid: { display: false }, ticks: { color: COLOR.texto2 } },
      y: Object.assign({ beginAtZero: true, grid: { color: COLOR.rejilla }, border: { display: false }, title: { display: !!titY, text: titY } }, extraY || {})
    };
  }
  function crear(id, config) { var el = document.getElementById(id); if (el && window.Chart) graficos[id] = new Chart(el, config); }
  function barrasRedondeadas(ds) { return Object.assign({ borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 46, borderColor: '#fff', borderWidth: 0 }, ds); }
  function apiladoSeveridad(id, etiquetas, filas, sufijoPct) {
    crear(id, {
      type: 'bar',
      data: { labels: etiquetas, datasets: L.SEVERIDADES.map(function (s) {
        return { label: L.NOMBRE_SEV[s], data: filas.map(function (f) { return f[s + sufijoPct]; }), backgroundColor: COLOR_SEV[s], borderColor: '#fff', borderWidth: { top: 2 }, borderSkipped: false, maxBarThickness: 46,
          conteos: filas.map(function (f) { return f[s]; }) };
      }) },
      options: {
        scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, max: 100, grid: { color: COLOR.rejilla }, border: { display: false }, ticks: { callback: function (v) { return v + ' %'; } } } },
        plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + p1(c.raw) + ' (' + c.dataset.conteos[c.dataIndex] + ')'; } } } }
      }
    });
  }

  // ------------------------------------------------------------ Pestaña: Resumen
  /** Ficha de un beneficiario: reemplaza el Resumen general para no saturar. */
  function pFicha() {
    var f = resultado.ficha, TOT = CFG.TOTAL_VISITAS;
    var marca = function (p) { return p.ok === null ? ['gris', '–'] : p.ok ? ['si', '✓'] : ['no', '✗']; };
    var lista = function (clave) { return '<ul class="practicas">' + f.practicas.filter(function (p) { return !!p.principal === clave; }).map(function (p) { var m = marca(p); return '<li class="' + m[0] + '"><b>' + m[1] + ' ' + esc(p.titulo) + '</b><small>' + esc(p.texto) + '</small></li>'; }).join('') + '</ul>'; };
    var persona = [f.nombre && f.dni ? 'DNI ' + f.dni : null, f.edad, f.centro, f.direccion, 'Agente: ' + f.agente].filter(Boolean).join(' · ');
    var html = avisoVersion() + '<div class="tarjeta ficha" style="--c:' + colorEstado(f.semaforo.estado) + '"><div class="ficha-cab"><div><h2>' + esc(f.nombre || f.alias) + '</h2><p class="nota">' + esc(persona) + '</p></div>' +
      '<span class="ficha-estado">' + esc(f.semaforo.estado) + '</span></div>' +
      kpis([['Visitas', f.visitas + '/' + TOT, f.ultimaVisita ? 'última: ' + fecha(f.ultimaVisita) : 'sin visitas'],
        ['Hb inicial → actual', f.nHb > 1 ? n1(f.hbInicial) + ' → ' + n1(f.hbActual) : f.nHb ? n1(f.hbActual) : f.alimentos && f.alimentos.hbInicial !== null ? n1(f.alimentos.hbInicial) + ' → ?' : '—', f.nHb > 1 ? (f.cambio > 0 ? '+' : '') + n1(f.cambio) + ' g/dL' : f.nHb ? 'una sola medición' : f.alimentos && f.alimentos.hbInicial !== null ? 'inicial de Alimentos; falta el tamizaje' : 'sin medir'],
        ['Estado actual', /^(Leve|Moderada|Severa)$/.test(f.estadoActual) ? 'Anemia ' + f.estadoActual.toLowerCase() : f.estadoActual, 'anemia si Hb < ' + n1(f.corte) + ' g/dL' + (f.ajuste ? ' (incluye altitud)' : '')]]) +
      '<p class="ficha-frase">' + esc(f.frase) + '</p>' +
      '<h3>Qué tuvo a favor y qué le faltó' + (f.semaforo.puntaje ? ' <small>cumple ' + esc(f.semaforo.puntaje) + ' factores clave con dato</small>' : '') + '</h3>' + lista(true) +
      '<h3>También cuenta</h3>' + lista(false) +
      '<p class="nota">✓ cumplió · ✗ no cumplió · – sin dato o todavía en curso. Describe lo registrado; en una sola persona no se puede saber cuál factor causó el cambio.</p>' +
      (f.alertas.length ? '<p class="ficha-alerta">⚠ ' + f.alertas.map(esc).join(' · ') + '</p>' : '') + '</div>';
    html += fichaAlimentos(f);
    html += tablaFichaSeguimiento(f);
    html += tarjetaGrafico('g-ficha', 'Hemoglobina por visita', 'Rojo: con anemia · verde: sin anemia, según la edad que tenía ese día. La línea es el corte de su última medición.');
    html += tarjetaTabla('t-ficha-visitas', 'Visitas de ' + f.alias, [['visita', 'Visita'], ['fecha', 'Fecha', 'fecha'], ['hb', 'Hb', 'num'], ['estado', 'Estado', 'sev'], ['suplemento', 'Suplemento'], ['hierro', 'Alimentos con hierro'],
      ['agua', 'Agua segura'], ['vivienda', 'Vivienda saludable']], f.detalle);
    var filas = colsPersona().map(function (c) { return { dato: c[1], valor: f[c[0]] }; }).concat([
      { dato: 'Edad', valor: f.edad }, { dato: 'Agente', valor: f.agente }, { dato: 'Visitas', valor: f.visitas + ' de ' + TOT },
      { dato: 'Hb inicial → actual (g/dL)', valor: n1(f.hbInicial) + ' → ' + n1(f.hbActual) }, { dato: 'Resultado', valor: f.resultado }, { dato: 'Explicación', valor: f.frase }],
      f.practicas.map(function (p) { return { dato: p.titulo, valor: (p.ok === null ? '' : p.ok ? 'Sí cumplió · ' : 'No cumplió · ') + p.texto }; }),
      filasAlimentos(f).map(function (x) { return { dato: 'Alimentos: ' + x.dato, valor: x.valor }; }),
      f.alertas.map(function (a) { return { dato: 'Alerta', valor: a }; }));
    $('#tab-resumen').innerHTML = html;
    tablas['t-ficha'] = { titulo: 'Ficha de ' + (f.nombre || f.alias), cols: [['dato', 'Dato'], ['valor', 'Valor']], filas: filas };
    $('.ficha').insertAdjacentHTML('afterbegin', '<div class="botones ficha-botones"><button class="mini" data-pngt="t-ficha">PNG</button>' + botonesDatos('t-ficha') + '</div>');
    lineaHb('g-ficha', f.serie.length ? f.serie : Array(TOT).fill(null), f.corte, f.severidades, f.etiquetas);
  }
  function filasAlimentos(f) {
    var a = f.alimentos; if (!a) return [];
    var mas = function (x) { return (x > 0 ? '+' : '') + n1(x) + ' g/dL'; };
    return [{ dato: 'Hb inicial', valor: a.hbInicial === null ? 'Sin dato' : n1(a.hbInicial) + ' g/dL · ' + a.estadoInicial }]
      .concat(a.linea.map(function (l) { return { dato: 'Entrega ' + l.n, valor: l.hecha ? fecha(l.fecha) + ' · ' + l.texto : l.texto + (l.fecha ? ' (' + fecha(l.fecha) + ')' : '') }; }),
        [{ dato: 'Total recibido', valor: a.productos || 'Nada todavía' },
          { dato: 'Hb actual', valor: a.hbActual === null ? 'Pendiente: se actualiza con el último tamizaje' : n1(a.hbActual) + ' g/dL · ' + a.estadoActual + ' (' + a.fuenteActual.toLowerCase() + (a.fechaActual ? ', ' + fecha(a.fechaActual) : ', sin fecha') + ')' },
          { dato: 'Última mejora', valor: a.mejora === null ? 'Pendiente de tamizaje' : mas(a.mejora) + ' · ' + a.resultado },
          { dato: 'Situación', valor: a.estado + (a.proxima && a.estado !== 'Tamizaje final hecho' ? ' · ' + (a.estado === 'Falta último tamizaje' ? 'tamizaje desde el ' : 'entrega ' + a.siguienteN + ' prevista el ') + fecha(a.proxima) : '') }]);
  }
  /** Alimentos en la ficha: línea de tiempo (Hb inicial → entregas → último tamizaje) y tabla descargable. */
  function fichaAlimentos(f) {
    var a = f.alimentos;
    if (!a) return f.hojaAlimentos ? '<div class="tarjeta"><h2>Alimentos</h2><p class="nota">' + esc(f.alias) + ' no figura en la hoja Alimentos.</p></div>' : resultado.alimentos.version ? '' : avisoAlimentos();
    var paso = function (clase, marca, titulo, valor, detalle) { return '<li class="' + clase + '"><i>' + marca + '</i><b>' + esc(titulo) + '</b><span>' + esc(valor) + '</span><small>' + esc(detalle) + '</small></li>'; };
    var fin = a.estado === 'Tamizaje final hecho', hb = a.hbActual !== null;
    var linea = '<ol class="linea-alim">' + paso('hecho', '✓', 'Hb inicial', a.hbInicial === null ? '—' : n1(a.hbInicial) + ' g/dL', a.estadoInicial ? 'Anemia ' + a.estadoInicial.toLowerCase() : '').replace('Anemia sin anemia', 'Sin anemia') +
      a.linea.map(function (l) { return paso(l.hecha ? 'hecho' : l.atrasada ? 'atrasado' : 'falta', l.hecha ? '✓' : l.n, 'Entrega ' + l.n, l.texto, l.fecha ? (l.hecha ? '' : 'prevista: ') + fecha(l.fecha) : '—'); }).join('') +
      paso(fin ? 'hecho' : 'falta', fin ? '✓' : '…', 'Último tamizaje', fin && hb && a.fuenteActual === 'Último tamizaje' ? n1(a.hbActual) + ' g/dL' : fin ? 'Hecho' : 'Pendiente', fin ? (a.fechaActual ? fecha(a.fechaActual) : 'sin fecha') : 'aún sin resultado') + '</ol>';
    return tarjetaTabla('t-ficha-alimentos', 'Alimentos entregados', [['dato', 'Dato'], ['valor', 'Situación', 'largo']], filasAlimentos(f),
      'Hoja Alimentos. La Hb inicial es la de esa hoja y puede diferir de la primera visita. La Hb actual cambia solo con el último tamizaje o con una visita posterior a la primera entrega.').replace('<div class="tabla-env">', linea + '<div class="tabla-env">');
  }
  function lineaHb(id, serie, corte, sevs, etiquetas) {
    crear(id, { type: 'line', data: { labels: etiquetas && etiquetas.length ? etiquetas : serie.map(function (_, j) { return 'V' + (j + 1); }),
      datasets: [{ label: 'Hb', data: serie, spanGaps: true, borderColor: COLOR.serie1, borderWidth: 2, pointRadius: 6, pointHoverRadius: 8,
        pointBackgroundColor: serie.map(function (v, j) { return v !== null && (sevs && sevs[j] ? sevs[j] !== 'sin' : v < corte) ? COLOR.severa : COLOR.bueno; }), pointBorderColor: '#fff', pointBorderWidth: 2 }] },
      options: { scales: ejes('Hb (g/dL)', { suggestedMin: 6, suggestedMax: 14, beginAtZero: false }), plugins: { lineaCorte: { valor: corte }, valores: { mostrar: true },
        tooltip: { callbacks: { label: function (c) { return 'Hb: ' + n1(c.raw) + ' g/dL'; } } } } } });
  }

  function pResumen() {
    if (resultado.ficha) { pFicha(); return; }
    var r = resultado.resumen, sem = resultado.semaforo, sup = resultado.suplementos;
    var fr = 'En <b>' + esc(loc.nombre) + '</b> hay <b>' + plural(r.registrados, 'beneficiario', 'beneficiarios') + '</b> (' + plural(r.ninos, 'niño/a', 'niños/as') + ' y ' +
      plural(r.gestantes, 'gestante', 'gestantes') + ') en ' + plural(r.localidades, 'centro poblado o anexo', 'centros poblados y anexos') + '. ' +
      (r.registrados ? p1(r.coberturaPct) + ' ya recibió al menos una visita y el avance es de ' + p1(r.avancePct) + ' de las visitas esperadas. ' : '') +
      (r.conHbActual ? 'Con la última Hb medida, <b>' + p1(r.anemiaActualPct) + ' tiene anemia</b> (' + r.conHbActual + ' con Hb; meta del Plan al 2021: 19 % en niños/as de 6 a 35 meses).' : 'Aún no hay Hb medida.');
    var html = resumenCuatro() + frase(fr);
    html += kpis([
      ['Beneficiarios registrados', r.registrados, r.ninos + ' niños/as · ' + r.gestantes + ' gestantes'],
      ['Cobertura (con ≥ 1 visita)', p1(r.coberturaPct), r.conVisita + ' de ' + r.registrados],
      ['Avance de visitas', p1(r.avancePct), r.visitas + ' de ' + r.visitasEsperadas + ' esperadas (' + CFG.TOTAL_VISITAS + ' c/u)'],
      ['Completaron las ' + CFG.TOTAL_VISITAS + ' visitas', r.completaron8, p1(r.registrados ? 100 * r.completaron8 / r.registrados : null)],
      ['Con anemia (última Hb)', p1(r.anemiaActualPct), r.conHbActual + ' con Hb medida · ' + r.sinHb + ' sin Hb aún'],
      ['Registros por revisar', r.porRevisar, 'ver pestaña "Revisar datos"']
    ]);
    if (datos.avisos && datos.avisos.length) html += '<div class="aviso">' + datos.avisos.map(esc).join('<br>') + '</div>';

    // Semáforo frente a metas
    var NOMBRE_COLOR = { verde: 'Cumple la meta', ambar: 'En camino', rojo: 'Lejos de la meta' };
    html += '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>Semáforo frente a las metas</h2><p class="nota">Anemia: Plan Nacional para la Reducción y Control de la Anemia Materno Infantil 2017-2021. ' +
      'Verde: cumple la meta · Ámbar: entre la meta y el valor de alerta · Rojo: peor que el valor de alerta.</p></div></div><div class="semaforos">' +
      sem.map(function (s) {
        var c = s.color || 'gris';
        return '<div class="semaforo ' + c + '"><div class="etiqueta">' + esc(s.indicador) + '</div><div class="valor"><i></i>' + (s.valor === null ? 'Sin datos' : p1(s.valor)) + '</div>' +
          '<div class="detalle">' + (s.color ? NOMBRE_COLOR[s.color] + ' · ' : '') + 'meta ' + (s.sentido === 'menor' ? '≤ ' : '≥ ') + n1(s.meta) + ' % · n = ' + s.n + '</div>' +
          '<div class="detalle fuente">' + esc(s.fuente) + '</div></div>';
      }).join('') + '</div></div>';

    // Beneficiarios por localidad
    var pl = r.porLocalidad;
    html += '<div class="fila">' + tarjetaGrafico('g-localidad', 'Beneficiarios por centro poblado / anexo', 'Solo localidades con beneficiarios registrados.',
      [['Niños/as', COLOR.serie1], ['Gestantes', COLOR.serie2]], Math.max(260, pl.length * 26 + 70)) +
      tarjetaTabla('t-localidad', 'Beneficiarios por localidad', [['centro', 'Centro poblado / anexo'], ['ninos', 'Niños/as', 'num'], ['gestantes', 'Gestantes', 'num'], ['total', 'Total', 'num']],
        pl.concat(pl.length ? [{ centro: 'TOTAL', ninos: r.ninos, gestantes: r.gestantes, total: r.registrados, _total: true }] : [])) + '</div>';

    // Suplementos entregados
    var sinLeer = !resultado.alimentos.version && !sup.beneficiarios;      // un 0 parecería "no se entregó nada" cuando en realidad no se leyó la hoja
    var tot = {}; sup.totales.forEach(function (t) { tot[t.producto] = t; });
    html += '<div class="tarjeta suplementos"><div class="tarjeta-cab"><div><h2>Suplementos entregados (papillas y chocolates)</h2>' +
      '<p class="nota">Suma las entregas de la hoja <b>Alimentos</b> y las de Visitas (columnas suplementos_entregados y suplementos_cantidad). ' +
      'Beneficiarios distintos por producto y grupo; cantidad = total entregado en el periodo filtrado.</p></div></div>' + avisoAlimentos() +
      (sup.beneficiarios === 0 && resultado.alimentos.version && resultado.alimentos.hayHoja ? '<div class="aviso">Aún no hay entregas registradas con los filtros actuales.</div>' :
        sup.beneficiarios ? '<p class="nota">' + plural(sup.deAlimentos, 'entrega viene', 'entregas vienen') + ' de la hoja Alimentos y ' + sup.visitasConSuplemento + ' de Visitas.' +
          (sup.repetidas ? ' ' + plural(sup.repetidas, 'entrega estaba anotada en las dos hojas y se contó', 'entregas estaban anotadas en las dos hojas y se contaron') + ' una sola vez.' : '') + '</p>' : '') +
      (sup.visitasSinCantidad ? '<div class="aviso">' + plural(sup.visitasSinCantidad, 'entrega tiene', 'entregas tienen') + ' producto pero no cantidad (cuenta como 0).</div>' : '') +
      (sinLeer ? '' : kpis([['Papillas entregadas', n1((tot.Papillas || {}).cantidad || 0), plural((tot.Papillas || {}).beneficiarios || 0, 'beneficiario', 'beneficiarios')],
        ['Chocolates entregados', n1((tot.Chocolates || {}).cantidad || 0), plural((tot.Chocolates || {}).beneficiarios || 0, 'beneficiario', 'beneficiarios')],
        ['Beneficiarios con suplemento', sup.beneficiarios, plural(sup.deAlimentos + sup.visitasConSuplemento, 'entrega registrada', 'entregas registradas')]])) +
      '</div>';
    if (!sinLeer) html += tarjetaTabla('t-suplementos', 'Detalle de suplementos entregados', [['descripcion', 'DESCRIPCIÓN'], ['cantidad', 'CANTIDAD', 'num'], ['producto', 'PRODUCTO']],
      sup.filas.concat(sup.totales.map(function (t) { return { descripcion: 'Total ' + t.producto.toLowerCase() + ' (' + plural(t.beneficiarios, 'beneficiario', 'beneficiarios') + ')', cantidad: t.cantidad, producto: t.producto, _total: true }; })));

    html += '<div class="fila">' + tarjetaGrafico('g-dist', 'Beneficiarios según número de visitas recibidas', 'Meta: ' + CFG.TOTAL_VISITAS + ' visitas por beneficiario.') +
      tarjetaGrafico('g-cob-centro', 'Avance de visitas por centro poblado', '% de visitas realizadas sobre las esperadas.', null, Math.max(260, r.porCentro.length * 24 + 60)) + '</div>';
    html += tarjetaTabla('t-centros', 'Cobertura por centro poblado', [['centro', 'Centro poblado'], ['registrados', 'Registrados', 'num'], ['conVisita', 'Con visita', 'num'], ['visitas', 'Visitas', 'num'],
      ['avancePct', 'Avance', 'pct'], ['completaron8', 'Con ' + CFG.TOTAL_VISITAS + ' visitas', 'num'], ['anemiaActualPct', 'Anemia actual', 'pct']], r.porCentro);
    $('#tab-resumen').innerHTML = html;

    crear('g-localidad', { type: 'bar', data: { labels: pl.map(function (c) { return c.centro; }), datasets: [
      { label: 'Niños/as', data: pl.map(function (c) { return c.ninos; }), backgroundColor: COLOR.serie1, borderColor: '#fff', borderWidth: { right: 1 }, borderSkipped: false, maxBarThickness: 20 },
      { label: 'Gestantes', data: pl.map(function (c) { return c.gestantes; }), backgroundColor: COLOR.serie2, borderColor: '#fff', borderWidth: { right: 1 }, borderSkipped: false, maxBarThickness: 20 }] },
      options: { indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, grid: { color: COLOR.rejilla }, ticks: { precision: 0 }, title: { display: true, text: 'Beneficiarios' } }, y: { stacked: true, grid: { display: false } } },
        plugins: { tooltip: { mode: 'index', callbacks: { footer: function (it) { return 'Total: ' + pl[it[0].dataIndex].total; } } } } } });
    crear('g-dist', { type: 'bar', data: { labels: r.distVisitas.map(function (d) { return d.visitas + (d.visitas === 1 ? ' visita' : ' visitas'); }),
      datasets: [barrasRedondeadas({ label: 'Beneficiarios', data: r.distVisitas.map(function (d) { return d.beneficiarios; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('Beneficiarios', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
    var pc = r.porCentro.slice().sort(function (a, b) { return b.avancePct - a.avancePct; });
    crear('g-cob-centro', { type: 'bar', data: { labels: pc.map(function (c) { return c.centro; }),
      datasets: [{ label: 'Avance', data: pc.map(function (c) { return c.avancePct; }), backgroundColor: COLOR.serie1, borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 22 }] },
      options: { indexAxis: 'y', scales: { x: { min: 0, max: 100, grid: { color: COLOR.rejilla }, ticks: { callback: function (v) { return v + ' %'; } } }, y: { grid: { display: false } } },
        plugins: { tooltip: { callbacks: { label: function (c) { return 'Avance: ' + p1(c.raw); } } } } } });
  }

  // ------------------------------------------------------------ Pestaña: Qué influyó (distrito, centro poblado y beneficiario)
  var COLOR_NO = '#8a8f98', COLOR_NO_POCOS = '#cdd1d6';
  var COLS_FACTOR = [['factor', 'Factor', 'largo'], ['siCambio', 'Cumplieron: cambio de Hb', 'num'], ['siMejora', 'Cumplieron: mejoran'], ['siSale', 'Cumplieron: salen de anemia'],
    ['noCambio', 'No cumplieron: cambio de Hb', 'num'], ['noMejora', 'No cumplieron: mejoran'], ['noSale', 'No cumplieron: salen de anemia'], ['lectura', 'Qué se puede decir', 'largo']];
  function pInfluye() {
    if (resultado.ficha) {
      $('#tab-influye').innerHTML = frase('Está viendo a <b>' + esc(resultado.ficha.alias) + '</b>. Lo que tuvo a favor y lo que le faltó está en su ficha. Para comparar por centro poblado y distrito, vuelva a ver a todos.') +
        '<p><button type="button" class="sec" data-ir="resumen">Ver su ficha</button> <button type="button" class="sec" data-todos="1">Ver a todos</button></p>';
      return;
    }
    var x = resultado.influencia, t = x.total, col = {}, c = $('#f-ccpp').value, todo = c === 'todos';
    x.colores.forEach(function (k) { col[k.color] = k.personas; });
    var ambito = todo ? 'Distrito de ' + loc.nombre : $('#f-ccpp').options[$('#f-ccpp').selectedIndex].text.replace(/^·\s*|\s*\(\d+\)$/g, '');
    var claros = x.factores.filter(function (f) { return f.claro; }), pocos = x.factores.filter(function (f) { return /^Pocos/.test(f.lectura); });
    var html = frase(!t.n ? 'Todavía nadie tiene dos Hb para comparar con los filtros actuales. Abajo ya se ve qué factores cumple cada persona.' :
      'De <b>' + plural(t.n, 'persona', 'personas') + '</b> con dos Hb, <b>' + t.mejora + '</b> ' + 'mejoraron ' + n1(x.mejora) + ' g/dL o más' + (t.sale ? ' y <b>' + t.sale + '</b> de las que tenían anemia salieron de ella' : '') + '. ' +
      (claros.length ? claros.map(function (f) { return '<b>' + esc(f.corto) + '</b>: la Hb subió ' + (f.claro > 0 ? 'más' : 'menos') + ' en quienes cumplen (' + n1(f.siCambio) + ' frente a ' + n1(f.noCambio) + ' g/dL)'; }).join('; ') + '.'
        : pocos.length ? 'Aún no se puede decir qué factor influyó más: faltan personas con segunda Hb para comparar.' : 'Ningún factor muestra una diferencia clara todavía.'));
    html += '<div class="semaforos influye-colores">' + [['verde', 'Hoy sin anemia', 'salió de anemia o se mantiene sin ella'], ['ambar', 'Mejora, sigue con anemia', 'subió ' + n1(x.mejora) + ' g/dL o más'], ['rojo', 'No mejora', 'con anemia y sin subir, o pasó a anemia'], ['gris', 'Falta una Hb', 'no se puede comparar todavía']].map(function (k) {
      return '<div class="semaforo ' + k[0] + '"><div class="etiqueta">' + k[1] + '</div><div class="valor"><i></i>' + col[k[0]] + '</div><div class="detalle">' + k[2] + '</div></div>'; }).join('') + '</div>';
    if (!x.hayEntregas) html += resultado.alimentos.version ? '<div class="aviso">No hay entregas de papillas y chocolates registradas: ese factor no se compara.</div>' : avisoAlimentos();
    html += '<div class="aviso"><b>Es una comparación, no prueba de causa.</b> Quienes cumplen y quienes no también pueden diferir en edad, gravedad inicial, enfermedades o tiempo entre mediciones. «Pocos casos»: menos de ' + x.minCasos + ' personas en uno de los dos grupos.</div>';

    html += '<h2 class="nivel">1. ' + esc(ambito) + '</h2>';
    if (t.n) html += tarjetaGrafico('g-influye', '¿Cuánto cambió la Hb en quienes cumplieron y en quienes no?', 'Cambio medio en g/dL entre la primera y la última Hb. Color claro: pocos casos.', [['Cumplieron', COLOR.serie1], ['No cumplieron', COLOR_NO]], x.factores.length * (imprimiendo ? 42 : 58) + 70);
    html += tarjetaTabla('t-influye', 'Impacto según cada factor · ' + ambito, COLS_FACTOR, x.factores, 'Mejoran: la Hb subió ' + n1(x.mejora) + ' g/dL o más. Salen de anemia: entre quienes empezaron con anemia. Visitas: cumple quien completó ' + (x.visitasMin === CFG.TOTAL_VISITAS ? 'las ' : '') + x.visitasMin + '. Entregas: solo las anteriores a la última Hb.');
    if (x.contexto.length) html += tarjetaTabla('t-influye-contexto', 'Según las visitas recibidas, la gravedad inicial y la edad', [['que', 'Característica'], ['grupo', 'Grupo'], ['n', 'Personas', 'num'], ['cambio', 'Cambio de Hb', 'num'], ['mejora', 'Mejoran'], ['sale', 'Salen de anemia'], ['casos', 'Casos']], x.contexto,
      'Quien empieza con la Hb más baja suele subir más, aunque reciba lo mismo. ' + (loc.ALTITUD_MSNM ? 'La altitud (' + loc.ALTITUD_MSNM + ' msnm) es casi igual para todos y ya está en el corte de anemia, por eso no se compara.' : ''));

    html += '<h2 class="nivel">2. Por centro poblado</h2>';
    html += tarjetaTabla('t-influye-centros', 'Impacto y cumplimiento por centro poblado', [['centro', 'Centro poblado'], ['personas', 'Personas', 'num'], ['n', 'Con dos Hb', 'num'], ['cambio', 'Cambio de Hb', 'num'], ['mejora', 'Mejoran'], ['sale', 'Salen de anemia'], ['casos', 'Casos']]
      .concat(x.claves.map(function (k) { return ['p_' + k, { visitas: x.visitasMin + (x.visitasMin === CFG.TOTAL_VISITAS ? '' : '+') + ' visitas', entregas: x.entregasMin + '+ entregas' }[k] || x.cortos[k], 'pct']; })), x.centros.concat(x.centros.length ? [Object.assign({}, t, { _total: true })] : []),
      'Las últimas columnas son el % de personas que cumple cada factor. Con pocos casos un solo niño/a cambia mucho el porcentaje.');
    if (!imprimiendo && x.centros.length > 1) html += '<div class="buscador"><label for="sel-influye">Ver el impacto según cada factor en</label><select id="sel-influye">' + x.centros.map(function (k) { return '<option value="' + esc(k.centro) + '">' + esc(k.centro) + ' (' + k.n + ' con dos Hb)</option>'; }).join('') + '</select></div><div id="influye-centro"></div>';

    html += '<h2 class="nivel">3. Por beneficiario</h2>';
    html += avisoVersion() + tarjetaTabla('t-influye-personas', 'Impacto y factores de cada beneficiario', [['estado', 'Semáforo', 'sev']].concat(colsPersona().filter(function (k) { return k[0] !== 'direccion'; }).map(function (k) { return k[0] === 'alias' && !imprimiendo ? ['alias', 'Alias', 'ver'] : k; }),
      [['hbInicial', 'Hb inicial', 'num'], ['hbActual', 'Hb actual', 'num'], ['cambio', 'Cambio', 'num']], x.claves.map(function (k) { return ['f_' + k, x.cortos[k], 'marca']; }), [['puntaje', 'Cumple']], imprimiendo ? [] : [['reforzar', 'Por reforzar', 'largo']]), x.personas,
      'Primero quienes no mejoran. Pulse el alias para ver su ficha. ✓ cumplió · ✗ no cumplió · – sin dato o todavía en curso.');
    $('#tab-influye').innerHTML = html;

    var F = x.factores, dato = function (f, si) { return si ? f.siN : f.noN; };
    crear('g-influye', { type: 'bar', data: { labels: F.map(function (f) { return [f.corto, f.siN + ' sí · ' + f.noN + ' no']; }), datasets: [true, false].map(function (si) {
      return { label: si ? 'Cumplieron' : 'No cumplieron', data: F.map(function (f) { return si ? f.siCambio : f.noCambio; }), backgroundColor: F.map(function (f) { return si ? (f.siPocos ? COLOR_POCOS : COLOR.serie1) : f.noPocos ? COLOR_NO_POCOS : COLOR_NO; }), borderRadius: 3, maxBarThickness: 18 }; }) },
      options: { indexAxis: 'y', layout: { padding: { right: 40 } }, scales: { x: { beginAtZero: true, grace: '10%', grid: { color: COLOR.rejilla }, title: { display: true, text: 'Cambio de Hb (g/dL)' } }, y: { grid: { display: false } } },
        plugins: { valores: { mostrar: true, horizontal: true, formato: function (v) { return (v > 0 ? '+' : '') + n1(v); } }, tooltip: { callbacks: { label: function (k) { var f = F[k.dataIndex], n = dato(f, !k.datasetIndex); return k.dataset.label + ': ' + n1(k.raw) + ' g/dL (' + plural(n, 'persona', 'personas') + (n < x.minCasos ? ', pocos casos' : '') + ')'; }, afterBody: function (k) { return F[k[0].dataIndex].lectura; } } } } } });
    var sel = $('#sel-influye'), ver = function () { $('#influye-centro').innerHTML = tarjetaTabla('t-influye-centro', 'Impacto según cada factor · ' + sel.value, COLS_FACTOR, x.porCentro[sel.value]); };
    if (sel) { sel.addEventListener('change', ver); ver(); }
  }

  // ------------------------------------------------------------ Pestaña: Beneficiarios (ranking por número de visitas)
  function pBeneficiarios() {
    var lista = resultado.beneficiarios, TOT = CFG.TOTAL_VISITAS;
    var conHb = lista.filter(function (b) { return b.nHb > 0; }).length, comp = lista.filter(function (b) { return b.visitas >= TOT; }).length;
    var sinVis = lista.filter(function (b) { return b.visitas === 0; }).length;
    var html = frase(plural(lista.length, 'beneficiario', 'beneficiarios') + ' con los filtros actuales: ' + plural(comp, 'completó', 'completaron') + ' las ' + TOT + ' visitas, ' +
      plural(sinVis, 'aún no tiene', 'aún no tienen') + ' visitas y ' + plural(conHb, 'tiene', 'tienen') + ' al menos una Hb medida.');
    var pr = resultado.porResultado;
    html += avisoVersion() + tarjetaGrafico('g-resultado', '¿Cómo van los beneficiarios?', 'Compara la primera y la última Hb de cada beneficiario.');
    html += '<div class="buscador"><label for="buscar-alias">Buscar por nombre, DNI, alias o lugar</label><input id="buscar-alias" type="search" placeholder="Ej. Camila"></div>';
    html += tarjetaTabla('t-beneficiarios', 'Ranking de beneficiarios por número de visitas', [['puesto', 'N.º', 'num']].concat(colsPersona(), [['visitas', 'Visitas (de ' + TOT + ')', 'avance'], ['resultado', 'Resultado', 'sev'],
      ['hbInicial', 'Hb inicial', 'num'], ['hbActual', 'Hb actual', 'num'], ['motivo', 'Por qué', 'motivo'], ['ultimaVisita', 'Última visita', 'fecha'], ['edad', 'Edad'], ['agente', 'Agente']]), lista,
      'De más a menos visitas; si empatan, primero la visita más reciente. Entre paréntesis: visitas en que se cumplió / visitas con respuesta.');
    $('#tab-beneficiarios').innerHTML = html;
    crear('g-resultado', { type: 'bar', data: { labels: pr.map(function (r) { return r.resultado; }),
      datasets: [barrasRedondeadas({ label: 'Beneficiarios', data: pr.map(function (r) { return r.beneficiarios; }), backgroundColor: pr.map(function (r) { return colorEstado(r.resultado); }) })] },
      options: { scales: ejes('Beneficiarios', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
    var inp = $('#buscar-alias');
    if (inp) inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      document.querySelectorAll('#tab-beneficiarios tbody tr').forEach(function (tr) { tr.hidden = q && tr.textContent.toLowerCase().indexOf(q) < 0; });
    });
  }

  // ------------------------------------------------------------ Pestaña: Resultados
  function pResultados() {
    var r = resultado.resultados;
    var html = frase(r.conDosHb ? 'De ' + plural(r.conDosHb, 'beneficiario', 'beneficiarios') + ' con 2 o más Hb, la Hb promedio pasó de <b>' + n1(r.hbInicialProm) + '</b> a <b>' + n1(r.hbActualProm) +
      ' g/dL</b>. ' + (r.conAnemiaInicial ? plural(r.salieron, 'salió', 'salieron') + ' de anemia (' + p1(r.salenPct) + ' de ' + r.conAnemiaInicial + ' que la tenían) y ' : '') +
      plural(r.mejoraron, 'mejoró', 'mejoraron') + ' su Hb en ' + CFG.MEJORA_MIN_GDL + ' g/dL o más.'
      : 'Todavía nadie tiene 2 mediciones de Hb con los filtros actuales; los resultados aparecerán con la segunda medición.');
    html += kpis([
      ['Hb inicial promedio', n1(r.hbInicialProm) + ' g/dL', 'primera Hb medida'],
      ['Hb actual promedio', n1(r.hbActualProm) + ' g/dL', 'última Hb medida'],
      ['Cambio promedio', (r.cambioProm > 0 ? '+' : '') + n1(r.cambioProm) + ' g/dL', r.conDosHb + ' con 2 o más mediciones'],
      ['Anemia: inicial → actual', p1(r.anemiaInicialPct) + ' → ' + p1(r.anemiaActualPct), ''],
      ['Salieron de anemia', p1(r.salenPct), r.salieron + ' de ' + r.conAnemiaInicial + ' que tenían anemia'],
      ['Mejoraron su Hb', p1(r.mejoraPct), r.mejoraron + ' de ' + r.conDosHb + ' (aumento ≥ ' + CFG.MEJORA_MIN_GDL + ' g/dL)']
    ]);
    html += '<div class="fila">' + tarjetaGrafico('g-sev-comp', 'Severidad de anemia: Hb inicial vs actual', '% de beneficiarios con Hb medida.', LEY_SEV) +
      tarjetaGrafico('g-edad', 'Anemia actual por grupo de edad', 'Niños/as. % con anemia en la última Hb.') + '</div>';
    html += '<div class="fila">' + tarjetaGrafico('g-centro', 'Anemia actual por centro poblado', '% con anemia en la última Hb.') +
      (r.sexoDisponible ? tarjetaGrafico('g-sexo', 'Anemia actual por sexo', '% con anemia en la última Hb. Solo quienes tienen el sexo registrado (dat_sexo o hoja Alimentos).')
        : '<div class="tarjeta"><h2>Anemia por sexo</h2><p class="nota">El Sheet no tiene columna de sexo. Agregue la columna <b>dat_sexo</b> en datos_personales y este gráfico aparecerá solo.</p></div>') + '</div>';
    html += tarjetaTabla('t-resultados', 'Resultado por beneficiario', colsPersona().concat([['tipo', 'Tipo'], ['visitas', 'Visitas', 'num'], ['hbInicial', 'Hb inicial', 'num'],
      ['hbActual', 'Hb actual', 'num'], ['cambio', 'Cambio', 'num'], ['estadoInicial', 'Estado inicial', 'sev'], ['estadoActual', 'Estado actual', 'sev'], ['resultado', 'Resultado', 'sev']]), r.tabla,
      'Solo beneficiarios con al menos una Hb medida.');
    html += '<div class="fila">' + tarjetaTabla('t-edad', 'Anemia por grupo de edad', colsAnemia('Grupo de edad'), r.porEdad) + tarjetaTabla('t-centro-anemia', 'Anemia por centro poblado', colsAnemia('Centro poblado'), r.porCentro) + '</div>';
    if (r.sexoDisponible) html += tarjetaTabla('t-sexo', 'Anemia por sexo', colsAnemia('Sexo'), r.porSexo);
    $('#tab-resultados').innerHTML = html;
    apiladoSeveridad('g-sev-comp', r.severidad.map(function (s) { return s.momento + ' (n=' + s.n + ')'; }), r.severidad, 'Pct');
    barraPct('g-edad', r.porEdad); barraPct('g-centro', r.porCentro); if (r.sexoDisponible) barraPct('g-sexo', r.porSexo);
  }
  function colsAnemia(t) { return [['grupo', t], ['n', 'Con Hb', 'num'], ['sin', 'Sin anemia', 'num'], ['leve', 'Leve', 'num'], ['moderada', 'Moderada', 'num'], ['severa', 'Severa', 'num'], ['anemiaPct', '% anemia', 'pct']]; }
  function barraPct(id, filas) {
    crear(id, { type: 'bar', data: { labels: filas.map(function (f) { return [f.grupo, 'n=' + f.n]; }),
      datasets: [barrasRedondeadas({ label: '% con anemia', data: filas.map(function (f) { return f.anemiaPct; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('% con anemia', { max: 100, ticks: { callback: function (v) { return v + ' %'; } } }), plugins: { valores: { mostrar: true, formato: p1 },
        tooltip: { callbacks: { label: function (c) { return '% con anemia: ' + p1(c.raw); } } } } } });
  }

  // ------------------------------------------------------------ Pestaña: Evolución
  function pEvolucion() {
    var ev = resultado.evolucion, ind = resultado.individuales, cg = resultado.corteGrupo;
    var conDatos = ev.filter(function (e) { return e.n > 0; });
    var html = frase(conDatos.length >= 2 ? 'La Hb promedio pasó de <b>' + n1(conDatos[0].hbProm) + ' g/dL</b> en ' + conDatos[0].visita + ' (n=' + conDatos[0].n + ') a <b>' +
      n1(conDatos[conDatos.length - 1].hbProm) + ' g/dL</b> en ' + conDatos[conDatos.length - 1].visita + ' (n=' + conDatos[conDatos.length - 1].n + '); el % con anemia pasó de ' +
      p1(conDatos[0].anemiaPct) + ' a ' + p1(conDatos[conDatos.length - 1].anemiaPct) + '. Cada visita puede tener distintos beneficiarios medidos.'
      : 'Aún no hay Hb en dos o más visitas distintas para ver la evolución.');
    html += tarjetaGrafico('g-evol', 'Hemoglobina promedio por visita', 'Barra roja: promedio bajo ' + n1(cg) + ' g/dL, el corte ' + (resultado.cortesUsados.length > 1 ? 'que corresponde a más mediciones (cambia con la edad)' : 'para su edad') + ' · verde: igual o mayor. n = beneficiarios con Hb medida en esa visita.',
      [['Promedio < ' + n1(cg) + ' g/dL', COLOR.severa], ['Promedio ≥ ' + n1(cg) + ' g/dL', COLOR.bueno]], true);
    html += tarjetaGrafico('g-evol-sev', 'Porcentaje de anemia por severidad en cada visita', '% de beneficiarios con Hb medida en esa visita.', LEY_SEV);
    html += '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>Evolución individual</h2><p class="nota">El código de 4 caracteres distingue alias repetidos.</p></div>' +
      '<div class="botones"><button class="mini" data-png="g-ind">PNG</button>' + botonesDatos('g-ind') + '</div></div>' +
      '<div class="selector-ind"><label for="sel-ind">Beneficiario</label><select id="sel-ind">' + ind.map(function (i, k) { return '<option value="' + k + '">' + esc(i.etiqueta) + '</option>'; }).join('') + '</select></div>' +
      (ind.length ? '<div class="lienzo"><canvas id="g-ind" role="img" aria-label="Evolución individual de hemoglobina"></canvas></div>' : '<p class="vacio">Sin beneficiarios con Hb medida.</p>') + '</div>';
    html += tarjetaTabla('t-evol', 'Datos por visita', [['visita', 'Visita'], ['n', 'Con Hb', 'num'], ['hbProm', 'Hb promedio', 'num'], ['anemiaPct', '% anemia', 'pct'],
      ['levePct', '% leve', 'pct'], ['moderadaPct', '% moderada', 'pct'], ['severaPct', '% severa', 'pct']], ev);
    $('#tab-evolucion').innerHTML = html;

    crear('g-evol', { type: 'bar', data: { labels: ev.map(function (e) { return [e.visita, 'n=' + e.n]; }),
      datasets: [barrasRedondeadas({ label: 'Hb promedio', data: ev.map(function (e) { return e.hbProm; }), backgroundColor: ev.map(function (e) { return e.hbProm !== null && e.hbProm < cg ? COLOR.severa : COLOR.bueno; }) })] },
      options: { scales: ejes('Hb promedio (g/dL)', { suggestedMax: 14 }), plugins: { lineaCorte: { valor: cg, texto: 'Corte ' + n1(cg) + ' g/dL' }, valores: { mostrar: true },
        tooltip: { callbacks: { label: function (c) { var e = ev[c.dataIndex]; return ['Hb promedio: ' + n1(c.raw) + ' g/dL', 'Con anemia: ' + p1(e.anemiaPct), 'n = ' + e.n]; } } } } } });
    apiladoSeveridad('g-evol-sev', ev.map(function (e) { return [e.visita, 'n=' + e.n]; }), ev, 'Pct');
    function individual(k) {
      if (graficos['g-ind']) graficos['g-ind'].destroy();
      var i = ind[k]; if (!i) return;
      delete tablas['g-ind'];          // para que Excel/CSV tomen al beneficiario visible
      lineaHb('g-ind', i.serie, i.corte, i.severidades, i.etiquetas);
    }
    var sel = $('#sel-ind'); if (sel) { sel.addEventListener('change', function () { individual(+sel.value); }); individual(0); }
  }

  // ------------------------------------------------------------ Pestaña: Impacto
  function pImpacto() {
    var im = resultado.impacto;
    var ag = im.indicadores[0], su = im.indicadores[2];
    var html = frase('Entre la primera y la última visita, el agua segura pasó de ' + p1(ag.inicioPct) + ' a ' + p1(ag.ultimaPct) + ' y el consumo del suplemento de hierro de ' +
      p1(su.inicioPct) + ' a ' + p1(su.ultimaPct) + '. ' + p1(im.adherenciaAltaPct) + ' de los beneficiarios tiene adherencia alta al suplemento.');
    html += kpis([
      ['Visitas con suplemento consumido', p1(im.adherenciaVisitasPct), 'entre visitas con respuesta'],
      ['Adherencia alta (≥ 75 % de visitas)', p1(im.adherenciaAltaPct), im.adherenciaAlta + ' de ' + im.adherenciaN + ' beneficiarios'],
      ['Asistieron a sesión demostrativa', p1(im.conSesionPct), im.conSesion + ' beneficiarios · ' + im.sesionesTotal + ' registros de sesión']
    ]);
    html += impactoAlimentosHtml();
    html += tarjetaGrafico('g-ind-imp', 'Prácticas clave: primera vs última visita', 'Mismos beneficiarios en ambos momentos. Vivienda saludable compara la ficha de vivienda (datos_viviendas) con la última visita.',
      [['Primera visita / línea de base', COLOR.serie1], ['Última visita', COLOR.serie2]]);
    html += tarjetaTabla('t-ind-imp', 'Prácticas clave', [['indicador', 'Indicador'], ['n', 'Beneficiarios', 'num'], ['inicioPct', 'Primera visita / base', 'pct'], ['ultimaPct', 'Última visita', 'pct']], im.indicadores);
    html += tarjetaGrafico('g-factores', 'Cambio promedio de Hb según cada factor', 'Beneficiarios con 2 o más Hb. Es una comparación descriptiva: con pocos casos no prueba causa-efecto.',
      [['Con el factor (Sí)', COLOR.serie1], ['Sin el factor (No)', COLOR.serie2]]);
    html += tarjetaTabla('t-factores', 'Hb según factores', [['factor', 'Factor'], ['grupo', 'Grupo'], ['n', 'n', 'num'], ['hbInicial', 'Hb inicial', 'num'], ['hbActual', 'Hb actual', 'num'],
      ['cambioProm', 'Cambio prom.', 'num'], ['salenPct', '% sale de anemia', 'pct']], im.factores);
    html += tarjetaTabla('t-motivos', 'Motivos para no consumir el suplemento', [['motivo', 'Motivo'], ['visitas', 'Visitas', 'num']], im.motivosNoConsumo);
    $('#tab-impacto').innerHTML = html;
    impactoAlimentosGraficos();

    crear('g-ind-imp', { type: 'bar', data: { labels: im.indicadores.map(function (i) { return partir(i.indicador.replace(/\s*\(.*\)/, '')); }), datasets: [
      barrasRedondeadas({ label: 'Primera visita / base', data: im.indicadores.map(function (i) { return i.inicioPct; }), backgroundColor: COLOR.serie1 }),
      barrasRedondeadas({ label: 'Última visita', data: im.indicadores.map(function (i) { return i.ultimaPct; }), backgroundColor: COLOR.serie2 })] },
      options: { scales: ejes('% de beneficiarios', { max: 100, ticks: { callback: function (v) { return v + ' %'; } } }), plugins: { valores: { mostrar: true, formato: p1 },
        tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + p1(c.raw) + ' (n=' + im.indicadores[c.dataIndex].n + ')'; } } } } } });
    var fs = []; im.factores.forEach(function (f) { if (fs.indexOf(f.factor) < 0) fs.push(f.factor); });
    function val(f, g) { var x = im.factores.filter(function (y) { return y.factor === f && y.grupo === g; })[0]; return x; }
    crear('g-factores', { type: 'bar', data: { labels: fs.map(function (f) { return partir(f.replace(/\s*\(.*\)/, '')); }), datasets: ['Sí', 'No'].map(function (g, k) {
      return barrasRedondeadas({ label: g === 'Sí' ? 'Con el factor' : 'Sin el factor', data: fs.map(function (f) { return val(f, g).cambioProm; }), backgroundColor: k ? COLOR.serie2 : COLOR.serie1 });
    }) }, options: { scales: ejes('Cambio de Hb (g/dL)', { beginAtZero: true }), plugins: { valores: { mostrar: true },
      tooltip: { callbacks: { label: function (c) { var x = val(fs[c.dataIndex], c.datasetIndex ? 'No' : 'Sí'); return c.dataset.label + ': ' + n1(c.raw) + ' g/dL (n=' + x.n + ')'; } } } } } });
  }
  /** Impacto de los alimentos: Hb antes y después de las entregas, por número de entregas y puntualidad. */
  function impactoAlimentosHtml() {
    var a = resultado.alimentos, x = a.impacto, t = x.total;
    var cab = '<div class="tarjeta" id="impacto-alimentos"><h2>¿Cambió la hemoglobina con los alimentos entregados?</h2>';
    if (!a.version || !a.hayHoja) return cab + avisoAlimentos() + '</div>';
    var falta = (x.sinPosterior ? 'A ' + plural(x.sinPosterior, 'niño/a le', 'niños/as les') + ' falta una Hb posterior a la primera entrega: anótela en <b>' + esc((datos.columnasAlimentos || {}).final || 'la columna del resultado final') + '</b> de la hoja Alimentos. ' : '') +
      (x.sinInicial ? 'A ' + plural(x.sinInicial, 'niño/a le', 'niños/as les') + ' falta la Hb inicial. ' : '');
    if (!t.n) return cab + avisoAlimentos() + '<div class="aviso">' + (x.enHoja ? 'Todavía no se puede medir el impacto. ' + falta : 'Sin entregas de alimentos con los filtros actuales.') + '</div></div>';
    var html = cab + '<p class="nota">Compara la Hb inicial de la hoja Alimentos con la última Hb tomada después de la primera entrega (último tamizaje o visita). Mismos niños/as antes y después.</p>' +
      '<p class="frase">En <b>' + plural(t.n, 'niño/a', 'niños/as') + '</b> con las dos mediciones, la Hb ' + (t.cambio ? (t.cambio > 0 ? 'subió' : 'bajó') + ' en promedio <b>' + n1(Math.abs(t.cambio)) + ' g/dL</b>' : '<b>no cambió</b> en promedio') + ' (de ' + n1(t.hbInicial) + ' a ' + n1(t.hbPosterior) + '). ' +
      (t.conAnemia ? '<b>' + t.salen + ' de ' + t.conAnemia + '</b> que empezaron con anemia ' + (t.salen === 1 ? 'salió' : 'salieron') + ' de ella (' + p1(t.salenPct) + ')' + (t.pocosAnemia ? ', pero son pocos casos' : '') + '.' : 'Ninguno empezó con anemia.') + '</p>' +
      '<div class="aviso"><b>Es una descripción, no prueba de causa.</b> No hay un grupo sin alimentos para comparar, y la Hb también cambia por el suplemento de hierro, la dieta, las enfermedades y la edad. «Pocos casos»: menos de ' + x.minCasos + '.</div>' +
      avisoAlimentos() + (falta ? '<p class="nota">' + falta + 'No entran en esta comparación.</p>' : '') +
      (resultado.seguimiento.ignoraDesde ? '<p class="nota">Esta sección usa toda la historia hasta la fecha final: no aplica el filtro Visitas desde.</p>' : '') + '</div>';
    html += '<div class="fila">' + tarjetaGrafico('g-alim-cambio', 'Cambio medio de Hb según las entregas', 'g/dL, Hb posterior menos Hb inicial.', LEY_CASOS(x)) +
      tarjetaGrafico('g-alim-sale', '% que sale de anemia según las entregas', 'Entre quienes empezaron con anemia. Corte de la ' + NORMA_TXT + '.', LEY_CASOS(x)) + '</div>';
    html += tarjetaTabla('t-alim-impacto', 'Impacto de los alimentos en la Hb', [['comparacion', 'Comparación'], ['grupo', 'Grupo'], ['n', 'Niños/as', 'num'], ['hbInicial', 'Hb inicial', 'num'], ['hbPosterior', 'Hb posterior', 'num'], ['cambio', 'Cambio medio', 'num'],
      ['desviacion', 'Desv. estándar', 'num'], ['conAnemia', 'Con anemia inicial', 'num'], ['salen', 'Salen', 'num'], ['salenPct', '% que sale', 'pct'], ['nota', 'Casos']], x.grupos.concat([Object.assign({ _total: true }, t)]),
      'Se cuentan las entregas recibidas hasta el día de la Hb posterior. A tiempo: ninguna entrega pasó de ' + x.plazo + ' días desde la anterior, ni quedó pendiente una que ya tocaba.' +
      (x.sinFechaHb ? ' ' + plural(x.sinFechaHb, 'Hb posterior no tiene', 'Hb posteriores no tienen') + ' fecha: se cuentan todas sus entregas hasta el ' + fecha(resultado.fechaReferencia) + '.' : '') +
      (x.sinFechaEntrega ? ' ' + plural(x.sinFechaEntrega, 'niño/a no entra', 'niños/as no entran') + ' en Puntualidad por no tener entregas o faltarles la fecha.' : ''));
    html += tarjetaTabla('t-alim-casos', 'Hb antes y después de los alimentos, por niño/a', colsPersona().filter(function (c) { return !imprimiendo || c[0] !== 'direccion'; }).concat([['entregas', 'Entregas', 'num'], ['puntualidad', 'Puntualidad'], ['hbInicial', 'Hb inicial', 'num'], ['hbPosterior', 'Hb posterior', 'num'],
      ['cambio', 'Cambio', 'num'], ['fechaHb', 'Fecha de la Hb', 'fecha'], ['fuente', 'Tomada en'], ['resultado', 'Resultado', 'sev']]), x.casos, 'De mayor a menor cambio.');
    return html;
  }
  function LEY_CASOS(x) { return [[x.minCasos + ' casos o más', COLOR.serie1], ['Pocos casos', COLOR_POCOS]]; }
  function impactoAlimentosGraficos() {
    var x = resultado.alimentos.impacto; if (!x.total.n || !$('#g-alim-cambio')) return;
    var g = x.grupos, dibuja = function (id, campo, n, pocos, eje, formato, extra) {
      crear(id, { type: 'bar', data: { labels: g.map(function (y) { return partir(y.grupo).concat('n=' + y[n]); }), datasets: [barrasRedondeadas({ label: eje, data: g.map(function (y) { return y[campo]; }), backgroundColor: g.map(function (y) { return y[pocos] ? COLOR_POCOS : COLOR.serie1; }) })] },
        options: { scales: ejes(eje, extra), plugins: { valores: { mostrar: true, formato: formato }, tooltip: { callbacks: { label: function (c) { var y = g[c.dataIndex]; return [eje + ': ' + formato(c.raw), 'n = ' + y[n] + (y[pocos] ? ' (pocos casos)' : ''), 'Hb: ' + n1(y.hbInicial) + ' → ' + n1(y.hbPosterior) + ' g/dL']; } } } } } });
    };
    dibuja('g-alim-cambio', 'cambio', 'n', 'pocos', 'Cambio de Hb (g/dL)', n1, { beginAtZero: true });
    dibuja('g-alim-sale', 'salenPct', 'conAnemia', 'pocosAnemia', '% que sale de anemia', p1, { max: 100, beginAtZero: true, ticks: { callback: function (v) { return v + ' %'; } } });
  }
  function partir(t) { var p = t.split(' '), out = [], l = ''; p.forEach(function (w) { if ((l + ' ' + w).trim().length > 18) { out.push(l.trim()); l = w; } else l += ' ' + w; }); out.push(l.trim()); return out; }

  // ------------------------------------------------------------ Pestaña: Agentes
  function pAgentes() {
    var ag = resultado.agentes;
    var top = ag.slice().sort(function (a, b) { return b.visitasRegistradas - a.visitasRegistradas; })[0];
    var atr = ag.reduce(function (s, a) { return s + a.atrasados; }, 0);
    var html = frase(top ? plural(ag.length, 'agente atiende', 'agentes atienden') + ' a los beneficiarios filtrados. Quien registró más visitas es <b>' + esc(top.agente) + '</b> (' + top.visitasRegistradas + '). ' +
      plural(atr, 'beneficiario está atrasado', 'beneficiarios están atrasados') + ' (más de ' + CFG.DIAS_SIN_VISITA + ' días sin visita).' : 'Sin agentes con los filtros actuales.');
    html += '<div class="fila">' + tarjetaGrafico('g-agentes', 'Visitas registradas por agente', 'Visitas dentro del rango de fechas elegido.') +
      tarjetaGrafico('g-meses', 'Visitas por mes', '') + '</div>';
    html += tarjetaTabla('t-agentes', 'Desempeño por agente', [['agente', 'Agente'], ['beneficiarios', 'Beneficiarios', 'num'], ['visitasRegistradas', 'Visitas registradas', 'num'],
      ['promedioVisitas', 'Visitas por beneficiario', 'num'], ['completaron8', 'Con ' + CFG.TOTAL_VISITAS + ' visitas', 'num'], ['atrasados', 'Atrasados', 'num'], ['atrasadosPct', '% atrasados', 'pct'], ['ultimaVisita', 'Última visita', 'fecha']], ag,
      'Atrasado: no completó las ' + CFG.TOTAL_VISITAS + ' visitas y su última visita (o registro) tiene más de ' + CFG.DIAS_SIN_VISITA + ' días.');
    $('#tab-agentes').innerHTML = html;
    crear('g-agentes', { type: 'bar', data: { labels: ag.map(function (a) { return partir(a.agente); }), datasets: [barrasRedondeadas({ label: 'Visitas', data: ag.map(function (a) { return a.visitasRegistradas; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('Visitas', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
    var vm = resultado.visitasPorMes;
    var MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
    crear('g-meses', { type: 'bar', data: { labels: vm.map(function (m) { return MES[+m.mes.slice(5) - 1] + ' ' + m.mes.slice(0, 4); }), datasets: [barrasRedondeadas({ label: 'Visitas', data: vm.map(function (m) { return m.visitas; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('Visitas', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
  }

  // ------------------------------------------------------------ Pestañas: Alertas y Revisar
  function pAlertas() {
    var al = resultado.alertas;
    var c = function (t) { return al.filter(function (a) { return a.tipo === t; }).length; };
    var html = frase(al.length ? 'Hay <b>' + plural(al.length, 'alerta', 'alertas') + '</b>: ' + c('Anemia severa') + ' de anemia severa, ' + c('Hb sin mejora') + ' de Hb sin mejora y ' +
      c('Sin visita reciente') + ' sin visita reciente. Empiece por las de anemia severa.' : 'No hay alertas con los filtros actuales.');
    html += kpis([['Anemia severa', c('Anemia severa'), 'última Hb < ' + n1(L.umbrales({}, null, cfgLocal()).severa) + ' g/dL'], ['Hb sin mejora', c('Hb sin mejora'), 'sigue con anemia y subió < ' + CFG.MEJORA_MIN_GDL + ' g/dL'],
      ['Sin visita reciente', c('Sin visita reciente'), 'más de ' + CFG.DIAS_SIN_VISITA + ' días al ' + fecha(resultado.fechaReferencia)]]);
    html += tarjetaTabla('t-alertas', 'Beneficiarios que requieren atención', [['tipo', 'Alerta']].concat(colsPersona(), [['agente', 'Agente'], ['detalle', 'Detalle', 'largo']]), al);
    $('#tab-alertas').innerHTML = html;
  }
  function pRevisar() {
    var html = frase(resultado.revisar.length ? plural(resultado.revisar.length, 'registro necesita', 'registros necesitan') + ' revisión en el Google Sheet de ' + esc(loc.nombre) + '.' : 'No hay registros por revisar.');
    html += '<div class="aviso">Estos registros no entran en los indicadores (o entran con una advertencia). Corríjalos en el Google Sheet y pulse "Recargar datos". ' +
      'Para ubicarlos en el Sheet use el DNI.</div>';
    html += tarjetaTabla('t-revisar', 'Registros por revisar', [['motivo', 'Motivo', 'largo']].concat(colsPersona(), [['tipo', 'Clasificación']]), resultado.revisar);
    $('#tab-revisar').innerHTML = html;
  }

  // ------------------------------------------------------------ Resumen de 4 números (tablero Impacto)
  var NOMBRE_SEMAFORO = { verde: 'Cumple la meta', ambar: 'En camino', rojo: 'Lejos de la meta', gris: 'Sin datos' };
  function cajaSemaforo(s, detalle) {
    return '<div class="semaforo ' + (s.color || 'gris') + '"><div class="etiqueta">' + esc(s.indicador) + '</div><div class="valor"><i></i>' + (s.valor === null ? 'Sin datos' : p1(s.valor)) + '</div>' +
      '<div class="detalle"><b>' + esc(detalle) + '</b></div><div class="detalle">' + NOMBRE_SEMAFORO[s.color || 'gris'] + ' · meta ' + (s.sentido === 'menor' ? '≤ ' : '≥ ') + n1(s.meta) + ' %</div></div>';
  }
  function resumenCuatro() {
    var q = resultado.cuatro, c = q[0], a = q[1], s = q[2], v = q[3];
    var bien = q.filter(function (x) { return x.color === 'verde'; }), mal = q.filter(function (x) { return x.color === 'rojo'; });
    var nom = function (l) { return l.map(function (x) { return x.indicador.toLowerCase(); }).join(', ').replace(/, ([^,]*)$/, ' y $1'); };
    var fr = c.valor === null ? 'Sin beneficiarios con los filtros actuales.' :
      (s.n ? 'De ' + plural(s.n, 'persona que empezó', 'personas que empezaron') + ' con anemia y se volvieron a medir, <b>' + plural(s.casos, 'ya salió', 'ya salieron') + '</b>. ' : 'Todavía no se puede saber cuántos salen de anemia: falta la segunda Hb. ') +
      (bien.length ? 'Va bien: ' + nom(bien) + '. ' : '') + (mal.length ? 'Lo más urgente: ' + nom(mal) + '.' : '') +
      (a.n < c.n ? ' Ojo: solo ' + a.n + ' de ' + c.n + ' personas tienen Hb medida.' : '');
    var filas = q.map(function (x) { return { indicador: x.indicador, valor: x.valor, casos: x.casos, n: x.n, de: x.de, meta: (x.sentido === 'menor' ? '≤ ' : '≥ ') + n1(x.meta) + ' %', estado: NOMBRE_SEMAFORO[x.color || 'gris'] }; });
    tablas['t-cuatro'] = { titulo: 'El resultado en 4 números', filas: filas, cols: [['indicador', 'Indicador'], ['valor', 'Resultado', 'pct'], ['casos', 'Casos', 'num'], ['n', 'De', 'num'], ['de', 'Quiénes'], ['meta', 'Meta'], ['estado', 'Semáforo']] };
    return '<div class="tarjeta cuatro"><div class="tarjeta-cab"><div><h2>El resultado en 4 números</h2></div><div class="botones"><button class="mini" data-pngt="t-cuatro">PNG</button>' + botonesDatos('t-cuatro') + '</div></div>' +
      '<p class="cuatro-frase">' + fr + '</p><div class="semaforos">' + q.map(function (x) { return cajaSemaforo(x, x.casos + ' de ' + x.n + ' ' + x.de + (x.pocos ? ' · pocos casos' : '')); }).join('') + '</div></div>';
  }

  // ------------------------------------------------------------ Tablero Seguimiento
  var NORMA_TXT = 'NTS N.º 213-MINSA/DGIESP-2024';
  function avisoDesde() {
    return resultado.seguimiento.ignoraDesde ? '<div class="aviso">El filtro <b>Visitas desde</b> solo cambia la cascada. Para saber si la Hb, el tratamiento y las visitas están al día se usa toda la historia de cada persona hasta la fecha final.</div>' : '';
  }
  function tablaFichaSeguimiento(f) {
    var s = f.seguimiento; if (!s) return '';
    var filas = [{ dato: 'Hb según la norma', valor: s.hbEstado + (s.proximaHb ? ' · próxima: ' + fecha(s.proximaHb) : '') }];
    if (s.tuvoAnemia) {
      filas.push({ dato: 'Tratamiento', valor: s.tratamiento + ' · mes ' + s.mesTratamiento + ' desde la primera Hb con anemia (' + fecha(s.inicio) + ')' });
      s.controles.forEach(function (c) { if (c.estado !== 'na') filas.push({ dato: 'Control de Hb, mes ' + c.mes, valor: c.texto }); });
    }
    filas.push({ dato: 'Qué hacer', valor: s.accion || 'Nada pendiente esta semana' });
    return tarjetaTabla('t-ficha-seguimiento', 'Seguimiento', [['dato', 'Dato'], ['valor', 'Situación', 'largo']], filas);
  }
  /** Barras horizontales apiladas por estado. series: [[clave, nombre, color]] */
  function apiladoConteo(id, etiquetas, filas, series) {
    crear(id, { type: 'bar', data: { labels: etiquetas, datasets: series.map(function (s) {
      return { label: s[1], data: filas.map(function (f) { return f[s[0]]; }), backgroundColor: s[2], borderColor: '#fff', borderWidth: { right: 2 }, borderSkipped: false, maxBarThickness: 30 };
    }) }, options: { indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, grid: { color: COLOR.rejilla }, ticks: { precision: 0 }, title: { display: true, text: 'Personas' } }, y: { stacked: true, grid: { display: false } } },
      plugins: { tooltip: { mode: 'index' } } } });
  }

  function pComoVa() {
    var s = resultado.seguimiento, c = s.cascada, t = s.tamizaje;
    var peor = c.slice(1, 3).sort(function (a, b) { return a.delAnteriorPct - b.delAnteriorPct; })[0];
    var html = frase(c[0].personas ? 'De <b>' + plural(c[0].personas, 'persona registrada', 'personas registradas') + '</b>, ' + c[1].personas + ' recibieron visita, ' + c[2].personas + ' tienen Hb medida, ' +
      c[3].personas + ' empezaron con anemia y <b>' + plural(c[4].personas, 'ya salió', 'ya salieron') + '</b>. ' +
      (peor.delAnteriorPct < 100 ? 'El mayor freno está en <b>' + (peor === c[1] ? 'la primera visita' : 'la medición de Hb') + '</b>: solo llega ' + p1(peor.delAnteriorPct) + ' del paso anterior.' : '') : 'Sin beneficiarios con los filtros actuales.');
    html += avisoDesde();
    html += tarjetaGrafico('g-cascada', 'Camino de la intervención: ¿hasta dónde llega cada persona?', 'Entre paréntesis, el porcentaje que viene del paso anterior.', null, 280);
    html += tarjetaTabla('t-cascada', 'Datos del camino', [['paso', 'Paso'], ['personas', 'Personas', 'num'], ['delAnteriorPct', '% del paso anterior', 'pct'], ['delTotalPct', '% de los registrados', 'pct']], c,
      '"Con anemia" es la primera Hb y "salieron" la última, igual que en el tablero Impacto.');
    html += '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>¿La hemoglobina está al día?</h2><p class="nota">Al día: la última Hb está dentro del plazo de la norma técnica (' + NORMA_TXT + ') para su edad o su tratamiento.' +
      (t.aunNo ? ' No se cuenta a ' + plural(t.aunNo, 'niño/a menor', 'niños/as menores') + ' de 6 meses.' : '') + '</p></div></div><div class="semaforos">' + cajaSemaforo(t, t.alDia + ' de ' + t.n + ' personas') + '</div>' +
      kpis([['Al día', t.alDia, 'dentro del plazo'], ['Vencida', t.vencida, 'ya pasó su plazo'], ['Nunca medida', t.nunca, 'sin ninguna Hb']]) + '</div>';
    var g = s.porGrupo;
    html += tarjetaGrafico('g-tamizaje', 'Hb al día por grupo de edad', 'Edad actual: la del registro más el tiempo transcurrido.', [['Al día', COLOR.bueno], ['Vencida', COLOR.moderada], ['Nunca medida', '#8a8f98']], Math.max(180, g.length * 44 + 90));
    html += tarjetaTabla('t-tamizaje', 'Hb al día por grupo de edad', [['grupo', 'Grupo'], ['plazoDias', 'Plazo sin anemia (días)', 'num'], ['total', 'Personas', 'num'], ['alDia', 'Al día', 'num'], ['vencida', 'Vencida', 'num'], ['nunca', 'Nunca medida', 'num'], ['alDiaPct', '% al día', 'pct']], g,
      'Con anemia el plazo es más corto: control cada mes. Plazos editables en js/config.js → NORMA.');
    $('#tab-comova').innerHTML = html;
    crear('g-cascada', { type: 'bar', data: { labels: c.map(function (x) { return x.paso; }),
      datasets: [{ label: 'Personas', data: c.map(function (x) { return x.personas; }), backgroundColor: c.map(function (x, i) { return i === 4 ? COLOR.bueno : i === 3 ? COLOR.severa : COLOR.serie1; }), borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 34 }] },
      options: { indexAxis: 'y', layout: { padding: { right: 80 } }, scales: { x: { beginAtZero: true, grid: { color: COLOR.rejilla }, ticks: { precision: 0 } }, y: { grid: { display: false } } },
        plugins: { valores: { mostrar: true, horizontal: true, formato: function (v, j) { return v + (j && c[j].delAnteriorPct !== null ? ' (' + p1(c[j].delAnteriorPct) + ')' : ''); } } } } });
    apiladoConteo('g-tamizaje', g.map(function (x) { return x.grupo; }), g, [['alDia', 'Al día', COLOR.bueno], ['vencida', 'Vencida', COLOR.moderada], ['nunca', 'Nunca medida', '#8a8f98']]);
  }

  function pTratamiento() {
    var s = resultado.seguimiento, k = s.controles, t = s.tratamiento;
    var html = frase(t.length ? '<b>' + plural(t.length, 'persona tuvo', 'personas tuvieron') + '</b> anemia en alguna medición. ' +
      'Controles de Hb hechos, entre quienes ya les tocaba: ' + k.filter(function (c) { return c.debian; }).map(function (c) { return '<b>' + c.hecho + ' de ' + c.debian + '</b> al ' + (c.mes === 1 ? 'mes' : 'mes ' + c.mes); }).join(', ') + '. ' +
      (s.yaPuedenCompletar ? '<b>' + s.completaron + ' de ' + s.yaPuedenCompletar + '</b> que ya cumplieron 6 meses completaron el tratamiento.' : 'Nadie cumple todavía los 6 meses de tratamiento, así que aún no puede haber altas.')
      : 'Nadie tuvo anemia con los filtros actuales.');
    html += avisoDesde();
    html += kpis([['En seguimiento por anemia', t.length, 'anemia en alguna Hb'], ['No toman el suplemento', s.noToman, 'según su última visita con respuesta'], ['Con anemia sin mejora', s.sinMejora, 'subió menos de ' + CFG.MEJORA_MIN_GDL + ' g/dL'],
      ['Completaron el tratamiento', s.completaron, '6 meses, suplemento y Hb final normal']]);
    html += tarjetaGrafico('g-controles', '¿Se hicieron los controles de Hb a tiempo?', 'Controles de la norma (' + NORMA_TXT + '), contados desde la primera Hb con anemia. El de 2 meses es solo para niños/as de 6 a 35 meses.',
      [['Hecho', COLOR.bueno], ['Toca ahora', COLOR.serie1], ['No se hizo', COLOR.severa], ['Aún no toca', '#c3c7cd']], k.length * 44 + 90);
    html += tarjetaTabla('t-controles', 'Controles de Hb del tratamiento', [['control', 'Control'], ['hecho', 'Hecho', 'num'], ['no', 'No se hizo', 'num'], ['toca', 'Toca ahora', 'num'], ['aun', 'Aún no toca', 'num'], ['hechoPct', '% hecho', 'pct']], k,
      '% hecho = hechos / a quienes ya les tocaba (hechos + no se hizo + toca ahora).');
    html += tarjetaTabla('t-tratamiento', 'Seguimiento del tratamiento por persona', colsPersona().concat([['inicio', 'Inicio', 'fecha'], ['hbInicio', 'Hb inicio', 'num'], ['mesTratamiento', 'Mes', 'num']],
      k.map(function (c) { return ['control' + c.mes, c.control, 'sev']; }), [['suplemento', 'Tomó suplemento'], ['hbActual', 'Última Hb', 'num'], ['estadoActual', 'Estado actual', 'sev'], ['tratamiento', 'Tratamiento', 'sev'], ['agente', 'Agente']]).filter(function (c) { return !imprimiendo || ['alias', 'direccion', 'hbInicio', 'estadoActual', 'mesTratamiento', 'agente'].indexOf(c[0]) < 0; }), t,   // en el PDF, solo lo que cabe en A4
      'Inicio = primera Hb con anemia, porque el Sheet no guarda la fecha en que empezó el hierro. Entre paréntesis, cuánto subió o bajó la Hb. La norma espera al menos +1 g/dL al primer mes.');
    $('#tab-tratamiento').innerHTML = html;
    apiladoConteo('g-controles', k.map(function (c) { return c.control; }), k, [['hecho', 'Hecho', COLOR.bueno], ['toca', 'Toca ahora', COLOR.serie1], ['no', 'No se hizo', COLOR.severa], ['aun', 'Aún no toca', '#c3c7cd']]);
  }

  // ------------------------------------------------------------ Pestaña: Alimentos (entregas de papillas y chocolates)
  function pAlimentos() {
    var a = resultado.alimentos, N = a.porNino, i;
    var total = a.productos.map(function (p) { return n1(p.cantidad) + ' ' + p.producto.toLowerCase(); }).join(' y ') || '0';
    var html = frase(a.personas ? '<b>' + plural(a.conEntrega, 'niño/a recibió', 'niños/as recibieron') + '</b> alimentos: <b>' + total + '</b> en ' + plural(a.entregas, 'entrega', 'entregas') + '. ' +
      plural(a.completaron, 'completó', 'completaron') + ' sus ' + N + ' entregas y <b>' + plural(a.atrasadas, 'tiene una entrega atrasada', 'tienen una entrega atrasada') + '</b>. ' +
      (a.medidos ? plural(a.medidos, 'ya tiene', 'ya tienen') + ' Hb posterior: subió ' + n1(a.mejoraProm) + ' g/dL en promedio.' : 'Nadie tiene todavía una Hb posterior a la primera entrega.') : 'Sin entregas de alimentos con los filtros actuales.');
    html += avisoAlimentos() + avisoDesde();
    if (a.personas && !imprimiendo) html += '<p><button type="button" class="sec" data-ir="impacto">Ver el impacto de los alimentos en la Hb</button></p>';
    if (a.personas) {
      html += kpis([['En la hoja Alimentos', a.personas, 'de ' + a.registrados + ' beneficiarios registrados'], [a.productos.length > 1 ? 'Unidades entregadas' : (a.productos[0] || { producto: 'Papillas' }).producto + ' entregadas', a.productos.length > 1 ? total : n1((a.productos[0] || { cantidad: 0 }).cantidad), plural(a.entregas, 'entrega', 'entregas')],
        ['Completaron las ' + N + ' entregas', a.completaron, 'de ' + a.personas], ['Entrega atrasada', a.atrasadas, a.tocaAhora ? 'y a ' + a.tocaAhora + ' le toca ahora' : 'pasó su fecha prevista'],
        ['Falta último tamizaje', a.faltaTamizaje, a.conFinal + ' con resultado final'], ['Salieron de anemia', a.salieron, 'de ' + a.eranAnemia + ' con anemia inicial y Hb posterior']]);
      html += '<div class="fila">' + tarjetaGrafico('g-alim-numero', 'Niños/as según entregas recibidas', 'Meta: ' + N + ' entregas por niño/a.') + tarjetaGrafico('g-alim-estado', '¿Cómo van las entregas?', 'Situación al ' + fecha(resultado.fechaReferencia) + '.') + '</div>';
      var cols = colsPersona();
      cols = cols.concat([['estado', 'Situación', 'sev'], ['hbInicial', 'Hb inicial', 'num'], ['estadoInicial', 'Estado inicial', 'sev']]);
      for (i = 1; i <= N; i++) cols.push(['entrega' + i, 'Entrega ' + i]);
      cols = cols.concat([['productos', 'Total recibido'], ['proxima', 'Próximo paso previsto', 'fecha'], ['hbActual', 'Hb actual', 'num'], ['fuenteActual', 'Tomada en'], ['mejora', 'Última mejora', 'num'], ['resultado', 'Resultado', 'sev'], ['agente', 'Agente']]);
      if (imprimiendo) cols = cols.filter(function (c) { return ['alias', 'direccion', 'centro', 'estadoInicial', 'productos', 'fuenteActual', 'agente', 'proxima'].indexOf(c[0]) < 0; });   // en el PDF, solo lo que cabe en A4
      html += tarjetaTabla('t-alimentos', 'Entregas por niño/a', cols, a.filas, 'Primero las atrasadas. La entrega se espera ' + ((CFG.ALIMENTOS || {}).DIAS_ENTRE_ENTREGAS || 30) + ' días después de la anterior, o en la fecha ya anotada en la hoja. ' +
        'La Hb actual cambia solo con el último tamizaje o con una visita posterior a la primera entrega.');
      if (a.severidadDistinta) html += '<p class="nota">En ' + plural(a.severidadDistinta, 'caso', 'casos') + ' el estado inicial calculado con la norma y el ajuste por altitud no coincide con el que está escrito en la hoja Alimentos.</p>';
    }
    $('#tab-alimentos').innerHTML = html;
    if (!a.personas) return;
    crear('g-alim-numero', { type: 'bar', data: { labels: a.porNumero.map(function (x) { return plural(x.entregas, 'entrega', 'entregas'); }),
      datasets: [barrasRedondeadas({ label: 'Niños/as', data: a.porNumero.map(function (x) { return x.personas; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('Niños/as', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
    crear('g-alim-estado', { type: 'bar', data: { labels: a.porEstado.map(function (x) { return x.estado; }),
      datasets: [{ label: 'Niños/as', data: a.porEstado.map(function (x) { return x.personas; }), backgroundColor: a.porEstado.map(function (x) { return colorEstado(x.estado); }), borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 34 }] },
      options: { indexAxis: 'y', layout: { padding: { right: 40 } }, scales: { x: { beginAtZero: true, grid: { color: COLOR.rejilla }, ticks: { precision: 0 } }, y: { grid: { display: false } } }, plugins: { valores: { mostrar: true, horizontal: true } } } });
  }

  function pSemana() {
    var s = resultado.seguimiento, l = s.accion, ag = s.porAgente, per = colsPersona();
    var aparte = function (c) { return c[0] === 'dni' || c[0] === 'direccion'; };   // al final, para que "Qué hacer" se vea sin desplazarse
    var html = frase(l.length ? 'Semana del <b>' + fecha(resultado.fechaReferencia) + '</b>: ' + plural(l.length, 'persona necesita', 'personas necesitan') + ' una acción; <b>' + plural(s.urgentes, 'es urgente', 'son urgentes') + '</b>. ' +
      'Para la hoja de un solo agente, elíjalo en el filtro Agente y descargue la lista.' : 'Nada pendiente esta semana con los filtros actuales.');
    html += kpis([['Urgentes', s.urgentes, 'severa, sin mejora o no toma el suplemento'], ['Atrasados', s.atrasados, 'más de ' + CFG.DIAS_SIN_VISITA + ' días sin visita'], ['Sin Hb o vencida', s.faltaHb, 'medir hemoglobina'], ['Con anemia sin mejora', s.sinMejora, 'derivar al puesto de salud']]);
    html += tarjetaTabla('t-semana', 'Lista de acción de la semana', [['agente', 'Agente'], ['prioridad', 'Prioridad', 'sev']].concat(per.filter(function (c) { return !aparte(c); }), [['accion', 'Qué hacer', 'largo'], ['motivos', 'Por qué', 'largo'], ['hbActual', 'Última Hb', 'num'], ['ultimaVisita', 'Última visita', 'fecha']], per.filter(aparte)), l,
      'Ordenada por agente y prioridad. Una persona puede tener varios motivos.');
    html += tarjetaGrafico('g-semana', 'Pendientes por agente', 'Una persona puede contar en más de un motivo.', [['Atrasados', COLOR.serie1], ['Sin Hb o vencida', COLOR.leve], ['Con anemia sin mejora', COLOR.severa]]);
    html += tarjetaTabla('t-semana-agente', 'Pendientes por agente', [['agente', 'Agente'], ['personas', 'Beneficiarios', 'num'], ['conAccion', 'Con pendiente', 'num'], ['urgentes', 'Urgentes', 'num'], ['atrasados', 'Atrasados', 'num'], ['faltaHb', 'Sin Hb o vencida', 'num'], ['sinMejora', 'Sin mejora', 'num'], ['entregas', 'Entrega de alimentos atrasada', 'num']], ag);
    $('#tab-semana').innerHTML = html;
    crear('g-semana', { type: 'bar', data: { labels: ag.map(function (a) { return partir(a.agente); }), datasets: [['atrasados', 'Atrasados', COLOR.serie1], ['faltaHb', 'Sin Hb o vencida', COLOR.leve], ['sinMejora', 'Con anemia sin mejora', COLOR.severa]].map(function (d) {
      return barrasRedondeadas({ label: d[1], data: ag.map(function (a) { return a[d[0]]; }), backgroundColor: d[2] }); }) },
      options: { scales: ejes('Personas', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
  }

  // ------------------------------------------------------------ Inicio
  if (window.DATOS_LOCALES) entrar('');
  else if (sessionStorage.getItem('clave')) entrar(sessionStorage.getItem('clave'));
  else document.querySelectorAll('.js-distrito').forEach(function (e) { e.textContent = LOCS.map(function (l) { return l.nombre; }).join(' y '); });
})();
