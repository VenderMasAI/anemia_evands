/* Resultado de las papillas y los chocolates, por beneficiario y por centro poblado.
   Usa las reglas de ../js/logica.js (corte de anemia NTS 213, cruce por DNI, entregas sin repetir). No cambia nada del dashboard completo. */
(function (raiz) {
  'use strict';
  var L = typeof module !== 'undefined' && module.exports ? require('../js/logica.js') : raiz.Logica;

  // Estados en palabras. color: verde, amarillo, rojo, gris
  var ESTADOS = {
    salio:   { texto: 'Salió de anemia', color: 'verde', orden: 1 },
    mejoro:  { texto: 'Mejoró, aún con anemia', color: 'amarillo', orden: 2 },
    igual:   { texto: 'Sigue igual', color: 'rojo', orden: 3 },
    bajo:    { texto: 'Bajó', color: 'rojo', orden: 4 },
    sano:    { texto: 'Sigue sin anemia', color: 'verde', orden: 5 },
    faltaFin:{ texto: 'Falta Hb final', color: 'gris', orden: 6 },
    faltaIni:{ texto: 'Falta Hb inicial', color: 'gris', orden: 7 }
  };

  function r1(x) { return Math.round(Math.round(x * 1e8) / 1e7) / 10 + 0; }
  function dias(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

  function estadoDe(ini, sevIni, fin, sevFin, minimo) {
    if (ini === null) return 'faltaIni';
    if (fin === null) return 'faltaFin';
    if (sevFin === 'sin') return sevIni === 'sin' ? 'sano' : 'salio';
    var c = r1(fin - ini);
    if (sevIni === 'sin' || c <= -minimo) return 'bajo';     // no tenía anemia y ahora sí, o su Hb cayó
    return c >= minimo ? 'mejoro' : 'igual';
  }

  /** Visitas útiles de una persona: con número, y si el número se repite, la más reciente. */
  function visitasDe(datos, cfg) {
    var rango = cfg.HB_VALIDA || [3, 20], por = {};
    (datos.visitas || []).forEach(function (v) {
      if (!v.n) return;
      var p = por[v.id] = por[v.id] || {};
      if (p[v.n] && (v.fecha || '') < (p[v.n].fecha || '')) return;
      var hb = L.hbDeVisita(v, cfg.FUENTE_HB || 'combinada');
      if (hb === undefined || hb === null || hb < rango[0] || hb > rango[1]) hb = null;
      p[v.n] = { n: v.n, fecha: v.fecha, hb: hb, producto: v.suplementoProducto || null, cantidad: v.suplementoCantidad || 0 };
    });
    Object.keys(por).forEach(function (id) { por[id] = Object.keys(por[id]).map(function (n) { return por[id][n]; }).sort(function (a, b) { return a.n - b.n; }); });
    return por;
  }

  /** Entregas anotadas en Visitas que no están ya en la hoja Alimentos (mismo producto y pocos días de diferencia). */
  function entregasEnVisitas(visitas, alim, max) {
    var usada = {};
    return visitas.filter(function (v) {
      if (!v.producto) return false;
      if (!alim || !v.fecha) return true;
      var mejor = null, dif = max + 1;
      alim.entregas.forEach(function (e, i) {
        if (!e.fecha || usada[i + v.producto] || !e.items.some(function (x) { return x.producto === v.producto; })) return;
        var d = Math.abs(dias(e.fecha, v.fecha)); if (d < dif) { dif = d; mejor = i; }
      });
      if (mejor === null) return true;
      usada[mejor + v.producto] = true; return false;
    });
  }

  function calcular(datos, cfg, hoy) {
    cfg = cfg || {};
    var r = L.analizar(datos, {}, cfg, hoy), A = r.alimentos, ref = r.fechaReferencia, N = datos.entregasPorNino || 3;
    var minimo = cfg.MEJORA_MIN_GDL === undefined ? 0.5 : cfg.MEJORA_MIN_GDL, maxDias = (cfg.ALIMENTOS || {}).DIAS_MISMA_ENTREGA || 15;
    var hoja = {}, bruto = {}, base = {}, vis = visitasDe(datos, cfg);
    A.filas.forEach(function (f) { hoja[f.id] = f; });
    (datos.entregasAlimentos || []).forEach(function (a) { bruto[a.id] = a; });
    (datos.beneficiarios || []).forEach(function (b) { base[b.id] = b; });

    var filas = [], sinEntrega = [];
    r.beneficiarios.forEach(function (p) {
      var f = hoja[p.id], a = f ? bruto[p.id] : null, vs = vis[p.id] || [], extra = entregasEnVisitas(vs, a, maxDias).filter(function (v) { return !v.fecha || v.fecha <= ref; });
      var productos = Object.assign({}, f ? f.porProducto : {}), n = (f ? f.hechas : 0) + extra.length;
      extra.forEach(function (v) { productos[v.producto] = (productos[v.producto] || 0) + v.cantidad; });
      if (!n) { if (f) sinEntrega.push({ dni: p.dni, nombre: p.nombre || p.alias, centro: p.centro }); return; }

      var fechas = (a ? a.entregas.filter(function (e) { return e.items.length && e.fecha && e.fecha <= ref; }) : []).concat(extra).map(function (e) { return e.fecha; }).filter(Boolean).sort(), primera = fechas[0] || null;
      var b = base[p.id], edadM = b.edad === null || b.edad === undefined ? null : /^mes/i.test(b.unidadEdad || '') ? b.edad : b.edad * 12;
      var quien = { tipo: L.clasificar(b), edadMeses: edadM, fechaRegistro: b.fechaRegistro, semanas: b.semanasGestacion };
      var sev = function (v) { return L.severidad(v.hb, L.umbrales(quien, v.fecha, cfg)); };
      var conHb = vs.filter(function (v) { return v.hb !== null && v.fecha && v.fecha <= ref; });
      var ini = f ? f.hbInicial : null, sIni = f ? f.sevInicial : null, fin = f ? f.hbActual : null, sFin = f ? f.sevActual : null, fechaFin = f ? f.fechaActual : null;
      if (f && fin !== null && f.fechaActual && (!primera || f.fechaActual <= primera)) { fin = null; sFin = null; }   // la Hb del día de la 1.ª entrega no muestra un resultado
      if (ini === null && primera) {      // sin Hb inicial en Alimentos: la última de sus visitas hasta el día de la 1.ª entrega
        var antes = conHb.filter(function (v) { return v.fecha <= primera; }).pop();
        if (antes) { ini = antes.hb; sIni = sev(antes); }
      }
      if (!f && primera) { var luego = conHb.filter(function (v) { return v.fecha > primera; }).pop(); if (luego) { fin = luego.hb; sFin = sev(luego); fechaFin = luego.fecha; } }
      var e = estadoDe(ini, sIni, fin, sFin, minimo);
      filas.push({ id: p.id, dni: p.dni, nombre: p.nombre || p.alias, alias: p.alias, centro: p.centro, gestante: quien.tipo === 'gestante', entregas: n, de: N, productos: productos,
        hbInicial: ini, hbFinal: fin, fechaFinal: fin === null ? null : fechaFin, cambio: ini !== null && fin !== null ? r1(fin - ini) : null, teniaAnemia: sIni !== null && sIni !== 'sin', estado: e, texto: ESTADOS[e].texto, color: ESTADOS[e].color });
    });
    filas.sort(function (a, c) { return ESTADOS[a.estado].orden - ESTADOS[c.estado].orden || (c.cambio || 0) - (a.cambio || 0) || a.nombre.localeCompare(c.nombre); });

    // En la hoja Alimentos, pero sin una ficha utilizable en datos_personales: se muestran aparte y no se suman
    var aparte = (datos.entregasAlimentos || []).filter(function (a) { return !hoja[a.id]; }).map(function (a) {
      var hechas = a.entregas.filter(function (e) { return e.items.length && (!e.fecha || e.fecha <= ref); }), pr = {};
      hechas.forEach(function (e) { e.items.forEach(function (i) { pr[i.producto] = (pr[i.producto] || 0) + (i.cantidad || 0); }); });
      return { dni: a.dni || (datos.dniSinRegistro || {})[a.id] || (base[a.id] || {}).dni || null, nombre: base[a.id] ? base[a.id].nombre || base[a.id].alias : null,
        motivo: base[a.id] ? 'Revisar su edad' : 'No está en datos_personales', entregas: hechas.length, de: N, productos: pr, hbInicial: a.hbInicial, hbFinal: a.hbFinal };
    });

    var centros = {};
    filas.forEach(function (f) { (centros[f.centro] = centros[f.centro] || []).push(f); });
    return {
      hayHoja: A.hayHoja, version: A.version, minimo: minimo, porNino: N, filas: filas, aparte: aparte, sinEntrega: sinEntrega, total: sumar('Total', filas),
      centros: Object.keys(centros).map(function (c) { return sumar(c, centros[c]); }).sort(function (a, b) { return b.atendidos - a.atendidos || a.centro.localeCompare(b.centro); })
    };
  }

  function sumar(nombre, l) {
    var n = function (e) { return l.filter(function (f) { return e.indexOf(f.estado) >= 0; }).length; }, prod = {};
    l.forEach(function (f) { Object.keys(f.productos).forEach(function (p) { prod[p] = (prod[p] || 0) + f.productos[p]; }); });
    return { centro: nombre, atendidos: l.length, productos: prod, papillas: prod.Papillas || 0, chocolates: prod.Chocolates || 0,
      salieron: n(['salio']), mejoraron: n(['mejoro']), sinMejora: n(['igual', 'bajo']), sanos: n(['sano']), falta: n(['faltaFin', 'faltaIni']),
      // empezaron con anemia y ya tienen Hb final: solo en ellos se puede saber si mejoraron
      evaluados: l.filter(function (f) { return f.teniaAnemia && f.cambio !== null; }).length };
  }

  var API = { calcular: calcular, estadoDe: estadoDe, ESTADOS: ESTADOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else raiz.Resultado = API;
})(this);
