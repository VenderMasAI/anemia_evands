/* Pantalla del dashboard sencillo. Requiere ../js/config.js, ../js/logica.js y resultado.js */
(function () {
  'use strict';
  var CFG = window.CONFIG, LOCS = CFG.LOCALIDADES, R = window.Resultado, $ = function (s) { return document.querySelector(s); };
  var cache = {}, res = null, loc = LOCS.filter(function (l) { return l.id === sessionStorage.getItem('localidad'); })[0] || LOCS[0];

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function hb(x) { return x === null || x === undefined ? '—' : x.toFixed(1); }
  function num(x) { return x.toLocaleString('es-PE'); }
  function cuantos(n, uno, varios) { return num(n) + ' ' + (n === 1 ? uno : varios); }
  function productos(p) {
    return Object.keys(p).filter(function (k) { return p[k]; }).map(function (k) { return num(p[k]) + ' ' + (p[k] === 1 ? k.toLowerCase().replace(/s$/, '') : k.toLowerCase()); }).join(' y ') || 'sin cantidad anotada';
  }
  function punto(c) { return '<span class="punto ' + c + '"></span>'; }
  function sinTildes(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  // ------------------------------------------------------------ lectura de datos (misma API y contraseña del dashboard completo)
  function pedir(l, clave) {
    if (window.DATOS_LOCALES && window.DATOS_LOCALES[l.id]) return Promise.resolve({ ok: true, datos: window.DATOS_LOCALES[l.id] });
    if (!l.API_URL) return Promise.resolve({ ok: false, error: l.nombre + ' todavía no está conectado (falta su API_URL en js/config.js).' });
    return fetch(l.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ clave: clave }) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'No se pudo leer el Google Sheet de ' + l.nombre + '. Revise su internet e intente otra vez.' }; });
  }
  function abrir(l, forzar) {
    loc = l; res = null; sessionStorage.setItem('localidad', l.id);
    $('#lugar').textContent = l.nombre; $('#fecha').textContent = '';
    document.querySelectorAll('#localidades button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.id === l.id); });
    if (cache[l.id] && !forzar) { mostrar(cache[l.id]); return Promise.resolve(); }
    $('#contenido').innerHTML = '<section><p>Leyendo los datos de ' + esc(l.nombre) + '…</p></section>';
    return pedir(l, sessionStorage.getItem('clave')).then(function (r) {
      if (loc !== l) return;                       // ya se eligió otra localidad
      if (!r.ok) { $('#contenido').innerHTML = '<section><h2>No se pudieron leer los datos</h2><p>' + esc(r.error) + '</p></section>'; return; }
      cache[l.id] = r.datos; mostrar(r.datos);
    });
  }
  function entrar(clave) {
    var b = $('#entrar'); b.disabled = true; b.textContent = 'Entrando…'; $('#error').textContent = '';
    var primera = LOCS.filter(function (l) { return l.API_URL || (window.DATOS_LOCALES || {})[l.id]; })[0] || LOCS[0];   // la contraseña se comprueba con la primera localidad conectada
    return pedir(primera, clave).then(function (r) {
      b.disabled = false; b.textContent = 'Entrar';
      if (!r.ok) { sessionStorage.removeItem('clave'); $('#error').textContent = r.error || 'No se pudo entrar.'; return; }
      sessionStorage.setItem('clave', clave); cache[primera.id] = r.datos;
      $('#login').hidden = true; $('#app').hidden = false; abrir(loc);
    });
  }

  // ------------------------------------------------------------ pantalla
  function mostrar(datos) {
    res = R.calcular(datos, Object.assign({}, CFG, { AJUSTE_ALTITUD: loc.AJUSTE_ALTITUD || 0 }));
    var g = new Date(datos.generado); $('#fecha').textContent = isNaN(g) ? '' : 'Datos del ' + g.toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
    if (!res.filas.length) {
      $('#contenido').innerHTML = '<section><h2>Todavía no hay entregas para mostrar</h2><p>' +
        (!res.version ? 'El Apps Script de ' + esc(loc.nombre) + ' es una versión anterior y no envía la hoja Alimentos. Publique de nuevo Code.gs como indica el README del dashboard completo (sección B).'
          : !res.hayHoja ? 'No se encontró la hoja Alimentos en el Google Sheet de ' + esc(loc.nombre) + '.'
          : 'No hay entregas de papillas o chocolates anotadas para beneficiarios registrados.') + '</p></section>' + pendientes();
      return;
    }
    $('#contenido').innerHTML = resumen() + centros() + beneficiarios() + pendientes();
    $('#f-centro').addEventListener('change', pintarFilas); $('#f-nombre').addEventListener('input', pintarFilas);
    document.querySelectorAll('[data-centro]').forEach(function (b) {
      b.addEventListener('click', function () { $('#f-centro').value = b.dataset.centro; $('#f-nombre').value = ''; pintarFilas(); $('#beneficiarios').scrollIntoView({ behavior: 'smooth' }); });
    });
    pintarFilas();
  }

  function resumen() {
    var t = res.total, bien = t.salieron + t.mejoraron, gest = res.filas.some(function (f) { return f.gestante; });
    var otros = Object.keys(t.productos).filter(function (p) { return p !== 'Papillas' && p !== 'Chocolates' && t.productos[p]; });
    var extra = res.aparte.filter(function (a) { return a.entregas; }).length;
    return '<section><h2>1. El resultado</h2><div class="numeros">' +
      '<div><b>' + num(t.atendidos) + '</b><strong>' + (gest ? 'personas atendidas' : 'niños y niñas atendidos') + '</strong><p class="suave">Recibieron al menos una entrega</p></div>' +
      '<div><b>' + num(t.papillas + t.chocolates) + '</b><strong>papillas y chocolates entregados</strong><p class="suave">' + cuantos(t.papillas, 'papilla', 'papillas') + ' y ' + cuantos(t.chocolates, 'chocolate', 'chocolates') +
        (otros.length ? '. Además: ' + otros.map(function (p) { return esc(num(t.productos[p]) + ' ' + p.toLowerCase()); }).join(', ') : '') + '</p></div>' +
      (t.evaluados ? '<div><b>' + num(bien) + ' <small>de ' + num(t.evaluados) + '</small></b><strong>mejoraron</strong><p class="suave">' + cuantos(t.salieron, 'salió', 'salieron') + ' de anemia y ' + num(t.mejoraron) + (t.mejoraron === 1 ? ' subió su hemoglobina pero aún tiene anemia' : ' subieron su hemoglobina pero aún tienen anemia') + '</p></div>'
        : '<div><b>—</b><strong>mejoraron</strong><p class="suave">Aún no se puede saber: falta medir la Hb final</p></div>') + '</div>' +
      (t.evaluados ? '<p class="suave" style="margin-top:1rem">Los ' + num(t.evaluados) + ' son quienes empezaron con anemia y ya tienen una hemoglobina (Hb) final.' + (t.falta ? ' A ' + cuantos(t.falta, 'persona le falta', 'personas les falta') + ' medir la Hb.' : '') + '</p>' : '') +
      (extra ? '<p class="aviso">' + (extra === 1 ? 'Hay 1 niño/a más con entregas que no se suma' : 'Hay ' + extra + ' niños/as más con entregas que no se suman') + ' aquí porque falta corregir sus datos. <a href="#pendientes">Ver la lista al final</a>.</p>' : '') + '</section>';
  }

  function centros() {
    var sanos = res.total.sanos > 0, cel = function (n) { return '<td class="num' + (n ? '' : ' cero') + '">' + num(n) + '</td>'; };
    var fila = function (c, total) {
      return '<tr' + (total ? ' class="total"' : '') + '><td>' + (total ? 'Total' : '<button type="button" class="enlace" data-centro="' + esc(c.centro) + '">' + esc(c.centro) + '</button>') + '</td>' +
        cel(c.atendidos) + cel(c.papillas) + cel(c.chocolates) + cel(c.salieron) + cel(c.mejoraron) + cel(c.sinMejora) + (sanos ? cel(c.sanos) : '') + cel(c.falta) + '</tr>';
    };
    var th = function (c, t) { return '<th class="num">' + (c ? punto(c) : '') + t + '</th>'; };
    return '<section><h2>2. Por centro poblado</h2><p class="suave">Cuántos niños y niñas hay en cada situación. Toque un centro poblado para ver sus nombres.</p><div class="tabla"><table><thead><tr><th>Centro poblado</th>' +
      th('', 'Atendidos') + th('', 'Papillas') + th('', 'Chocolates') + th('verde', 'Salieron de anemia') + th('amarillo', 'Mejoraron, aún con anemia') + th('rojo', 'No mejoraron') + (sanos ? th('verde', 'Siguen sin anemia') : '') + th('gris', 'Falta medir Hb') +
      '</tr></thead><tbody>' + res.centros.map(function (c) { return fila(c); }).join('') + fila(res.total, true) + '</tbody></table></div></section>';
  }

  function beneficiarios() {
    return '<section id="beneficiarios"><h2>3. Por beneficiario</h2><ul class="leyenda">' +
      '<li>' + punto('verde') + 'Ya no tiene anemia</li><li>' + punto('amarillo') + 'Mejoró, pero aún tiene anemia</li><li>' + punto('rojo') + 'Con anemia y sin mejora</li><li>' + punto('gris') + 'Falta medir la Hb</li></ul>' +
      '<div class="buscar"><label>Centro poblado<select id="f-centro"><option value="">Todos</option>' + res.centros.map(function (c) { return '<option>' + esc(c.centro) + '</option>'; }).join('') + '</select></label>' +
      '<label>Buscar por nombre o DNI<input id="f-nombre" type="search"></label><p id="cuenta" class="suave" aria-live="polite"></p></div>' +
      '<div class="tabla fichas"><table><thead><tr><th>Beneficiario</th><th>Centro poblado</th><th>Entregas recibidas</th><th class="num">Hb inicial</th><th class="num">Hb final</th><th class="num">Cambio</th><th>Resultado</th></tr></thead><tbody id="filas"></tbody></table></div>' +
      '<p class="suave" style="margin-top:.8rem">Hb es la hemoglobina, en g/dL. La Hb final es la última medida después de la primera entrega (en la hoja Alimentos o en una visita). "Mejoró" quiere decir que subió ' + res.minimo + ' o más. En el resultado también influyen el hierro, la comida y las enfermedades, no solo las papillas y los chocolates.</p></section>';
  }
  function pintarFilas() {
    var c = $('#f-centro').value, q = sinTildes($('#f-nombre').value.trim());
    var l = res.filas.filter(function (f) { return (!c || f.centro === c) && (!q || sinTildes(f.nombre + ' ' + f.alias + ' ' + f.dni).indexOf(q) >= 0); });
    $('#cuenta').textContent = l.length === res.filas.length ? '' : 'Se muestran ' + l.length + ' de ' + res.filas.length;
    $('#filas').innerHTML = l.map(function (f) {
      return '<tr><td>' + esc(f.nombre) + '<small>' + (f.gestante ? 'Gestante · ' : '') + 'DNI ' + esc(f.dni || '—') + '</small></td><td data-t="Centro poblado">' + esc(f.centro) + '</td>' +
        '<td data-t="Entregas"><span>' + (f.entregas <= f.de ? f.entregas + ' de ' + f.de : f.entregas) + '<small>' + esc(productos(f.productos)) + '</small></span></td>' +
        '<td class="num" data-t="Hb inicial">' + hb(f.hbInicial) + '</td><td class="num" data-t="Hb final">' + '<span>' + hb(f.hbFinal) + (f.fechaFinal ? '<small>' + f.fechaFinal.split('-').reverse().join('/') + '</small>' : '') + '</span></td><td class="num" data-t="Cambio">' + (f.cambio > 0 ? '+' : f.cambio < 0 ? '−' : '') + hb(f.cambio === null ? null : Math.abs(f.cambio)) + '</td>' +
        '<td class="estado" data-t="Resultado"><span>' + punto(f.color) + esc(f.texto) + '</span></td></tr>';
    }).join('') || '<tr><td colspan="7">Nadie coincide con la búsqueda.</td></tr>';
  }

  function pendientes() {
    if (!res.aparte.length && !res.sinEntrega.length) return '';
    return '<section id="pendientes"><h2>4. Datos por corregir</h2>' + (res.aparte.length ? '<p>Están en la hoja Alimentos, pero no se suman arriba. Al corregirlos en el Google Sheet aparecerán solos.</p>' +
      '<div class="tabla fichas"><table><thead><tr><th>DNI</th><th>Qué corregir</th><th>Entregas recibidas</th><th class="num">Hb inicial</th><th class="num">Hb final</th></tr></thead><tbody>' + res.aparte.map(function (a) {
        return '<tr><td>' + esc(a.dni || '—') + (a.nombre ? '<small>' + esc(a.nombre) + '</small>' : '') + '</td><td data-t="Qué corregir">' + esc(a.motivo) + '</td><td data-t="Entregas"><span>' + a.entregas + ' de ' + a.de + (a.entregas ? '<small>' + esc(productos(a.productos)) + '</small>' : '') + '</span></td><td class="num" data-t="Hb inicial">' + hb(a.hbInicial) + '</td><td class="num" data-t="Hb final">' + hb(a.hbFinal) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '') +
      (res.sinEntrega.length ? '<p style="margin-top:.8rem"><b>En la hoja Alimentos, sin ninguna entrega anotada (' + res.sinEntrega.length + '):</b> ' + esc(res.sinEntrega.map(function (s) { return s.nombre; }).join(', ')) + '.</p>' : '') + '</section>';
  }

  // ------------------------------------------------------------ inicio
  $('#localidades').innerHTML = LOCS.map(function (l) { return '<button type="button" data-id="' + esc(l.id) + '">' + esc(l.nombre) + '</button>'; }).join('');
  document.querySelectorAll('#localidades button').forEach(function (b) { b.addEventListener('click', function () { abrir(LOCS.filter(function (l) { return l.id === b.dataset.id; })[0]); }); });
  $('#login').addEventListener('submit', function (e) { e.preventDefault(); entrar($('#clave').value); });
  $('#imprimir').addEventListener('click', function () { window.print(); });
  $('#recargar').addEventListener('click', function () { abrir(loc, true); });
  $('#salir').addEventListener('click', function () { sessionStorage.removeItem('clave'); cache = {}; $('#clave').value = ''; $('#app').hidden = true; $('#login').hidden = false; });
  if (sessionStorage.getItem('clave')) entrar(sessionStorage.getItem('clave'));
})();
