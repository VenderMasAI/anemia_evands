/* Interfaz del dashboard de anemia. Requiere config.js, logica.js, Chart.js y SheetJS. */
(function () {
  'use strict';
  var CFG = window.CONFIG;
  var L = window.Logica;
  var COLOR = { bueno: '#0aac23', leve: '#fbb315', moderada: '#f18a59', severa: '#dc3c3d', serie1: '#257de0', serie2: '#f47230', texto: '#191919', texto2: '#666666', rejilla: '#eceef1' };
  var COLOR_SEV = { sin: COLOR.bueno, leve: COLOR.leve, moderada: COLOR.moderada, severa: COLOR.severa };
  var datos = null, resultado = null, graficos = {}, tablas = {}, pestana = 'resumen';
  var $ = function (s) { return document.querySelector(s); };

  document.querySelectorAll('.js-distrito').forEach(function (e) { e.textContent = CFG.DISTRITO; });
  document.title = 'Anemia · ' + CFG.DISTRITO;

  // ------------------------------------------------------------ Acceso y carga
  function pedirDatos(clave) {
    if (window.DATOS_LOCALES) return Promise.resolve({ ok: true, datos: window.DATOS_LOCALES });
    if (!CFG.API_URL || CFG.API_URL.indexOf('http') !== 0) return Promise.resolve({ ok: false, error: 'Falta configurar API_URL en js/config.js.' });
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ clave: clave }) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'No se pudo conectar con la API. Revise su internet o la URL de Apps Script.' }; });
  }

  function entrar(clave) {
    var btn = $('#btn-entrar'); btn.disabled = true; btn.textContent = 'Cargando…';
    $('#login-error').textContent = '';
    return pedirDatos(clave).then(function (r) {
      btn.disabled = false; btn.textContent = 'Entrar';
      if (!r.ok) { $('#login-error').textContent = r.error || 'Error desconocido.'; sessionStorage.removeItem('clave'); mostrarLogin(); return; }
      sessionStorage.setItem('clave', clave);
      datos = r.datos;
      $('#login').hidden = true; $('#app').hidden = false;
      iniciarFiltros();
      refrescar();
    });
  }
  function mostrarLogin() { $('#login').hidden = false; $('#app').hidden = true; }

  $('#form-login').addEventListener('submit', function (e) { e.preventDefault(); entrar($('#clave').value); });
  $('#btn-salir').addEventListener('click', function () { sessionStorage.removeItem('clave'); datos = null; $('#clave').value = ''; mostrarLogin(); });
  $('#btn-actualizar').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Actualizando…';
    pedirDatos(sessionStorage.getItem('clave')).then(function (r) {
      b.disabled = false; b.textContent = 'Actualizar datos';
      if (r.ok) { datos = r.datos; refrescar(); } else { alert(r.error); }
    });
  });

  // ------------------------------------------------------------ Filtros
  function opciones(sel, lista) {
    sel.innerHTML = lista.map(function (o) { return '<option value="' + esc(o.valor) + '">' + esc(o.texto) + '</option>'; }).join('');
  }
  function iniciarFiltros() {
    var base = L.analizar(datos, {}, CFG);
    var cap = (datos.ccpp || []).filter(function (c) { return c.categoria === 'Capital'; })[0];
    opciones($('#f-ccpp'), [{ valor: 'todos', texto: 'Todo el distrito' }, { valor: 'capital', texto: (cap ? cap.nombre : 'Capital') + ' (capital)' }, { valor: 'anexos', texto: 'Solo anexos y centros poblados' }]
      .concat(base.opciones.centros.filter(function (c) { return !/capital/.test(c.texto); }).map(function (c) { return { valor: c.valor, texto: '· ' + c.texto }; })));
    opciones($('#f-agente'), [{ valor: 'todos', texto: 'Todos' }].concat(base.opciones.agentes));
  }
  function filtrosActuales() {
    return { ccpp: $('#f-ccpp').value, tipo: $('#f-tipo').value, agente: $('#f-agente').value, desde: $('#f-desde').value || null, hasta: $('#f-hasta').value || null };
  }
  $('#filtros').addEventListener('change', refrescar);
  $('#btn-limpiar').addEventListener('click', function () { $('#filtros').reset(); refrescar(); });

  document.querySelectorAll('.pestanas button').forEach(function (b) {
    b.addEventListener('click', function () {
      pestana = b.dataset.tab;
      document.querySelectorAll('.pestanas button').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      document.querySelectorAll('.panel').forEach(function (p) { p.hidden = p.id !== 'tab-' + pestana; });
      dibujar();
    });
  });

  function refrescar() {
    resultado = L.analizar(datos, filtrosActuales(), CFG);
    var g = new Date(datos.generado), gen = isNaN(g) ? '—' : g.toLocaleString('es-PE');
    $('#info-datos').textContent = 'Datos del Google Sheet al ' + gen + ' · fecha de referencia para alertas: ' + fecha(resultado.fechaReferencia);
    $('#n-alertas').textContent = resultado.alertas.length || '';
    $('#n-revisar').textContent = resultado.revisar.length || '';
    dibujar();
  }

  function dibujar() {
    Object.keys(graficos).forEach(function (k) { graficos[k].destroy(); });
    graficos = {}; tablas = {};
    ({ resumen: pResumen, resultados: pResultados, evolucion: pEvolucion, impacto: pImpacto, agentes: pAgentes, alertas: pAlertas, revisar: pRevisar })[pestana]();
  }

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
      '<div class="botones"><button class="mini" data-png="' + id + '" title="Descargar imagen">PNG</button></div></div>' +
      '<div class="lienzo' + (alto ? ' alto' : '') + '"><canvas id="' + id + '" role="img" aria-label="' + esc(titulo) + '"></canvas></div>' +
      (leyenda ? '<div class="leyenda">' + leyenda.map(function (l) { return '<span><i style="background:' + l[1] + '"></i>' + esc(l[0]) + '</span>'; }).join('') + '</div>' : '') + '</div>';
  }
  /** cols: [[clave, título, tipo('num'|'pct'|'fecha'|'sev'|undefined)]] */
  function tarjetaTabla(id, titulo, cols, filas, nota) {
    tablas[id] = { titulo: titulo, cols: cols, filas: filas };
    var cuerpo = filas.length ? '<div class="tabla-env"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      filas.map(function (f) {
        return '<tr>' + cols.map(function (c) {
          var v = f[c[0]];
          if (c[2] === 'num') return '<td class="num">' + n1(v) + '</td>';
          if (c[2] === 'pct') return '<td class="num">' + p1(v) + '</td>';
          if (c[2] === 'fecha') return '<td>' + fecha(v) + '</td>';
          if (c[2] === 'sev') return '<td>' + (v ? '<span class="estado" style="--c:' + colorEstado(v) + '">' + esc(v) + '</span>' : '—') + '</td>';
          return '<td>' + esc(v === null || v === undefined ? '—' : v) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="vacio">Sin registros con los filtros actuales.</p>';
    return '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>' + esc(titulo) + '</h2>' + (nota ? '<p class="nota">' + nota + '</p>' : '') + '</div>' +
      '<div class="botones"><button class="mini" data-xlsx="' + id + '">Excel</button><button class="mini" data-csv="' + id + '">CSV</button></div></div>' + cuerpo + '</div>';
  }
  function colorEstado(v) {
    if (/sin anemia|salió/i.test(v)) return COLOR.bueno;
    if (/leve/i.test(v)) return COLOR.leve;
    if (/moderada/i.test(v)) return COLOR.moderada;
    if (/severa|bajó/i.test(v)) return COLOR.severa;
    if (/mejoró/i.test(v)) return COLOR.serie1;
    return '#8a8f98';
  }
  var LEY_SEV = [['Sin anemia', COLOR.bueno], ['Leve', COLOR.leve], ['Moderada', COLOR.moderada], ['Severa', COLOR.severa]];

  // ------------------------------------------------------------ Descargas
  document.addEventListener('click', function (e) {
    var t = e.target;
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
  function nombreArchivo(id) { return 'anemia_' + CFG.DISTRITO.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-') + '_' + id + '_' + new Date().toISOString().slice(0, 10); }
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
            x.fillText((o.formato || n1)(v), el.x, el.y - 6);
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
  function pResumen() {
    var r = resultado.resumen;
    var html = kpis([
      ['Beneficiarios registrados', r.registrados, r.ninos + ' niños/as · ' + r.gestantes + ' gestantes'],
      ['Cobertura (con ≥ 1 visita)', p1(r.coberturaPct), r.conVisita + ' de ' + r.registrados],
      ['Avance de visitas', p1(r.avancePct), r.visitas + ' de ' + r.visitasEsperadas + ' esperadas (' + CFG.TOTAL_VISITAS + ' c/u)'],
      ['Completaron las ' + CFG.TOTAL_VISITAS + ' visitas', r.completaron8, p1(r.registrados ? 100 * r.completaron8 / r.registrados : null)],
      ['Con anemia (última Hb)', p1(r.anemiaActualPct), r.conHbActual + ' con Hb medida · ' + r.sinHb + ' sin Hb aún'],
      ['Registros por revisar', r.porRevisar, 'ver pestaña "Revisar datos"']
    ]);
    if (datos.avisos && datos.avisos.length) html += '<div class="aviso">' + datos.avisos.map(esc).join('<br>') + '</div>';
    html += '<div class="fila">' + tarjetaGrafico('g-dist', 'Beneficiarios según número de visitas recibidas', 'Meta: ' + CFG.TOTAL_VISITAS + ' visitas por beneficiario.') +
      tarjetaGrafico('g-cob-centro', 'Avance de visitas por centro poblado', '% de visitas realizadas sobre las esperadas.') + '</div>';
    html += tarjetaTabla('t-centros', 'Cobertura por centro poblado', [['centro', 'Centro poblado'], ['registrados', 'Registrados', 'num'], ['conVisita', 'Con visita', 'num'], ['visitas', 'Visitas', 'num'],
      ['avancePct', 'Avance', 'pct'], ['completaron8', 'Con ' + CFG.TOTAL_VISITAS + ' visitas', 'num'], ['anemiaActualPct', 'Anemia actual', 'pct']], r.porCentro);
    $('#tab-resumen').innerHTML = html;
    crear('g-dist', { type: 'bar', data: { labels: r.distVisitas.map(function (d) { return d.visitas + (d.visitas === 1 ? ' visita' : ' visitas'); }),
      datasets: [barrasRedondeadas({ label: 'Beneficiarios', data: r.distVisitas.map(function (d) { return d.beneficiarios; }), backgroundColor: COLOR.serie1 })] },
      options: { scales: ejes('Beneficiarios', { ticks: { precision: 0 } }), plugins: { valores: { mostrar: true } } } });
    var pc = r.porCentro.slice().sort(function (a, b) { return b.avancePct - a.avancePct; });
    crear('g-cob-centro', { type: 'bar', data: { labels: pc.map(function (c) { return c.centro; }),
      datasets: [{ label: 'Avance', data: pc.map(function (c) { return c.avancePct; }), backgroundColor: COLOR.serie1, borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 26 }] },
      options: { indexAxis: 'y', scales: { x: { min: 0, max: 100, grid: { color: COLOR.rejilla }, ticks: { callback: function (v) { return v + ' %'; } } }, y: { grid: { display: false } } },
        plugins: { tooltip: { callbacks: { label: function (c) { return 'Avance: ' + p1(c.raw); } } } } } });
  }

  // ------------------------------------------------------------ Pestaña: Resultados
  function pResultados() {
    var r = resultado.resultados;
    var html = kpis([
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
      (r.sexoDisponible ? tarjetaGrafico('g-sexo', 'Anemia actual por sexo', '% con anemia en la última Hb.')
        : '<div class="tarjeta"><h2>Anemia por sexo</h2><p class="nota">El Sheet no tiene columna de sexo. Agregue la columna <b>dat_sexo</b> en datos_personales y este gráfico aparecerá solo.</p></div>') + '</div>';
    html += tarjetaTabla('t-resultados', 'Resultado por beneficiario (alias)', [['alias', 'Alias'], ['centro', 'Centro poblado'], ['tipo', 'Tipo'], ['visitas', 'Visitas', 'num'], ['hbInicial', 'Hb inicial', 'num'],
      ['hbActual', 'Hb actual', 'num'], ['cambio', 'Cambio', 'num'], ['estadoInicial', 'Estado inicial', 'sev'], ['estadoActual', 'Estado actual', 'sev'], ['resultado', 'Resultado', 'sev']], r.tabla,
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
    var ev = resultado.evolucion, ind = resultado.individuales;
    var html = tarjetaGrafico('g-evol', 'Hemoglobina promedio por visita', 'Barra roja: promedio bajo el corte de 11 g/dL · verde: igual o mayor. n = beneficiarios con Hb medida en esa visita.',
      [['Promedio < 11 g/dL (con anemia)', COLOR.severa], ['Promedio ≥ 11 g/dL', COLOR.bueno]], true);
    html += tarjetaGrafico('g-evol-sev', 'Porcentaje de anemia por severidad en cada visita', '% de beneficiarios con Hb medida en esa visita.', LEY_SEV);
    html += '<div class="tarjeta"><div class="tarjeta-cab"><div><h2>Evolución individual</h2><p class="nota">Solo se muestra el alias. El código de 4 caracteres distingue alias repetidos.</p></div>' +
      '<div class="botones"><button class="mini" data-png="g-ind">PNG</button></div></div>' +
      '<div class="selector-ind"><label for="sel-ind">Beneficiario</label><select id="sel-ind">' + ind.map(function (i, k) { return '<option value="' + k + '">' + esc(i.etiqueta) + '</option>'; }).join('') + '</select></div>' +
      (ind.length ? '<div class="lienzo"><canvas id="g-ind" role="img" aria-label="Evolución individual de hemoglobina"></canvas></div>' : '<p class="vacio">Sin beneficiarios con Hb medida.</p>') + '</div>';
    html += tarjetaTabla('t-evol', 'Datos por visita', [['visita', 'Visita'], ['n', 'Con Hb', 'num'], ['hbProm', 'Hb promedio', 'num'], ['anemiaPct', '% anemia', 'pct'],
      ['levePct', '% leve', 'pct'], ['moderadaPct', '% moderada', 'pct'], ['severaPct', '% severa', 'pct']], ev);
    $('#tab-evolucion').innerHTML = html;

    crear('g-evol', { type: 'bar', data: { labels: ev.map(function (e) { return [e.visita, 'n=' + e.n]; }),
      datasets: [barrasRedondeadas({ label: 'Hb promedio', data: ev.map(function (e) { return e.hbProm; }), backgroundColor: ev.map(function (e) { return e.hbProm !== null && e.hbProm < 11 ? COLOR.severa : COLOR.bueno; }) })] },
      options: { scales: ejes('Hb promedio (g/dL)', { suggestedMax: 14 }), plugins: { lineaCorte: { valor: 11, texto: 'Corte 11 g/dL' }, valores: { mostrar: true },
        tooltip: { callbacks: { label: function (c) { var e = ev[c.dataIndex]; return ['Hb promedio: ' + n1(c.raw) + ' g/dL', 'Con anemia: ' + p1(e.anemiaPct), 'n = ' + e.n]; } } } } } });
    apiladoSeveridad('g-evol-sev', ev.map(function (e) { return [e.visita, 'n=' + e.n]; }), ev, 'Pct');
    function individual(k) {
      if (graficos['g-ind']) graficos['g-ind'].destroy();
      var i = ind[k]; if (!i) return;
      crear('g-ind', { type: 'line', data: { labels: i.serie.map(function (_, j) { return 'V' + (j + 1); }),
        datasets: [{ label: 'Hb', data: i.serie, spanGaps: true, borderColor: COLOR.serie1, borderWidth: 2, pointRadius: 6, pointHoverRadius: 8,
          pointBackgroundColor: i.serie.map(function (v) { return v !== null && v < i.corte ? COLOR.severa : COLOR.bueno; }), pointBorderColor: '#fff', pointBorderWidth: 2 }] },
        options: { scales: ejes('Hb (g/dL)', { suggestedMin: 6, suggestedMax: 14, beginAtZero: false }), plugins: { lineaCorte: { valor: i.corte }, valores: { mostrar: true },
          tooltip: { callbacks: { label: function (c) { return 'Hb: ' + n1(c.raw) + ' g/dL'; } } } } } });
    }
    var sel = $('#sel-ind'); if (sel) { sel.addEventListener('change', function () { individual(+sel.value); }); individual(0); }
  }

  // ------------------------------------------------------------ Pestaña: Impacto
  function pImpacto() {
    var im = resultado.impacto;
    var html = kpis([
      ['Visitas con suplemento consumido', p1(im.adherenciaVisitasPct), 'entre visitas con respuesta'],
      ['Adherencia alta (≥ 75 % de visitas)', p1(im.adherenciaAltaPct), im.adherenciaAlta + ' de ' + im.adherenciaN + ' beneficiarios'],
      ['Asistieron a sesión demostrativa', p1(im.conSesionPct), im.conSesion + ' beneficiarios · ' + im.sesionesTotal + ' registros de sesión']
    ]);
    html += tarjetaGrafico('g-ind-imp', 'Prácticas clave: primera vs última visita', 'Mismos beneficiarios en ambos momentos. Vivienda saludable compara la ficha de vivienda (datos_viviendas) con la última visita.',
      [['Primera visita / línea de base', COLOR.serie1], ['Última visita', COLOR.serie2]]);
    html += tarjetaTabla('t-ind-imp', 'Prácticas clave', [['indicador', 'Indicador'], ['n', 'Beneficiarios', 'num'], ['inicioPct', 'Primera visita / base', 'pct'], ['ultimaPct', 'Última visita', 'pct']], im.indicadores);
    html += tarjetaGrafico('g-factores', 'Cambio promedio de Hb según cada factor', 'Beneficiarios con 2 o más Hb. Es una comparación descriptiva: con pocos casos no prueba causa-efecto.',
      [['Con el factor (Sí)', COLOR.serie1], ['Sin el factor (No)', COLOR.serie2]]);
    html += tarjetaTabla('t-factores', 'Hb según factores', [['factor', 'Factor'], ['grupo', 'Grupo'], ['n', 'n', 'num'], ['hbInicial', 'Hb inicial', 'num'], ['hbActual', 'Hb actual', 'num'],
      ['cambioProm', 'Cambio prom.', 'num'], ['salenPct', '% sale de anemia', 'pct']], im.factores);
    html += tarjetaTabla('t-motivos', 'Motivos para no consumir el suplemento', [['motivo', 'Motivo'], ['visitas', 'Visitas', 'num']], im.motivosNoConsumo);
    $('#tab-impacto').innerHTML = html;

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
  function partir(t) { var p = t.split(' '), out = [], l = ''; p.forEach(function (w) { if ((l + ' ' + w).trim().length > 18) { out.push(l.trim()); l = w; } else l += ' ' + w; }); out.push(l.trim()); return out; }

  // ------------------------------------------------------------ Pestaña: Agentes
  function pAgentes() {
    var ag = resultado.agentes;
    var html = '<div class="fila">' + tarjetaGrafico('g-agentes', 'Visitas registradas por agente', 'Visitas dentro del rango de fechas elegido.') +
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
    var html = kpis([['Anemia severa', c('Anemia severa'), 'última Hb < 7 g/dL'], ['Hb sin mejora', c('Hb sin mejora'), 'sigue con anemia y subió < ' + CFG.MEJORA_MIN_GDL + ' g/dL'],
      ['Sin visita reciente', c('Sin visita reciente'), 'más de ' + CFG.DIAS_SIN_VISITA + ' días al ' + fecha(resultado.fechaReferencia)]]);
    html += tarjetaTabla('t-alertas', 'Beneficiarios que requieren atención', [['tipo', 'Alerta'], ['alias', 'Alias'], ['centro', 'Centro poblado'], ['agente', 'Agente'], ['detalle', 'Detalle']], al);
    $('#tab-alertas').innerHTML = html;
  }
  function pRevisar() {
    var html = '<div class="aviso">Estos registros no entran en los indicadores (o entran con una advertencia). Corríjalos en el Google Sheet y pulse "Actualizar datos". ' +
      'Para ubicarlos use el alias y el centro poblado; el código es anónimo.</div>';
    html += tarjetaTabla('t-revisar', 'Registros por revisar', [['motivo', 'Motivo'], ['alias', 'Alias'], ['centro', 'Centro poblado'], ['tipo', 'Clasificación'], ['codigo', 'Código anónimo']], resultado.revisar);
    $('#tab-revisar').innerHTML = html;
  }

  // ------------------------------------------------------------ Inicio
  if (window.DATOS_LOCALES) entrar('');
  else if (sessionStorage.getItem('clave')) entrar(sessionStorage.getItem('clave'));
})();
