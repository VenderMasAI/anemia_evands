/* Lógica de indicadores del dashboard de anemia (sin dependencias, probada en Node).
   Entrada: el JSON que devuelve Apps Script (incluye DNI, nombre y dirección desde la versión 3). */
(function (raiz) {
  'use strict';

  var SEVERIDADES = ['sin', 'leve', 'moderada', 'severa'];
  var NOMBRE_SEV = { sin: 'Sin anemia', leve: 'Leve', moderada: 'Moderada', severa: 'Severa' };
  var GRUPOS_EDAD = ['< 6 meses', '6-11 meses', '12-23 meses', '24-35 meses', '36-59 meses'];

  // ------------------------------------------------------------ utilidades
  function prom(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function pct(n, d) { return d ? (100 * n / d) : null; }
  function r1(x) { return x === null || x === undefined || isNaN(x) ? null : Math.round(x * 10) / 10; }
  function diasEntre(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
  function hoyISO() { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function contar(arr, fn) { var n = 0; arr.forEach(function (x) { if (fn(x)) n++; }); return n; }

  // ------------------------------------------------------------ reglas clínicas
  /** niño/a si edad en meses o <= 4 años; gestante si > 10 años; 5-10 años -> revisar */
  function clasificar(b) {
    var u = String(b.unidadEdad || '').toLowerCase();
    if (b.edad === null || b.edad === undefined) return 'revisar';
    if (u.indexOf('mes') === 0) return 'nino';
    if (b.edad <= 4) return 'nino';
    if (b.edad > 10) return 'gestante';
    return 'revisar';
  }

  function edadMeses(b) {
    if (b.edad === null || b.edad === undefined) return null;
    return String(b.unidadEdad || '').toLowerCase().indexOf('mes') === 0 ? b.edad : b.edad * 12;
  }

  function grupoEdad(b) {
    var m = edadMeses(b);
    if (m === null) return null;
    if (m < 6) return GRUPOS_EDAD[0];
    if (m < 12) return GRUPOS_EDAD[1];
    if (m < 24) return GRUPOS_EDAD[2];
    if (m < 36) return GRUPOS_EDAD[3];
    return GRUPOS_EDAD[4];
  }

  /** Cortes de la NTS N.º 213-MINSA/DGIESP-2024 en g/dL, ya ajustados a nivel del mar. Se editan en config.js → CORTES. */
  var CORTES = {
    ninos6a23: { anemia: 10.5, leveDesde: 9.5 }, ninos24a59: { anemia: 11, leveDesde: 10 },
    gestante: { anemia: 11, leveDesde: 10 }, gestante2T: { anemia: 10.5, leveDesde: 10 }, severaBajo: 7
  };
  /** Edad en meses en una fecha: por fecha de nacimiento si la hay (hoja Alimentos); si no, edad del registro + tiempo transcurrido. */
  function edadEn(b, fecha) {
    if (b.fechaNac && fecha) return Math.max(0, Math.floor(diasEntre(b.fechaNac, fecha) / 30.44));
    if (b.edadMeses === null || b.edadMeses === undefined) return null;
    return b.edadMeses + (b.fechaRegistro && fecha ? Math.max(0, Math.floor(diasEntre(b.fechaRegistro, fecha) / 30.44)) : 0);
  }
  /** Umbrales sobre la Hb OBSERVADA (la del Sheet). La norma resta el ajuste por altitud a la Hb; aquí se suma al corte, que es lo mismo. */
  function umbrales(b, fecha, cfg) {
    var K = Object.assign({}, CORTES, (cfg || {}).CORTES || {}), aj = (cfg || {}).AJUSTE_ALTITUD || 0, m = edadEn(b, fecha), g;
    if (b.tipo === 'gestante') g = b.semanas >= 13 && b.semanas <= 28 ? K.gestante2T : K.gestante;
    else g = m !== null && m < 24 ? K.ninos6a23 : K.ninos24a59;
    return { corte: r1(g.anemia + aj), leve: r1(g.leveDesde + aj), severa: r1(K.severaBajo + aj), base: g.anemia, ajuste: aj };
  }
  function severidad(hb, u) {
    if (hb === null || hb === undefined) return null;
    return hb >= u.corte ? 'sin' : hb < u.severa ? 'severa' : hb < u.leve ? 'moderada' : 'leve';
  }
  /** Medición de Hb con su severidad según la edad que tenía ese día. */
  function medir(b, hb, fecha, cfg, extra) {
    var u = umbrales(b, fecha, cfg);
    return Object.assign({ hb: hb, fecha: fecha, sev: severidad(hb, u), corte: u.corte }, extra || {});
  }

  function hbDeVisita(v, fuente) {
    if (fuente === 'inicio') return v.hbInicio;
    if (fuente === 'tamizaje') return v.hbTamizaje;
    return v.hbTamizaje !== null && v.hbTamizaje !== undefined ? v.hbTamizaje : v.hbInicio;
  }

  function aguaSegura(txt) {
    if (!txt) return null;
    var t = txt.toLowerCase();
    return t.indexOf('tratada') >= 0 || t.indexOf('hervida') >= 0 || t.indexOf('clorada') >= 0;
  }

  /** a) todos los días, b) 3 a 5 veces/semana => consumo adecuado */
  function frecAdecuada(txt) { return !!txt && /^\s*[ab]\)/i.test(txt); }
  function frecRespondida(txt) { return !!txt && /^\s*[a-e]\)/i.test(txt); }
  /** Consume al menos un alimento de origen animal rico en hierro >= 3 veces/semana */
  function hierroAdecuado(frec) {
    if (!frec) return null;
    var claves = ['higado', 'bazo', 'sangrecita'];
    var resp = claves.filter(function (k) { return frecRespondida(frec[k]); });
    if (!resp.length) return null;
    return resp.some(function (k) { return frecAdecuada(frec[k]); });
  }

  // ------------------------------------------------------------ preparación
  /** Une beneficiarios con sus visitas. Devuelve estructura base + problemas de calidad. */
  function preparar(datos, cfg) {
    var fuente = cfg.FUENTE_HB || 'combinada';
    var rango = cfg.HB_VALIDA || [3, 20];
    var nombreCcpp = {}, categoriaCcpp = {};
    (datos.ccpp || []).forEach(function (c) { nombreCcpp[c.codigo] = c.nombre; categoriaCcpp[c.codigo] = c.categoria; });
    var nombreAgente = {};
    (datos.agentes || []).forEach(function (a) { nombreAgente[a.id] = a.nombre; });

    var porId = {};
    var revisar = [];
    var bens = (datos.beneficiarios || []).map(function (b) {
      var x = {
        id: b.id, alias: b.alias, dni: b.dni || null, nombre: b.nombre || null, direccion: b.direccion || null, edad: b.edad, unidadEdad: b.unidadEdad, sexo: b.sexo || null,
        semanas: b.semanasGestacion, tipo: clasificar(b), grupoEdad: null,
        ccpp: b.ccpp, ccppNombre: nombreCcpp[b.ccpp] || ('Código ' + (b.ccpp || '?')),
        esCapital: categoriaCcpp[b.ccpp] === 'Capital' || /capital/i.test(nombreCcpp[b.ccpp] || ''),
        edadMeses: edadMeses(b),
        agente: b.agente, agenteNombre: nombreAgente[b.agente] || 'Sin agente',
        fechaRegistro: b.fechaRegistro, visitasTodas: [], sesiones: 0, viviendaBase: null, alimentosBase: null
      };
      x.grupoEdad = x.tipo === 'nino' ? grupoEdad(b) : null;
      x.alim = null; x.fechaNac = null;
      if (x.tipo === 'revisar') revisar.push(fila(x, b.edad === null ? 'Edad vacía' : 'Edad de ' + b.edad + ' ' + (b.unidadEdad || '') + ': ni niño/a (≤4) ni gestante (>10)'));
      if (b.dniSospechoso) revisar.push(fila(x, 'DNI de prueba o inválido (ej. 99999999)'));
      if (b.duplicado) revisar.push(fila(x, 'DNI registrado más de una vez en datos_personales'));
      if (!nombreCcpp[b.ccpp]) revisar.push(fila(x, 'Centro poblado no está en el catálogo'));
      porId[b.id] = x;
      return x;
    });

    // ---------- Hoja Alimentos (antes de las visitas: trae la fecha de nacimiento, que fija el corte de Hb)
    var A = Object.assign({}, ALIMENTOS, cfg.ALIMENTOS || {}), diaDatos = (datos.generado || '').slice(0, 10) || hoyISO();
    var sinRegistro = { ninos: 0, entregas: 0, cantidad: 0 };
    (datos.entregasAlimentos || []).forEach(function (a) {
      var b = porId[a.id], hechas = a.entregas.filter(function (e) { return e.items.length; });
      if (!b) {
        sinRegistro.ninos++; sinRegistro.entregas += hechas.length; sinRegistro.cantidad += sumaItems(hechas);
        revisar.push({ alias: '(sin registro)', dni: (datos.dniSinRegistro || {})[a.id] || null, nombre: null, direccion: null, codigo: a.id, centro: '-', tipo: '-',
          motivo: 'Está en la hoja Alimentos (' + hechas.length + ' entrega' + (hechas.length === 1 ? '' : 's') + ') pero su DNI no está en datos_personales' });
        return;
      }
      var x = Object.assign({}, a);
      ['hbInicial', 'hbFinal'].forEach(function (k) {
        if (x[k] !== null && (x[k] < rango[0] || x[k] > rango[1])) { revisar.push(fila(b, 'Alimentos: Hb fuera de rango (' + x[k] + ')')); x[k] = null; }
      });
      if (x.finalTexto && x.hbFinal === null && a.hbFinal === null) revisar.push(fila(b, 'Alimentos: el resultado final del tamizaje no trae el número de Hb ("' + x.finalTexto + '")'));
      if (a.filas > 1) revisar.push(fila(b, 'Alimentos: el DNI está en ' + a.filas + ' filas (se juntan sus entregas)'));
      a.entregas.forEach(function (e) {
        if (e.fechaTexto) revisar.push(fila(b, 'Alimentos: fecha de la entrega ' + e.n + ' no válida ("' + e.fechaTexto + '")'));
        else if (e.items.length && !e.fecha) revisar.push(fila(b, 'Alimentos: entrega ' + e.n + ' sin fecha'));
        if (e.items.length && e.fecha && e.fecha > diaDatos) revisar.push(fila(b, 'Alimentos: la entrega ' + e.n + ' tiene fecha futura (' + e.fecha + ')'));
        if (e.items.some(function (i) { return i.cantidad === null; })) revisar.push(fila(b, 'Alimentos: entrega ' + e.n + ' sin cantidad'));
      });
      if (a.fechaNac && b.tipo === 'nino') {
        var m = b.fechaRegistro ? Math.floor(diasEntre(a.fechaNac, b.fechaRegistro) / 30.44) : null, enMeses = String(b.unidadEdad || '').toLowerCase().indexOf('mes') === 0;
        var calza = m === null || (enMeses ? Math.abs(m - b.edad) <= 3 : m >= b.edad * 12 - 3 && m < (b.edad + 1) * 12 + 3);
        if (calza) b.fechaNac = a.fechaNac;
        else revisar.push(fila(b, 'La fecha de nacimiento de Alimentos (' + a.fechaNac + ') no coincide con la edad registrada (' + b.edad + ' ' + (b.unidadEdad || '') + ')'));
      }
      if (!b.sexo && a.sexo) b.sexo = /^m/i.test(a.sexo) ? 'Masculino' : /^f/i.test(a.sexo) ? 'Femenino' : a.sexo;
      b.alim = x;
    });

    var huerfanas = {};
    (datos.visitas || []).forEach(function (v) {
      var b = porId[v.id];
      if (!b) { huerfanas[v.id] = (huerfanas[v.id] || 0) + 1; return; }
      if (v.fecha && v.registro && v.fecha > v.registro) revisar.push(fila(b, 'Visita ' + (v.n || '?') + ': fecha de visita (' + v.fecha + ') posterior a la fecha en que se registró (' + v.registro + ')'));
      var hb = hbDeVisita(v, fuente);
      if (hb !== null && hb !== undefined && (hb < rango[0] || hb > rango[1])) {
        revisar.push(fila(b, 'Hb fuera de rango en visita ' + (v.n || '?') + ': ' + hb));
        hb = null;
      }
      hb = hb === undefined ? null : hb;
      var md = medir(b, hb, v.fecha, cfg);
      b.visitasTodas.push({
        n: v.n, fecha: v.fecha, hb: hb, sev: md.sev, corte: md.corte, agente: v.agente,
        agua: aguaSegura(v.agua), aguaTxt: v.agua, viviendaSaludable: v.viviendaSaludable,
        consumeSup: v.consumeSup, supNoMotivo: v.supNoMotivo, hierro: hierroAdecuado(v.frec),
        prodEntregado: v.prodEntregado,
        supProducto: v.suplementoProducto || null, supCantidad: v.suplementoCantidad === undefined ? null : v.suplementoCantidad
      });
    });
    Object.keys(huerfanas).forEach(function (k) {
      revisar.push({ alias: '(sin registro)', dni: (datos.dniSinRegistro || {})[k] || null, nombre: null, direccion: null, codigo: k, centro: '-', tipo: '-', motivo: huerfanas[k] + ' visita(s) de un DNI que no está en datos_personales' });
    });

    bens.forEach(function (b) {
      var n = {};
      b.visitasTodas.forEach(function (v) {
        if (!v.n) { revisar.push(fila(b, 'Visita sin número (vis_prod_entregado_nro)')); return; }
        if (v.n > (cfg.TOTAL_VISITAS || 8)) revisar.push(fila(b, 'Número de visita mayor a ' + (cfg.TOTAL_VISITAS || 8) + ': V' + v.n));
        if (n[v.n]) {
          revisar.push(fila(b, 'Visita ' + v.n + ' registrada más de una vez (se usa la más reciente)'));
          if ((v.fecha || '') < (n[v.n].fecha || '')) return;
        }
        n[v.n] = v;
      });
      b.visitasTodas = Object.keys(n).map(function (k) { return n[k]; }).sort(function (a, c) { return a.n - c.n; });
    });

    bens.forEach(function (b) { if (b.alim) marcarRepetidas(b, A.DIAS_MISMA_ENTREGA); });
    (datos.sesiones || []).forEach(function (s) { if (porId[s.id]) porId[s.id].sesiones++; });
    (datos.viviendas || []).forEach(function (v) { if (porId[v.id]) porId[v.id].viviendaBase = v; });
    (datos.alimentos || []).forEach(function (a) { if (porId[a.id]) porId[a.id].alimentosBase = a; });

    return { beneficiarios: bens, revisar: revisar, sinRegistroAlim: sinRegistro, nombreAgente: nombreAgente, ccpp: datos.ccpp || [], agentes: datos.agentes || [], categoriaCcpp: categoriaCcpp, nombreCcpp: nombreCcpp };
  }

  function sumaItems(entregas, producto) {
    return entregas.reduce(function (s, e) { return s + e.items.reduce(function (t, i) { return t + (!producto || i.producto === producto ? i.cantidad || 0 : 0); }, 0); }, 0);
  }
  /** Una misma entrega puede estar anotada en Visitas y en Alimentos: mismo producto y pocos días de diferencia. Se cuenta solo la de Alimentos. */
  function marcarRepetidas(b, dias) {
    var usada = {};
    b.visitasTodas.forEach(function (v) {
      if (!v.supProducto || !v.fecha) return;
      var mejor = null, dif = dias + 1;
      b.alim.entregas.forEach(function (e, i) {
        if (!e.fecha || usada[i + v.supProducto] || !e.items.some(function (x) { return x.producto === v.supProducto; })) return;
        var d = Math.abs(diasEntre(e.fecha, v.fecha)); if (d < dif) { dif = d; mejor = i; }
      });
      if (mejor !== null) { usada[mejor + v.supProducto] = true; v.supRepetida = true; }
    });
  }

  function fila(b, motivo) {
    return Object.assign(identidad(b), { codigo: b.id, tipo: nombreTipo(b.tipo), motivo: motivo });
  }
  /** Quién es y dónde vive: va en todas las tablas por beneficiario. */
  function identidad(b) { return { dni: b.dni, nombre: b.nombre, alias: b.alias, centro: b.ccppNombre, direccion: b.direccion }; }
  function nombreTipo(t) { return t === 'nino' ? 'Niño/a' : t === 'gestante' ? 'Gestante' : 'Revisar dato'; }

  // ------------------------------------------------------------ filtros
  /** filtros: { ccpp: 'todos'|'capital'|'anexos'|codigo, tipo: 'todos'|'nino'|'gestante', agente: 'todos'|id, beneficiario: 'todos'|id, desde, hasta } */
  function filtrar(base, f, cfg) {
    f = f || {};
    var out = base.beneficiarios.filter(function (b) {
      if (b.tipo === 'revisar') return false;
      if (f.tipo && f.tipo !== 'todos' && b.tipo !== f.tipo) return false;
      if (f.agente && f.agente !== 'todos' && b.agente !== f.agente) return false;
      if (f.beneficiario && f.beneficiario !== 'todos' && b.id !== f.beneficiario) return false;
      if (f.ccpp === 'capital' && !b.esCapital) return false;
      if (f.ccpp === 'anexos' && b.esCapital) return false;
      if (f.ccpp && ['todos', 'capital', 'anexos'].indexOf(f.ccpp) < 0 && b.ccpp !== f.ccpp) return false;
      return true;
    });
    return out.map(function (b) {
      var c = Object.assign({}, b);
      c.visitas = b.visitasTodas.filter(function (v) {
        if (f.desde && (!v.fecha || v.fecha < f.desde)) return false;
        if (f.hasta && (!v.fecha || v.fecha > f.hasta)) return false;
        return true;
      });
      var conHb = mediciones(c, f, cfg);
      c.mediciones = conHb;
      c.primera = conHb[0] || null;
      c.ultima = conHb.length ? conHb[conHb.length - 1] : null;
      c.hbInicial = c.primera ? c.primera.hb : null;
      c.hbActual = c.ultima ? c.ultima.hb : null;
      c.nHb = conHb.length;
      c.sevInicial = c.primera ? c.primera.sev : null;
      c.sevActual = c.ultima ? c.ultima.sev : null;
      c.cambio = c.nHb >= 2 ? c.hbActual - c.hbInicial : null;
      c.ultimaFecha = c.visitas.length ? c.visitas.map(function (v) { return v.fecha || ''; }).sort().pop() : null;
      return c;
    });
  }

  /** Hb de la persona en orden: las de sus visitas y, cuando ya se llenó, el último tamizaje de la hoja Alimentos.
      Mientras ese resultado esté vacío nada cambia. Si con él solo hay una medición, la Hb inicial es la de Alimentos. */
  function mediciones(c, f, cfg) {
    var l = c.visitas.filter(function (v) { return v.hb !== null; }), a = c.alim;
    if (!a || a.hbFinal === null) return l;
    var fe = a.fechaFinal;
    if ((f.desde || f.hasta) && (!fe || (f.desde && fe < f.desde) || (f.hasta && fe > f.hasta))) return l;
    var fechas = a.entregas.map(function (e) { return e.fecha; }).filter(Boolean).sort(), ult = l[l.length - 1];
    var aprox = fe || fechas.concat(c.visitas.map(function (v) { return v.fecha; }).filter(Boolean)).sort().pop() || null;
    if (!(ult && ult.hb === a.hbFinal && (!fe || ult.fecha === fe))) {     // no repetir la misma medición anotada en las dos hojas
      var m = Object.assign(medir(c, a.hbFinal, aprox, cfg, { esFinal: true }), { fecha: fe }), k = l.length;
      while (fe && k > 0 && l[k - 1].fecha > fe) k--;
      l = l.slice(0, k).concat([m], l.slice(k));
    }
    if (l.length < 2 && a.hbInicial !== null) l = [Object.assign(medir(c, a.hbInicial, fechas[0] || aprox, cfg, { esInicialAlim: true }), { fecha: null })].concat(l);
    return l;
  }

  // ------------------------------------------------------------ entregas de alimentos
  var ALIMENTOS = { DIAS_ENTRE_ENTREGAS: 30, TOLERANCIA_DIAS: 7, DIAS_MISMA_ENTREGA: 15 };
  var ESTADOS_ALIM = ['Tamizaje final hecho', 'Falta último tamizaje', 'Al día', 'Toca ahora', 'Atrasada', 'Sin entregas'];
  function textoItems(items) {
    return items.map(function (i) { var p = i.producto.toLowerCase(); return (i.cantidad === null ? '' : r1(i.cantidad) + ' ') + (i.cantidad === 1 ? p.replace(/s$/, '') : p); }).join(' y ');
  }
  /** Situación de las entregas de una persona a la fecha ref. b debe traer su historia completa de visitas. */
  function entregasDe(b, ref, N, cfg) {
    var A = Object.assign({}, ALIMENTOS, cfg.ALIMENTOS || {}), a = b.alim;
    var hechas = a.entregas.filter(function (e) { return e.items.length && (!e.fecha || e.fecha <= ref); });
    var numHechas = {}; hechas.forEach(function (e) { numHechas[e.n] = true; });
    var ultN = hechas.length ? hechas[hechas.length - 1].n : 0, conFecha = hechas.filter(function (e) { return e.fecha; }).map(function (e) { return e.fecha; }).sort();
    var ultFecha = conFecha[conFecha.length - 1] || null;
    var prog = a.entregas.filter(function (e) { return !e.items.length && e.fecha && !numHechas[e.n]; }).sort(function (x, y) { return x.fecha.localeCompare(y.fecha); })[0] || null;
    var o = { hechas: hechas.length, esperadas: N, siguienteN: prog ? prog.n : ultN + 1, ultimaEntrega: ultFecha, cantidad: sumaItems(hechas), proxima: null, diasAtraso: null, porProducto: {} };
    hechas.forEach(function (e) { e.items.forEach(function (i) { o.porProducto[i.producto] = (o.porProducto[i.producto] || 0) + (i.cantidad || 0); }); });
    var finalVale = a.hbFinal !== null && (!a.fechaFinal || a.fechaFinal <= ref);
    if (finalVale) o.estado = 'Tamizaje final hecho';
    else if (hechas.length >= N) { o.estado = 'Falta último tamizaje'; if (ultFecha) { o.proxima = sumarDias(ultFecha, A.DIAS_ENTRE_ENTREGAS); o.diasAtraso = diasEntre(o.proxima, ref); } }
    else {
      o.proxima = prog ? prog.fecha : ultFecha ? sumarDias(ultFecha, A.DIAS_ENTRE_ENTREGAS) : null;
      o.diasAtraso = o.proxima ? diasEntre(o.proxima, ref) : null;
      o.estado = !o.proxima ? (hechas.length ? 'Al día' : 'Sin entregas') : o.diasAtraso > A.TOLERANCIA_DIAS ? 'Atrasada' : o.diasAtraso >= -7 ? 'Toca ahora' : 'Al día';
    }
    // Hb: la inicial es la de la hoja; la actual, solo la del último tamizaje o la de una visita posterior a la primera entrega
    var u1 = umbrales(b, conFecha[0] || ref, cfg), vis = b.visitas.filter(function (v) { return v.hb !== null && v.fecha && conFecha[0] && v.fecha >= conFecha[0]; }).pop() || null;
    o.hbInicial = a.hbInicial; o.sevInicial = severidad(a.hbInicial, u1); o.estadoInicialSheet = a.hbResultado;
    var usaFinal = finalVale && !(a.fechaFinal && vis && vis.fecha > a.fechaFinal);
    o.hbActual = usaFinal ? a.hbFinal : vis ? vis.hb : null;
    o.fechaActual = usaFinal ? a.fechaFinal : vis ? vis.fecha : null;
    o.sevActual = usaFinal ? severidad(a.hbFinal, umbrales(b, a.fechaFinal || ref, cfg)) : vis ? vis.sev : null;
    o.fuenteActual = usaFinal ? 'Último tamizaje' : vis ? 'Visita ' + vis.n : 'Pendiente';
    o.mejora = o.hbActual !== null && o.hbInicial !== null ? r1(o.hbActual - o.hbInicial) : null;
    o.resultado = o.hbActual === null ? 'Pendiente de tamizaje' : o.sevInicial === null ? (o.sevActual === 'sin' ? 'Sin anemia' : 'Con anemia ' + NOMBRE_SEV[o.sevActual].toLowerCase())
      : o.sevActual === 'sin' ? (o.sevInicial === 'sin' ? 'Sin anemia' : 'Sale de anemia') : o.sevInicial === 'sin' ? 'Pasó a anemia' : 'Sigue con anemia';
    o.linea = [];
    for (var n = 1; n <= Math.max(N, a.entregas.length); n++) {
      var e = a.entregas.filter(function (x) { return x.n === n; })[0], h = e && hechas.indexOf(e) >= 0;
      var toca = !h && !finalVale && n === o.siguienteN && o.proxima;
      o.linea.push({ n: n, fecha: h ? e.fecha : e && e.fecha ? e.fecha : toca ? o.proxima : null, hecha: h, texto: h ? textoItems(e.items) : toca && o.estado === 'Atrasada' ? 'Atrasada' : 'Pendiente', atrasada: !!toca && o.estado === 'Atrasada' });
    }
    return o;
  }
  /** Tabla, conteos y totales de la pestaña Alimentos. H: historia completa hasta ref. */
  function analizarAlimentos(H, datos, ref, cfg, sinReg, sinFiltro) {
    var N = datos.entregasPorNino || 3, con = H.filter(function (b) { return b.alim; });
    var orden = { 'Atrasada': 0, 'Toca ahora': 1, 'Falta último tamizaje': 2, 'Sin entregas': 3, 'Al día': 4, 'Tamizaje final hecho': 5 };
    var filas = con.map(function (b) {
      var o = b.entregas, x = Object.assign(identidad(b), o, { id: b.id, agente: b.agenteNombre, estadoInicial: o.sevInicial ? NOMBRE_SEV[o.sevInicial] : null, estadoActual: o.sevActual ? NOMBRE_SEV[o.sevActual] : null,
        avance: o.hechas + ' de ' + N, productos: textoItems(Object.keys(o.porProducto).map(function (p) { return { producto: p, cantidad: o.porProducto[p] }; })) });
      o.linea.forEach(function (l) { x['entrega' + l.n] = l.hecha ? fechaPE(l.fecha) + ' · ' + l.texto : l.fecha ? l.texto + ' (' + fechaPE(l.fecha) + ')' : null; });
      return x;
    }).sort(function (a, c) { return orden[a.estado] - orden[c.estado] || (c.diasAtraso || 0) - (a.diasAtraso || 0) || a.alias.localeCompare(c.alias); });
    var porNumero = []; for (var k = 0; k <= N; k++) porNumero.push({ entregas: k, personas: contar(filas, function (f) { return Math.min(f.hechas, N) === k; }) });
    var prod = {}; filas.forEach(function (f) { Object.keys(f.porProducto).forEach(function (p) { prod[p] = (prod[p] || 0) + f.porProducto[p]; }); });
    var medidos = filas.filter(function (f) { return f.mejora !== null; }), eran = medidos.filter(function (f) { return f.sevInicial !== 'sin'; });
    var distintos = filas.filter(function (f) { return f.estadoInicialSheet && f.estadoInicial && f.estadoInicialSheet.toLowerCase().indexOf(f.estadoInicial.toLowerCase()) < 0; });
    return {
      hayHoja: !!datos.columnasAlimentos, version: (datos.version || 0) >= 5, porNino: N, registrados: H.length, personas: filas.length, filas: filas, porNumero: porNumero,
      porEstado: ESTADOS_ALIM.map(function (e) { return { estado: e, personas: contar(filas, function (f) { return f.estado === e; }) }; }).filter(function (e) { return e.personas; }),
      productos: Object.keys(prod).map(function (p) { return { producto: p, cantidad: prod[p] }; }), entregas: filas.reduce(function (s, f) { return s + f.hechas; }, 0),
      conEntrega: contar(filas, function (f) { return f.hechas > 0; }), completaron: contar(filas, function (f) { return f.hechas >= N; }),
      atrasadas: contar(filas, function (f) { return f.estado === 'Atrasada'; }), tocaAhora: contar(filas, function (f) { return f.estado === 'Toca ahora'; }),
      faltaTamizaje: contar(filas, function (f) { return f.estado === 'Falta último tamizaje'; }), conFinal: contar(filas, function (f) { return f.estado === 'Tamizaje final hecho'; }),
      medidos: medidos.length, mejoraProm: r1(prom(medidos.map(function (f) { return f.mejora; }))), salieron: contar(eran, function (f) { return f.sevActual === 'sin'; }), eranAnemia: eran.length,
      severidadDistinta: distintos.length, sinRegistro: sinFiltro ? sinReg : { ninos: 0, entregas: 0, cantidad: 0 }
    };
  }

  // ------------------------------------------------------------ resultado y motivos por beneficiario
  var RESULTADOS = ['Sale de anemia', 'Sin anemia', 'Sigue con anemia', 'Pasó a anemia', 'Falta 2.ª Hb', 'Sin Hb'];
  function resultadoDe(b) {
    if (!b.nHb) return 'Sin Hb';
    if (b.nHb < 2) return 'Falta 2.ª Hb';
    if (b.sevActual === 'sin') return b.sevInicial === 'sin' ? 'Sin anemia' : 'Sale de anemia';
    return b.sevInicial === 'sin' ? 'Pasó a anemia' : 'Sigue con anemia';
  }

  /** Prácticas del beneficiario: en cuántas de sus visitas con respuesta se cumplió cada una.
      ok = se cumplió en la mitad o más (misma regla de la pestaña Impacto); null = sin respuesta. */
  function practicasDe(b, haySesiones) {
    var p = [['consumeSup', 'suplemento de hierro'], ['hierro', 'alimentos con hierro'], ['agua', 'agua segura'], ['viviendaSaludable', 'vivienda saludable']].map(function (x) {
      var r = b.visitas.filter(function (v) { return v[x[0]] !== null && v[x[0]] !== undefined; });
      var si = contar(r, function (v) { return v[x[0]]; });
      return { nombre: x[1], si: si, n: r.length, ok: r.length ? si * 2 >= r.length : null, texto: r.length ? si + ' de ' + r.length + ' visitas' : 'Sin dato' };
    });
    // si la localidad aún no registra ninguna sesión, no se puede decir que "faltó"
    p.push({ nombre: 'sesión demostrativa', si: b.sesiones, n: haySesiones ? 1 : 0, ok: haySesiones ? b.sesiones > 0 : null,
      texto: !haySesiones ? 'Sin dato' : b.sesiones ? 'Asistió (' + b.sesiones + ')' : 'No asistió' });
    if (b.entregas) {
      var e = b.entregas, deb = e.hechas + (e.estado === 'Atrasada' ? 1 : 0);
      p.push({ nombre: 'alimentos entregados', si: e.hechas, n: deb, ok: deb ? e.hechas * 2 >= deb : null, texto: e.hechas + ' de ' + e.esperadas + ' entregas' });
    }
    return p;
  }

  function signo(x) { return (x > 0 ? '+' : '') + r1(x); }
  function lista(p) { return p.map(function (x) { return x.nombre + (x.nombre === 'sesión demostrativa' ? '' : ' (' + x.si + '/' + x.n + ')'); }).join(', '); }

  /** Resultado, motivo corto y frase de un beneficiario. Describe lo registrado; no prueba causa. */
  function explicar(b, haySesiones, TOT, MEJ) {
    var res = resultadoDe(b), p = practicasDe(b, haySesiones);
    var favor = p.filter(function (x) { return x.ok === true; }), falta = p.filter(function (x) { return x.ok === false; });
    var tFavor = favor.length ? 'A favor: ' + lista(favor) + '.' : '';
    var tFalta = falta.length ? 'Faltó: ' + lista(falta) + '.' : '';
    var tReforzar = tFalta.replace('Faltó', 'Por reforzar'), tCumplio = tFavor.replace('A favor', 'Sí cumplió');
    var pequeno = b.nHb >= 2 && b.cambio < MEJ ? 'El cambio es pequeño: conviene confirmarlo con otra medición.' : '';
    var motivos = {};
    b.visitas.forEach(function (v) { if (v.consumeSup === false && v.supNoMotivo) { var m = v.supNoMotivo.replace(/^\s*[a-z]\)\s*/i, '').replace(/\.\s*$/, ''); motivos[m] = (motivos[m] || 0) + 1; } });
    var motivo = Object.keys(motivos).sort(function (a, c) { return motivos[c] - motivos[a]; })[0] || null;
    var tMotivo = motivo && p[0].ok === false ? 'No tomó el suplemento: "' + motivo + '".' : '';
    var pocas = b.visitas.length * 2 < TOT ? 'Solo tiene ' + b.visitas.length + ' de ' + TOT + ' visitas.' : '';
    var todoBien = !falta.length && favor.length ? 'Conviene que el puesto de salud evalúe otras causas.' : '';
    var hb = b.nHb >= 2 ? 'su Hb pasó de ' + r1(b.hbInicial) + ' a ' + r1(b.hbActual) + ' g/dL (' + signo(b.cambio) + ')' : '';
    var ini, partes;
    if (res === 'Sin Hb') {
      var hA = b.entregas && b.entregas.hbInicial !== null ? b.entregas : null;
      ini = hA ? 'Aún no tiene Hb en sus visitas. En la hoja Alimentos empezó con ' + r1(hA.hbInicial) + ' g/dL (' + (hA.sevInicial === 'sin' ? 'sin anemia' : 'anemia ' + NOMBRE_SEV[hA.sevInicial].toLowerCase()) + '); falta el siguiente tamizaje para saber si mejora.' : 'Aún no tiene hemoglobina medida.'; partes = [tReforzar]; }
    else if (res === 'Falta 2.ª Hb') { ini = (b.sevActual === 'sin' ? 'Sin anemia' : 'Con anemia ' + NOMBRE_SEV[b.sevActual].toLowerCase()) + ' en su única medición (' + r1(b.hbActual) + ' g/dL). Falta otra para saber si mejora.'; partes = [tReforzar]; }
    else if (res === 'Sale de anemia') { ini = 'Salió de anemia: ' + hb + '.'; partes = [tFavor || 'No hay prácticas registradas que lo expliquen.', tReforzar, pequeno]; }
    else if (res === 'Sin anemia') { ini = 'Se mantiene sin anemia: ' + hb + '.'; partes = [tFavor, tReforzar]; }
    else if (res === 'Pasó a anemia') { ini = 'Empezó sin anemia y ahora la tiene: ' + hb + '.'; partes = [tFalta, tMotivo, tCumplio, pocas, todoBien]; }
    else if (b.cambio >= MEJ) { ini = 'Mejora, pero sigue con anemia: ' + hb + '.'; partes = [tFavor, tFalta, tMotivo, pocas]; }
    else { ini = 'Sigue con anemia y no mejora: ' + hb + '.'; partes = [tFalta, tMotivo, tCumplio, pocas, todoBien]; }
    partes = partes.filter(Boolean);
    return { resultado: res, titular: ini, motivo: partes.join(' ') || '—', frase: [ini].concat(partes).join(' '), practicas: p };
  }

  /** Más visitas primero; si empatan, la última visita más reciente; luego alias. */
  function porVisitas(a, c) {
    return c.visitas.length - a.visitas.length || (c.ultimaFecha || '').localeCompare(a.ultimaFecha || '') || a.alias.localeCompare(c.alias);
  }
  /** Opciones del filtro Beneficiario: solo alias y visitas. Si el alias se repite se agrega el centro (y el código si aún se repite). */
  function opcionesBeneficiario(B, TOT) {
    var rep = {}, rep2 = {};
    var k1 = function (b) { return b.alias.toLowerCase(); }, k2 = function (b) { return k1(b) + '|' + b.ccppNombre; };
    B.forEach(function (b) { rep[k1(b)] = (rep[k1(b)] || 0) + 1; rep2[k2(b)] = (rep2[k2(b)] || 0) + 1; });
    return B.slice().sort(porVisitas).map(function (b) {
      return { valor: b.id, texto: b.alias + ' · ' + b.visitas.length + '/' + TOT + (rep[k1(b)] > 1 ? ' · ' + b.ccppNombre : '') + (rep2[k2(b)] > 1 ? ' · ' + b.id.slice(0, 4) : '') };
    });
  }

  // ------------------------------------------------------------ indicadores
  function analizar(datos, filtros, cfg, hoy) {
    cfg = cfg || {};
    var TOT = cfg.TOTAL_VISITAS || 8;
    var MEJ = cfg.MEJORA_MIN_GDL === undefined ? 0.5 : cfg.MEJORA_MIN_GDL;
    var base = preparar(datos, cfg);
    var B = filtrar(base, filtros, cfg);
    var haySesiones = (datos.sesiones || []).length > 0;
    var ref = (filtros && filtros.hasta) || hoy || hoyISO();
    // El estado de cada persona usa su historia completa hasta la fecha final: "Visitas desde" no debe borrar una Hb ni una entrega anterior.
    var H = filtrar(base, Object.assign({}, filtros, { desde: null }), cfg), entr = {};
    H.forEach(function (b) { b.entregas = b.alim ? entregasDe(b, ref, datos.entregasPorNino || 3, cfg) : null; entr[b.id] = b.entregas; });
    B.forEach(function (b) { b.entregas = entr[b.id]; });
    var sinFiltro = !filtros || ['beneficiario', 'ccpp', 'tipo', 'agente'].every(function (k) { return !filtros[k] || filtros[k] === 'todos'; });
    var alim = analizarAlimentos(H, datos, ref, cfg, base.sinRegistroAlim, sinFiltro);
    B.forEach(function (b) { b.exp = explicar(b, haySesiones, TOT, MEJ); });
    var elegido = filtros && filtros.beneficiario && filtros.beneficiario !== 'todos' ? filtros.beneficiario : null;
    var revisarF = elegido ? base.revisar.filter(function (r) { return r.codigo === elegido; }) : base.revisar;
    var conBenef = {};
    base.beneficiarios.forEach(function (b) { if (b.tipo !== 'revisar' && b.ccpp) conBenef[b.ccpp] = (conBenef[b.ccpp] || 0) + 1; });

    // ---------- Resumen
    var conVisita = B.filter(function (b) { return b.visitas.length > 0; });
    var nVisitas = B.reduce(function (s, b) { return s + b.visitas.length; }, 0);
    var distVisitas = [];
    for (var k = 0; k <= TOT; k++) distVisitas.push({ visitas: k, beneficiarios: contar(B, function (b) { return Math.min(b.visitas.length, TOT) === k; }) });
    var conHbAct = B.filter(function (b) { return b.hbActual !== null; });
    var porCentro = agrupar(B, function (b) { return b.ccppNombre; }).map(function (g) {
      var vis = g.items.reduce(function (s, b) { return s + b.visitas.length; }, 0);
      var hb = g.items.filter(function (b) { return b.hbActual !== null; });
      return {
        centro: g.clave, registrados: g.items.length,
        conVisita: contar(g.items, function (b) { return b.visitas.length > 0; }),
        visitas: vis, avancePct: r1(pct(vis, g.items.length * TOT)),
        completaron8: contar(g.items, function (b) { return b.visitas.length >= TOT; }),
        anemiaActualPct: r1(pct(contar(hb, function (b) { return b.sevActual !== 'sin'; }), hb.length))
      };
    });
    var resumen = {
      registrados: B.length,
      ninos: contar(B, function (b) { return b.tipo === 'nino'; }),
      gestantes: contar(B, function (b) { return b.tipo === 'gestante'; }),
      porRevisar: revisarF.length,
      conVisita: conVisita.length,
      coberturaPct: r1(pct(conVisita.length, B.length)),
      visitas: nVisitas, visitasEsperadas: B.length * TOT,
      avancePct: r1(pct(nVisitas, B.length * TOT)),
      completaron8: contar(B, function (b) { return b.visitas.length >= TOT; }),
      anemiaActualPct: r1(pct(contar(conHbAct, function (b) { return b.sevActual !== 'sin'; }), conHbAct.length)),
      conHbActual: conHbAct.length,
      sinHb: B.length - conHbAct.length,
      distVisitas: distVisitas, porCentro: porCentro
    };

    // ---------- Resultados
    var dos = B.filter(function (b) { return b.nHb >= 2; });
    var anemIni = dos.filter(function (b) { return b.sevInicial !== 'sin'; });
    var conIni = B.filter(function (b) { return b.hbInicial !== null; });
    var sevComp = ['inicial', 'actual'].map(function (m) {
      var arr = m === 'inicial' ? conIni : conHbAct;
      var o = { momento: m === 'inicial' ? 'Hb inicial' : 'Hb actual', n: arr.length };
      SEVERIDADES.forEach(function (s) {
        var c = contar(arr, function (b) { return (m === 'inicial' ? b.sevInicial : b.sevActual) === s; });
        o[s] = c; o[s + 'Pct'] = r1(pct(c, arr.length));
      });
      return o;
    });
    var resultados = {
      conDosHb: dos.length,
      hbInicialProm: r1(prom(conIni.map(function (b) { return b.hbInicial; }))),
      hbActualProm: r1(prom(conHbAct.map(function (b) { return b.hbActual; }))),
      cambioProm: r1(prom(dos.map(function (b) { return b.cambio; }))),
      anemiaInicialPct: r1(pct(contar(conIni, function (b) { return b.sevInicial !== 'sin'; }), conIni.length)),
      anemiaActualPct: resumen.anemiaActualPct,
      conAnemiaInicial: anemIni.length,
      salieron: contar(anemIni, function (b) { return b.sevActual === 'sin'; }),
      salenPct: r1(pct(contar(anemIni, function (b) { return b.sevActual === 'sin'; }), anemIni.length)),
      mejoraron: contar(dos, function (b) { return b.cambio >= MEJ; }),
      mejoraPct: r1(pct(contar(dos, function (b) { return b.cambio >= MEJ; }), dos.length)),
      severidad: sevComp,
      tabla: B.filter(function (b) { return b.nHb > 0; }).map(function (b) {
        return Object.assign(identidad(b), {
          tipo: nombreTipo(b.tipo), visitas: b.visitas.length,
          hbInicial: b.hbInicial, hbActual: b.hbActual, cambio: r1(b.cambio),
          estadoInicial: NOMBRE_SEV[b.sevInicial], estadoActual: NOMBRE_SEV[b.sevActual],
          resultado: b.nHb < 2 ? 'Solo 1 medición' : (b.sevInicial === 'sin' && b.sevActual === 'sin') ? 'Se mantiene sin anemia' : (b.sevInicial !== 'sin' && b.sevActual === 'sin') ? 'Salió de anemia'
            : b.cambio >= MEJ ? 'Mejoró' : b.cambio < 0 ? 'Bajó' : 'Sin mejora'
        });
      }),
      porEdad: anemiaPor(conHbAct, function (b) { return b.grupoEdad; }, GRUPOS_EDAD),
      porSexo: anemiaPor(conHbAct, function (b) { return b.sexo; }),
      porCentro: anemiaPor(conHbAct, function (b) { return b.ccppNombre; }),
      sexoDisponible: B.some(function (b) { return !!b.sexo; })
    };

    // ---------- Evolución
    var evolucion = [];
    for (var n = 1; n <= TOT; n++) {
      var hbs = [];
      B.forEach(function (b) { b.visitas.forEach(function (v) { if (v.n === n && v.hb !== null) hbs.push({ hb: v.hb, sev: v.sev, corte: v.corte }); }); });
      var e = { visita: 'V' + n, n: hbs.length, hbProm: r1(prom(hbs.map(function (x) { return x.hb; }))) };
      SEVERIDADES.forEach(function (s) { var c = contar(hbs, function (x) { return x.sev === s; }); e[s] = c; e[s + 'Pct'] = r1(pct(c, hbs.length)); });
      e.anemiaPct = hbs.length ? r1(100 - e.sinPct) : null;
      evolucion.push(e);
    }
    // Línea del gráfico: el corte que corresponde a más mediciones (cambia con la edad)
    var nCorte = {}; B.forEach(function (b) { b.visitas.forEach(function (v) { if (v.hb !== null) nCorte[v.corte] = (nCorte[v.corte] || 0) + 1; }); });
    var cortesUsados = Object.keys(nCorte).sort(function (a, c) { return nCorte[c] - nCorte[a]; }).map(Number);
    var corteGrupo = cortesUsados[0] || r1(CORTES.ninos6a23.anemia + (cfg.AJUSTE_ALTITUD || 0));
    var individuales = B.filter(function (b) { return b.nHb > 0; }).map(function (b) {
      var serie = [], sevs = [], etq = [];
      for (var i = 1; i <= TOT; i++) { var v = b.visitas.filter(function (x) { return x.n === i; })[0]; serie.push(v ? v.hb : null); sevs.push(v ? v.sev : null); etq.push('V' + i); }
      b.mediciones.forEach(function (m) {
        if (m.esInicialAlim) { serie.unshift(m.hb); sevs.unshift(m.sev); etq.unshift('Inicial'); }
        if (m.esFinal) { serie.push(m.hb); sevs.push(m.sev); etq.push('Último tamizaje'); }
      });
      return { id: b.id, etiqueta: b.alias + ' · ' + b.ccppNombre + ' · ' + b.id.slice(0, 4), corte: b.ultima.corte, serie: serie, severidades: sevs, etiquetas: etq };
    }).sort(function (a, c) { return a.etiqueta.localeCompare(c.etiqueta); });

    // ---------- Impacto
    var conV = B.filter(function (b) { return b.visitas.length > 0; });
    function primeraUltima(campo) {
      var ini = [], fin = [];
      conV.forEach(function (b) {
        var vals = b.visitas.filter(function (v) { return v[campo] !== null && v[campo] !== undefined; });
        if (!vals.length) return;
        ini.push(vals[0][campo]); fin.push(vals[vals.length - 1][campo]);
      });
      return { n: ini.length, inicioPct: r1(pct(contar(ini, Boolean), ini.length)), ultimaPct: r1(pct(contar(fin, Boolean), fin.length)) };
    }
    var vivBase = conV.filter(function (b) { return b.viviendaBase && b.viviendaBase.viviendaSaludable !== null; });
    var vivComp = vivBase.map(function (b) {
      var u = b.visitas.filter(function (v) { return v.viviendaSaludable !== null; }).pop();
      return { base: b.viviendaBase.viviendaSaludable, ultima: u ? u.viviendaSaludable : null };
    }).filter(function (x) { return x.ultima !== null; });
    var indicadores = [
      Object.assign({ indicador: 'Agua segura (tratada o hervida)' }, primeraUltima('agua')),
      { indicador: 'Vivienda saludable (ficha de vivienda vs última visita)', n: vivComp.length,
        inicioPct: r1(pct(contar(vivComp, function (x) { return x.base; }), vivComp.length)),
        ultimaPct: r1(pct(contar(vivComp, function (x) { return x.ultima; }), vivComp.length)) },
      Object.assign({ indicador: 'Consume suplemento de hierro' }, primeraUltima('consumeSup')),
      Object.assign({ indicador: 'Hígado, bazo o sangrecita ≥ 3 veces/semana' }, primeraUltima('hierro'))
    ];
    function factor(nombre, fn) {
      return [true, false].map(function (val) {
        var g = dos.filter(function (b) { return fn(b) === val; });
        var an = g.filter(function (b) { return b.sevInicial !== 'sin'; });
        return {
          factor: nombre, grupo: val ? 'Sí' : 'No', n: g.length,
          hbInicial: r1(prom(g.map(function (b) { return b.hbInicial; }))),
          hbActual: r1(prom(g.map(function (b) { return b.hbActual; }))),
          cambioProm: r1(prom(g.map(function (b) { return b.cambio; }))),
          salenPct: r1(pct(contar(an, function (b) { return b.sevActual === 'sin'; }), an.length))
        };
      });
    }
    function mayoria(campo) {
      return function (b) {
        var vals = b.visitas.filter(function (v) { return v[campo] !== null && v[campo] !== undefined; });
        if (!vals.length) return null;
        return contar(vals, function (v) { return v[campo]; }) * 2 >= vals.length;
      };
    }
    var factores = [].concat(
      factor('Agua segura (mayoría de visitas)', mayoria('agua')),
      factor('Vivienda saludable (mayoría de visitas)', mayoria('viviendaSaludable')),
      factor('Consume suplemento (mayoría de visitas)', mayoria('consumeSup')),
      factor('Alimentos con hierro ≥ 3/sem (mayoría)', mayoria('hierro')),
      factor('Asistió a sesión demostrativa', function (b) { return b.sesiones > 0; })
    );
    var supResp = [], motivos = {};
    conV.forEach(function (b) { b.visitas.forEach(function (v) {
      if (v.consumeSup !== null && v.consumeSup !== undefined) supResp.push(v.consumeSup);
      if (v.consumeSup === false) { var m = v.supNoMotivo || 'Sin motivo registrado'; motivos[m] = (motivos[m] || 0) + 1; }
    }); });
    var adherencia = conV.map(function (b) {
      var r = b.visitas.filter(function (v) { return v.consumeSup !== null && v.consumeSup !== undefined; });
      return r.length ? contar(r, function (v) { return v.consumeSup; }) / r.length : null;
    }).filter(function (x) { return x !== null; });
    var impacto = {
      indicadores: indicadores, factores: factores,
      adherenciaVisitasPct: r1(pct(contar(supResp, Boolean), supResp.length)),
      adherenciaAlta: contar(adherencia, function (x) { return x >= 0.75; }),
      adherenciaN: adherencia.length,
      adherenciaAltaPct: r1(pct(contar(adherencia, function (x) { return x >= 0.75; }), adherencia.length)),
      motivosNoConsumo: Object.keys(motivos).map(function (m) { return { motivo: m, visitas: motivos[m] }; }).sort(function (a, c) { return c.visitas - a.visitas; }),
      sesionesTotal: (datos.sesiones || []).length,
      conSesion: contar(B, function (b) { return b.sesiones > 0; }),
      conSesionPct: r1(pct(contar(B, function (b) { return b.sesiones > 0; }), B.length))
    };

    // ---------- Agentes y alertas
    var DIAS = cfg.DIAS_SIN_VISITA || 30;
    var alertas = [];
    B.forEach(function (b) {
      if (b.visitas.length < TOT) {
        var desde = b.ultimaFecha || b.fechaRegistro;
        var d = desde ? diasEntre(desde, ref) : null;
        if (d === null || d > DIAS) alertas.push(Object.assign(identidad(b), { id: b.id, tipo: 'Sin visita reciente', agente: b.agenteNombre,
          detalle: b.visitas.length ? d + ' días desde la visita ' + b.visitas[b.visitas.length - 1].n : 'Sin visitas (' + (d === null ? '?' : d) + ' días desde el registro)', prioridad: 2 }));
      }
      if (b.sevActual === 'severa') alertas.push(Object.assign(identidad(b), { id: b.id, tipo: 'Anemia severa', agente: b.agenteNombre, detalle: 'Última Hb ' + b.hbActual + ' g/dL', prioridad: 1 }));
      if (b.nHb >= 2 && b.sevActual !== 'sin' && b.cambio < MEJ) alertas.push(Object.assign(identidad(b), { id: b.id, tipo: 'Hb sin mejora', agente: b.agenteNombre,
        detalle: 'De ' + b.hbInicial + ' a ' + b.hbActual + ' g/dL (' + (b.cambio >= 0 ? '+' : '') + r1(b.cambio) + ') en ' + b.nHb + ' mediciones', prioridad: 1 }));
    });
    alertas.sort(function (a, c) { return a.prioridad - c.prioridad || a.tipo.localeCompare(c.tipo) || a.alias.localeCompare(c.alias); });
    alertas.forEach(function (a) { delete a.prioridad; });

    var visAgente = {};
    B.forEach(function (b) { b.visitas.forEach(function (v) { var k = v.agente || b.agente; visAgente[k] = (visAgente[k] || 0) + 1; }); });
    var agentes = agrupar(B, function (b) { return b.agente || 'sin'; }).map(function (g) {
      var atras = contar(alertas, function (a) { return a.tipo === 'Sin visita reciente' && g.items.some(function (b) { return b.id === a.id; }); });
      var vis = g.items.reduce(function (s, b) { return s + b.visitas.length; }, 0);
      var ult = g.items.map(function (b) { return b.ultimaFecha || ''; }).sort().pop() || null;
      return {
        agente: base.nombreAgente[g.clave] || 'Sin agente', beneficiarios: g.items.length,
        visitasRegistradas: visAgente[g.clave] || 0, visitasDeSusBeneficiarios: vis,
        promedioVisitas: r1(vis / g.items.length), completaron8: contar(g.items, function (b) { return b.visitas.length >= TOT; }),
        atrasados: atras, atrasadosPct: r1(pct(atras, g.items.length)), ultimaVisita: ult
      };
    });
    var meses = {};
    B.forEach(function (b) { b.visitas.forEach(function (v) { if (v.fecha) { var m = v.fecha.slice(0, 7); meses[m] = (meses[m] || 0) + 1; } }); });
    var visitasPorMes = Object.keys(meses).sort().map(function (m) { return { mes: m, visitas: meses[m] }; });

    // ---------- Beneficiarios por localidad (centro poblado / anexo)
    resumen.porLocalidad = agrupar(B, function (b) { return b.ccppNombre; }).map(function (g) {
      var ni = contar(g.items, function (b) { return b.tipo === 'nino'; });
      return { centro: g.clave, ninos: ni, gestantes: g.items.length - ni, total: g.items.length };
    }).sort(function (a, c) { return c.total - a.total || a.centro.localeCompare(c.centro); });
    resumen.localidades = resumen.porLocalidad.length;

    // ---------- Semáforo frente a metas (Plan Nacional de reducción de anemia 2017-2021)
    var M = Object.assign({}, METAS, cfg.METAS || {});
    var ninos635 = conHbAct.filter(function (b) { return b.tipo === 'nino' && b.edadMeses !== null && b.edadMeses >= 6 && b.edadMeses < 36; });
    var gestHb = conHbAct.filter(function (b) { return b.tipo === 'gestante'; });
    var ninosHb = conHbAct.filter(function (b) { return b.tipo === 'nino'; });
    function anemPct(arr) { return r1(pct(contar(arr, function (b) { return b.sevActual !== 'sin'; }), arr.length)); }
    var semaforo = [
      indicadorMeta('Anemia en niños/as de 6 a 35 meses', anemPct(ninos635), ninos635.length, M.anemiaNinos, 'menor'),
      indicadorMeta('Anemia en gestantes', anemPct(gestHb), gestHb.length, M.anemiaGestantes, 'menor'),
      indicadorMeta('Cobertura (≥ 1 visita)', resumen.coberturaPct, B.length, M.cobertura, 'mayor'),
      indicadorMeta('Avance de visitas', resumen.avancePct, B.length, M.avanceVisitas, 'mayor')
    ];
    resumen.anemiaNinosPct = anemPct(ninosHb);
    resumen.anemiaGestantesPct = anemPct(gestHb);

    // ---------- Suplementos entregados (columnas suplementos_entregados y suplementos_cantidad de Visitas)
    var GRUPOS_SUP = [
      { uno: 'niño/a menor de 1 año', varios: 'niños/as menores de 1 año', fn: function (b) { return b.tipo === 'nino' && b.edadMeses !== null && b.edadMeses < 12; } },
      { uno: 'niño/a de 1 año a más', varios: 'niños/as de 1 año a más', fn: function (b) { return b.tipo === 'nino' && (b.edadMeses === null || b.edadMeses >= 12); } },
      { uno: 'gestante', varios: 'gestantes', fn: function (b) { return b.tipo === 'gestante'; } }
    ];
    var productos = ['Papillas', 'Chocolates'];
    // Entregas del periodo: hoja Alimentos + columnas de Visitas, sin contar dos veces la misma entrega
    var deAlimentos = 0, repetidas = 0, enPeriodo = function (fe) { var F = filtros || {}; return !(F.desde && (!fe || fe < F.desde)) && !(fe ? fe > ref : F.hasta); };
    B.forEach(function (b) {
      b.sup = [];
      if (b.alim) b.alim.entregas.forEach(function (e) {
        if (!e.items.length || !enPeriodo(e.fecha)) return;
        deAlimentos++; e.items.forEach(function (i) { b.sup.push({ producto: i.producto, cantidad: i.cantidad }); });
      });
      b.visitas.forEach(function (v) {
        if (!v.supProducto) return;
        if (v.supRepetida) repetidas++; else b.sup.push({ producto: v.supProducto, cantidad: v.supCantidad, visita: true });
      });
      b.sup.forEach(function (x) { if (productos.indexOf(x.producto) < 0) productos.push(x.producto); });
    });
    var supFilas = [], supTotales = [], visitasConSup = 0, visitasSinCantidad = 0, conAlguno = {};
    B.forEach(function (b) { b.sup.forEach(function (x) {
      if (x.visita) visitasConSup++;
      conAlguno[b.id] = true;
      if (x.cantidad === null || x.cantidad === undefined) visitasSinCantidad++;
    }); });
    productos.forEach(function (prod) {
      var singular = prod.toLowerCase().replace(/s$/, '');
      var totBen = 0, totCant = 0;
      GRUPOS_SUP.forEach(function (g) {
        var ben = 0, cant = 0;
        B.filter(g.fn).forEach(function (b) {
          var vs = b.sup.filter(function (v) { return v.producto === prod; });
          if (!vs.length) return;
          ben++; cant += vs.reduce(function (s, v) { return s + (v.cantidad || 0); }, 0);
        });
        totBen += ben; totCant += cant;
        supFilas.push({ descripcion: ben + ' ' + (ben === 1 ? g.uno : g.varios) + ' que ' + (ben === 1 ? 'consume ' : 'consumen ') + singular,
          beneficiarios: ben, cantidad: cant, producto: prod });
      });
      supTotales.push({ producto: prod, beneficiarios: totBen, cantidad: totCant });
    });
    var suplementos = {
      columnas: !!datos.columnasSuplementos, hojaAlimentos: !!datos.columnasAlimentos, deAlimentos: deAlimentos, repetidas: repetidas, filas: supFilas, totales: supTotales,
      visitasConSuplemento: visitasConSup, visitasSinCantidad: visitasSinCantidad, beneficiarios: Object.keys(conAlguno).length,
      cantidadTotal: supTotales.reduce(function (s, x) { return s + x.cantidad; }, 0)
    };

    // ---------- Ranking de beneficiarios por número de visitas
    var ranking = B.slice().sort(porVisitas).map(function (b, i) {
      return Object.assign(identidad(b), {
        id: b.id, puesto: i + 1, resultado: b.exp.resultado, motivo: b.exp.motivo, tipo: nombreTipo(b.tipo),
        edad: b.edad === null || b.edad === undefined ? null : b.edad + ' ' + (b.edad === 1 ? String(b.unidadEdad || '').toLowerCase().replace('años', 'año').replace('meses', 'mes') : String(b.unidadEdad || '').toLowerCase()),
        agente: b.agenteNombre, visitas: b.visitas.length, avancePct: r1(pct(Math.min(b.visitas.length, TOT), TOT)),
        ultimaVisita: b.ultimaFecha || null, nHb: b.nHb, hbInicial: b.hbInicial, hbActual: b.hbActual,
        estadoActual: b.sevActual ? NOMBRE_SEV[b.sevActual] : 'Sin Hb'
      });
    });
    var porResultado = RESULTADOS.map(function (r) { return { resultado: r, beneficiarios: contar(B, function (b) { return b.exp.resultado === r; }) }; });

    // ---------- Ficha (solo con un beneficiario elegido)
    var ficha = null;
    if (elegido && B[0]) {
      var x = B[0];
      ficha = Object.assign({}, ranking[0], {
        titular: x.exp.titular, frase: x.exp.frase, practicas: x.exp.practicas, cambio: r1(x.cambio), corte: x.ultima ? x.ultima.corte : umbrales(x, ref, cfg).corte, ajuste: cfg.AJUSTE_ALTITUD || 0,
        alertas: alertas.filter(function (a) { return a.id === x.id && a.tipo !== 'Hb sin mejora'; })   // eso ya lo dice la frase
          .map(function (a) { return a.tipo + ': ' + a.detalle; }),
        serie: individuales[0] ? individuales[0].serie : [], severidades: individuales[0] ? individuales[0].severidades : [], etiquetas: individuales[0] ? individuales[0].etiquetas : [],
        alimentos: alim.filas[0] || null, hojaAlimentos: alim.hayHoja,
        detalle: x.visitas.map(function (v) {
          var sn = function (q) { return q === null || q === undefined ? null : q ? 'Sí' : 'No'; };
          return { visita: 'V' + v.n, fecha: v.fecha, hb: v.hb, estado: v.hb === null ? null : NOMBRE_SEV[v.sev],
            suplemento: sn(v.consumeSup), hierro: sn(v.hierro), agua: sn(v.agua), vivienda: sn(v.viviendaSaludable) };
        })
      });
    }

    // ---------- Tablero Seguimiento y resumen de 4 números
    var seguimiento = seguir(B, H, cfg, ref, TOT, MEJ, DIAS, M);
    seguimiento.ignoraDesde = !!(filtros && filtros.desde);
    var cuatro = [
      Object.assign(indicadorMeta('Cobertura', resumen.coberturaPct, B.length, M.cobertura, 'mayor'), { casos: conVisita.length, de: 'registrados con al menos 1 visita' }),
      Object.assign(indicadorMeta('Con anemia hoy', resumen.anemiaActualPct, conHbAct.length, M.anemiaNinos, 'menor'), { casos: contar(conHbAct, function (b) { return b.sevActual !== 'sin'; }), de: 'personas con Hb medida' }),
      Object.assign(indicadorMeta('Salen de anemia', resultados.salenPct, anemIni.length, M.saleAnemia, 'mayor'), { casos: resultados.salieron, de: 'que empezaron con anemia y tienen 2 o más Hb' }),
      Object.assign(indicadorMeta('Avance de visitas', resumen.avancePct, resumen.visitasEsperadas, M.avanceVisitas, 'mayor'), { casos: nVisitas, de: 'visitas esperadas' })
    ];
    cuatro.forEach(function (c) { c.pocos = c.n > 0 && c.n < (cfg.MIN_CASOS || 10); });
    if (ficha) ficha.seguimiento = seguimiento.personas[0] || null;

    return {
      cuatro: cuatro, seguimiento: seguimiento, alimentos: alim, corteGrupo: corteGrupo, cortesUsados: cortesUsados,
      semaforo: semaforo, suplementos: suplementos, beneficiarios: ranking, porResultado: porResultado, ficha: ficha,
      fechaReferencia: ref, resumen: resumen, resultados: resultados, evolucion: evolucion, individuales: individuales,
      impacto: impacto, agentes: agentes, visitasPorMes: visitasPorMes, alertas: alertas, revisar: revisarF,
      opciones: {
        beneficiarios: opcionesBeneficiario(elegido ? filtrar(base, Object.assign({}, filtros, { beneficiario: null }), cfg) : B, TOT),
        // solo centros poblados / anexos que tienen beneficiarios
        centros: base.ccpp.filter(function (c) { return conBenef[c.codigo]; }).map(function (c) {
          return { valor: c.codigo, texto: c.nombre, capital: c.categoria === 'Capital' || /capital/i.test(c.nombre || ''), beneficiarios: conBenef[c.codigo] };
        }),
        hayCapital: base.beneficiarios.some(function (b) { return b.tipo !== 'revisar' && b.esCapital; }),
        agentes: base.agentes.map(function (a) { return { valor: a.id, texto: a.nombre }; })
      }
    };
  }

  // ------------------------------------------------------------ tablero Seguimiento
  /** Plazos por defecto: NTS N.º 213-MINSA/DGIESP-2024, Tablas 4 y 20. Se editan en config.js → NORMA. */
  var NORMA = {
    PLAZO_HB_DIAS: { ninos6a11: 90, ninos12a23: 90, ninos24a35: 180, ninos36a59: 180, gestante: 90, ninoConAnemia: 30, gestanteConAnemia: 28, recuperado: 90 },
    EDAD_MIN_TAMIZAJE_MESES: 6, TOLERANCIA_DIAS: 7,
    CONTROLES: [{ mes: 1, desde: 20, hasta: 45 }, { mes: 2, desde: 46, hasta: 74, edadMaxMeses: 35 }, { mes: 3, desde: 75, hasta: 120 }, { mes: 6, desde: 165, hasta: 210 }],
    DIAS_TRATAMIENTO: 180, DIAS_SEMANA: 7
  };
  var GRUPOS_TAMIZAJE = ['6-11 meses', '12-23 meses', '24-35 meses', '36-59 meses', 'Gestantes'];
  var CLAVE_PLAZO = { '6-11 meses': 'ninos6a11', '12-23 meses': 'ninos12a23', '24-35 meses': 'ninos24a35', '36-59 meses': 'ninos36a59', 'Gestantes': 'gestante' };
  function sumarDias(iso, d) { return new Date(Date.parse(iso) + d * 86400000).toISOString().slice(0, 10); }
  function fechaPE(iso) { return iso ? iso.split('-').reverse().join('/') : '—'; }

  /** B: con el rango de fechas elegido (cascada). H: historia completa hasta ref (estado de cada persona). */
  function seguir(B, H, cfg, ref, TOT, MEJ, DIAS, M) {
    var N = Object.assign({}, NORMA, cfg.NORMA || {});
    var P = Object.assign({}, NORMA.PLAZO_HB_DIAS, N.PLAZO_HB_DIAS);

    // (1) Cascada. "Con anemia" y "salieron" usan la misma regla que el tablero Impacto (primera y última Hb).
    var conV = B.filter(function (b) { return b.visitas.length > 0; }), conHb = conV.filter(function (b) { return b.nHb > 0; });
    var conAn = conHb.filter(function (b) { return b.sevInicial !== 'sin'; }), salen = conAn.filter(function (b) { return b.sevActual === 'sin'; });
    var pasos = [['Registrados', B], ['Visitados', conV], ['Con Hb medida', conHb], ['Con anemia (1.ª Hb)', conAn], ['Salieron de anemia', salen]];
    var cascada = pasos.map(function (p, i) {
      return { paso: p[0], personas: p[1].length, delAnteriorPct: i ? r1(pct(p[1].length, pasos[i - 1][1].length)) : null, delTotalPct: r1(pct(p[1].length, B.length)) };
    });

    var personas = H.map(function (b) {
      var hbs = b.mediciones.filter(function (v) { return v.fecha; }).sort(function (a, c) { return a.fecha.localeCompare(c.fecha); });
      var conAnemia = b.sevActual !== null && b.sevActual !== 'sin';
      // la edad del registro avanza con el tiempo: quien se registró de 5 meses ya puede necesitar su Hb
      var meses = edadEn(b, ref);
      var grupo = b.tipo === 'gestante' ? 'Gestantes' : meses < 12 ? '6-11 meses' : meses < 24 ? '12-23 meses' : meses < 36 ? '24-35 meses' : '36-59 meses';
      var p = Object.assign(identidad(b), { id: b.id, agente: b.agenteNombre, tipo: nombreTipo(b.tipo), grupo: grupo, visitas: b.visitas.length, ultimaVisita: b.ultimaFecha || null,
        hbInicial: b.hbInicial, hbActual: b.hbActual, estadoActual: b.sevActual ? NOMBRE_SEV[b.sevActual] : 'Sin Hb', cambio: r1(b.cambio) });

      // (3) Tratamiento: se sigue a quien tuvo anemia en alguna medición, desde la primera Hb con anemia
      var ini = hbs.filter(function (v) { return v.sev !== 'sin'; })[0] || null;
      var dia = ini ? diasEntre(ini.fecha, ref) : null;
      p.tuvoAnemia = !!ini;
      if (ini) {
        p.inicio = ini.fecha; p.hbInicio = ini.hb; p.mesTratamiento = Math.min(Math.floor(dia / 30) + 1, Math.ceil(N.DIAS_TRATAMIENTO / 30));
        p.controles = N.CONTROLES.map(function (c) {
          var o = { mes: c.mes, estado: 'aun', texto: '', limite: sumarDias(ini.fecha, c.hasta) };
          if (c.edadMaxMeses && (b.tipo !== 'nino' || meses > c.edadMaxMeses)) { o.estado = 'na'; o.texto = 'No aplica'; return o; }
          var v = hbs.filter(function (x) { var d = diasEntre(ini.fecha, x.fecha); return d >= c.desde && d <= c.hasta; })[0];
          if (v) { o.estado = 'hecho'; o.texto = 'Hecho: ' + r1(v.hb) + ' (' + signo(v.hb - ini.hb) + ')'; }
          else if (dia > c.hasta) { o.estado = 'no'; o.texto = 'No se hizo'; }
          else if (dia >= c.desde) { o.estado = 'toca'; o.texto = 'Toca ahora (hasta ' + fechaPE(sumarDias(ini.fecha, c.hasta)) + ')'; }
          else o.texto = 'Desde ' + fechaPE(sumarDias(ini.fecha, c.desde));
          return o;
        });
        p.controles.forEach(function (c) { p['control' + c.mes] = c.texto; });
        var sup = b.visitas.filter(function (v) { return v.fecha && v.fecha >= ini.fecha && v.consumeSup !== null && v.consumeSup !== undefined; }).sort(function (a, c) { return a.fecha.localeCompare(c.fecha); });
        var si = contar(sup, function (v) { return v.consumeSup; });
        p.suplemento = sup.length ? si + ' de ' + sup.length + ' visitas' : 'Sin dato';
        p.noToma = sup.length ? !sup[sup.length - 1].consumeSup : false;
        var finHb = hbs[hbs.length - 1], cumplio = dia >= N.DIAS_TRATAMIENTO;
        var hbFinal = diasEntre(ini.fecha, finHb.fecha) >= N.DIAS_TRATAMIENTO - 15 && !conAnemia;
        p.completo = cumplio && hbFinal && sup.length > 0 && si * 2 >= sup.length;
        p.tratamiento = p.completo ? 'Completó: listo para alta' : cumplio ? (conAnemia ? 'Cumplió 6 meses y sigue con anemia' : !hbFinal ? 'Cumplió 6 meses, falta Hb final' : 'Cumplió 6 meses, tomó poco el suplemento')
          : p.noToma ? 'En curso, no toma el suplemento' : 'En curso';
      }

      // (2) Hb al día
      var enTrat = ini && !conAnemia && dia < N.DIAS_TRATAMIENTO;
      var plazo = conAnemia ? (b.tipo === 'gestante' ? P.gestanteConAnemia : P.ninoConAnemia) : enTrat ? Math.min(P.recuperado, P[CLAVE_PLAZO[grupo]]) : P[CLAVE_PLAZO[grupo]];
      p.ultimaHb = hbs.length ? hbs[hbs.length - 1].fecha : null;
      p.plazoDias = plazo; p.proximaHb = p.ultimaHb ? sumarDias(p.ultimaHb, plazo) : null;
      // si el siguiente control del tratamiento vence antes, manda ese control
      var sig = ini && !p.completo ? p.controles.filter(function (c) { return c.estado === 'toca' || c.estado === 'aun'; })[0] : null;
      if (sig && p.proximaHb && sig.limite < p.proximaHb) p.proximaHb = sig.limite;
      if (b.tipo === 'nino' && meses < N.EDAD_MIN_TAMIZAJE_MESES && !b.nHb) p.hbEstado = 'Aún no le toca';
      else if (!b.nHb) p.hbEstado = 'Nunca medida';
      else if (!p.ultimaHb) p.hbEstado = 'Hb sin fecha';
      else p.hbEstado = diasEntre(p.proximaHb, ref) > N.TOLERANCIA_DIAS ? 'Vencida' : 'Al día';

      // el último tamizaje de Alimentos puede no tener fecha: no se pide otra Hb, sino anotarla
      p.finalSinFecha = b.mediciones.some(function (m) { return m.esFinal && !m.fecha; });
      if (p.finalSinFecha && p.hbEstado === 'Vencida') p.hbEstado = 'Hb sin fecha';

      // (4) Qué hacer esta semana: un renglón por persona, con todos sus motivos
      var mot = [], acc = [], pri = 9;
      var pon = function (n, m, a) { mot.push(m); if (a && acc.indexOf(a) < 0) acc.push(a); pri = Math.min(pri, n); };
      p.sinMejora = b.nHb >= 2 && conAnemia && b.cambio < MEJ;
      if (b.sevActual === 'severa') pon(1, 'Anemia severa (' + r1(b.hbActual) + ' g/dL)', 'Llevar hoy al puesto de salud');
      if (p.sinMejora) pon(2, 'Con anemia sin mejora (' + r1(b.hbInicial) + ' → ' + r1(b.hbActual) + ')', 'Derivar al puesto de salud');
      if (conAnemia && p.noToma) pon(2, 'No toma el suplemento', 'Reforzar el suplemento de hierro');
      p.faltaHb = p.hbEstado === 'Nunca medida' || p.hbEstado === 'Vencida' || p.hbEstado === 'Hb sin fecha';
      var en = b.entregas, hbA = en && en.hbInicial !== null ? en.hbInicial : null;
      if (hbA !== null && !b.nHb && en.sevInicial === 'severa') pon(1, 'Hb inicial severa en Alimentos (' + r1(hbA) + ' g/dL), sin control posterior', 'Llevar hoy al puesto de salud');
      if (p.hbEstado === 'Nunca medida') pon(3, hbA !== null ? 'Sin Hb en sus visitas (inicial en Alimentos: ' + r1(hbA) + ')' : 'Sin Hb medida', 'Medir hemoglobina');
      else if (p.hbEstado === 'Hb sin fecha') pon(3, p.finalSinFecha ? 'Último tamizaje sin fecha' : 'Hb sin fecha', p.finalSinFecha ? 'Anotar la fecha del último tamizaje' : 'Corregir la fecha en el Sheet');
      else if (p.hbEstado === 'Vencida') pon(3, 'Hb vencida desde el ' + fechaPE(p.proximaHb), 'Medir hemoglobina');
      else if (sig && sig.estado === 'toca') pon(4, 'Toca su control de Hb de ' + sig.mes + (sig.mes === 1 ? ' mes' : ' meses') + ' (hasta el ' + fechaPE(sig.limite) + ')', 'Medir hemoglobina');
      else if (p.proximaHb && p.proximaHb <= sumarDias(ref, N.DIAS_SEMANA)) pon(5, 'Le toca Hb (plazo ' + fechaPE(p.proximaHb) + ')', 'Medir hemoglobina');
      if (b.visitas.length < TOT) {
        var desde = b.ultimaFecha || b.fechaRegistro, d = desde ? diasEntre(desde, ref) : null;
        p.atrasado = d === null || d > DIAS;
        if (p.atrasado) pon(4, b.visitas.length ? 'Atrasado: ' + d + ' días sin visita' : 'Sin visitas' + (d === null ? '' : ' (' + d + ' días desde el registro)'), 'Hacer la visita ' + (b.visitas.length + 1));
        else if (d > DIAS - N.DIAS_SEMANA) pon(5, 'Visita por vencer (' + d + ' días)', 'Hacer la visita ' + (b.visitas.length + 1));
      } else p.atrasado = false;
      if (en && en.estado === 'Atrasada') pon(4, 'Entrega ' + en.siguienteN + ' de alimentos atrasada ' + en.diasAtraso + ' días', 'Entregar alimentos (entrega ' + en.siguienteN + ')');
      else if (en && en.estado === 'Toca ahora') pon(5, 'Le toca la entrega ' + en.siguienteN + ' de alimentos (' + fechaPE(en.proxima) + ')', 'Entregar alimentos (entrega ' + en.siguienteN + ')');
      else if (en && en.estado === 'Falta último tamizaje' && en.diasAtraso !== null && en.diasAtraso >= 0) pon(4, 'Completó sus ' + en.esperadas + ' entregas de alimentos y falta el último tamizaje', 'Hacer el último tamizaje');
      p.entregaAtrasada = !!en && en.estado === 'Atrasada';
      p.prioridadN = pri; p.prioridad = pri <= 2 ? 'Urgente' : pri <= 4 ? 'Esta semana' : 'Por vencer';
      p.motivos = mot.join(' · '); p.accion = acc.join('. ') + (acc.length ? '.' : '');
      return p;
    });

    var toca = personas.filter(function (p) { return p.hbEstado !== 'Aún no le toca'; });
    var es = function (e) { return function (p) { return p.hbEstado === e; }; };
    var alDia = contar(toca, es('Al día'));
    var porGrupo = GRUPOS_TAMIZAJE.map(function (g) {
      var x = toca.filter(function (p) { return p.grupo === g; }), k = contar(x, es('Al día'));
      return { grupo: g, plazoDias: P[CLAVE_PLAZO[g]], total: x.length, alDia: k, vencida: contar(x, es('Vencida')) + contar(x, es('Hb sin fecha')), nunca: contar(x, es('Nunca medida')), alDiaPct: r1(pct(k, x.length)) };
    }).filter(function (g) { return g.total; });

    var trat = personas.filter(function (p) { return p.tuvoAnemia; }).sort(function (a, c) { return a.agente.localeCompare(c.agente) || a.inicio.localeCompare(c.inicio); });
    var controles = N.CONTROLES.map(function (c, i) {
      var k = function (e) { return contar(trat, function (p) { return p.controles[i].estado === e; }); };
      var o = { mes: c.mes, control: 'Control ' + c.mes + (c.mes === 1 ? ' mes' : ' meses'), hecho: k('hecho'), toca: k('toca'), no: k('no'), aun: k('aun') };
      o.debian = o.hecho + o.no + o.toca; o.hechoPct = r1(pct(o.hecho, o.debian));
      return o;
    });

    var accion = personas.filter(function (p) { return p.prioridadN < 9; }).sort(function (a, c) {
      return a.agente.localeCompare(c.agente) || a.prioridadN - c.prioridadN || a.centro.localeCompare(c.centro) || a.alias.localeCompare(c.alias);
    });
    var porAgente = agrupar(personas, function (p) { return p.agente; }).map(function (g) {
      var n = function (f) { return contar(g.items, f); };
      return { agente: g.clave, personas: g.items.length, conAccion: n(function (p) { return p.prioridadN < 9; }), urgentes: n(function (p) { return p.prioridadN <= 2; }),
        atrasados: n(function (p) { return p.atrasado; }), faltaHb: n(function (p) { return p.faltaHb; }), sinMejora: n(function (p) { return p.sinMejora; }), entregas: n(function (p) { return p.entregaAtrasada; }) };
    }).sort(function (a, c) { return c.conAccion - a.conAccion || a.agente.localeCompare(c.agente); });

    return {
      cascada: cascada, personas: personas, porGrupo: porGrupo, controles: controles, tratamiento: trat, accion: accion, porAgente: porAgente,
      tamizaje: Object.assign(indicadorMeta('Hb al día según la norma', r1(pct(alDia, toca.length)), toca.length, M.hbAlDia, 'mayor'),
        { alDia: alDia, vencida: contar(toca, es('Vencida')) + contar(toca, es('Hb sin fecha')), nunca: contar(toca, es('Nunca medida')), aunNo: personas.length - toca.length }),
      completaron: contar(trat, function (p) { return p.completo; }), noToman: contar(trat, function (p) { return p.noToma; }),
      sinMejora: contar(personas, function (p) { return p.sinMejora; }), urgentes: contar(personas, function (p) { return p.prioridadN <= 2; }),
      atrasados: contar(personas, function (p) { return p.atrasado; }), faltaHb: contar(personas, function (p) { return p.faltaHb; }),
      yaPuedenCompletar: contar(trat, function (p) { return diasEntre(p.inicio, ref) >= N.DIAS_TRATAMIENTO; })
    };
  }

  /** Metas por defecto. Anemia: Plan Nacional 2017-2021 (meta 2021: 19 % en niños/as de 6 a 35 meses;
      línea de base 2016: 43.6 %). Gestantes: el Plan no fija meta; referencia ENDES 2016: 27.9 %. */
  var METAS = {
    anemiaNinos: { meta: 19, alerta: 43.6, fuente: 'Meta 2021 del Plan: 19 % · línea de base nacional 2016: 43.6 %' },
    anemiaGestantes: { meta: 19, alerta: 27.9, fuente: 'Meta de referencia 19 % · nacional 2016 (ENDES): 27.9 %' },
    cobertura: { meta: 90, alerta: 70, fuente: 'Meta del programa: 90 % con al menos una visita' },
    avanceVisitas: { meta: 75, alerta: 50, fuente: 'Meta del programa: 75 % de las visitas esperadas' },
    saleAnemia: { meta: 70, alerta: 40, fuente: 'Valor de referencia editable: ni el Plan ni la norma fijan esta meta' },
    hbAlDia: { meta: 90, alerta: 70, fuente: 'Valor de referencia editable: ni el Plan ni la norma fijan esta meta' }
  };
  /** color: verde si cumple la meta, ámbar entre meta y alerta, rojo si pasa la alerta. */
  function indicadorMeta(nombre, valor, n, m, sentido) {
    var color = null;
    if (valor !== null && valor !== undefined) {
      if (sentido === 'menor') color = valor <= m.meta ? 'verde' : valor <= m.alerta ? 'ambar' : 'rojo';
      else color = valor >= m.meta ? 'verde' : valor >= m.alerta ? 'ambar' : 'rojo';
    }
    return { indicador: nombre, valor: valor, n: n, meta: m.meta, alerta: m.alerta, sentido: sentido, color: color, fuente: m.fuente };
  }

  function agrupar(arr, fn) {
    var m = {}, orden = [];
    arr.forEach(function (x) { var k = fn(x); if (!(k in m)) { m[k] = []; orden.push(k); } m[k].push(x); });
    return orden.map(function (k) { return { clave: k, items: m[k] }; });
  }

  function anemiaPor(arr, fn, orden) {
    var g = agrupar(arr.filter(function (b) { return fn(b); }), fn);
    if (orden) g.sort(function (a, b) { return orden.indexOf(a.clave) - orden.indexOf(b.clave); });
    return g.map(function (x) {
      var o = { grupo: x.clave, n: x.items.length };
      SEVERIDADES.forEach(function (s) { o[s] = contar(x.items, function (b) { return b.sevActual === s; }); });
      o.anemiaPct = r1(pct(x.items.length - o.sin, x.items.length));
      return o;
    });
  }

  var API = { analizar: analizar, clasificar: clasificar, severidad: severidad, umbrales: umbrales, edadEn: edadEn, CORTES: CORTES, hbDeVisita: hbDeVisita,
    aguaSegura: aguaSegura, hierroAdecuado: hierroAdecuado, METAS: METAS, NOMBRE_SEV: NOMBRE_SEV, SEVERIDADES: SEVERIDADES };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else raiz.Logica = API;
})(this);
