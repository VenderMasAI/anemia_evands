/* Lógica de indicadores del dashboard de anemia (sin dependencias, probada en Node).
   Entrada: el JSON anonimizado que devuelve Apps Script. */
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

  /** Punto de corte (g/dL) a < 1000 msnm. Gestante en 2.º trimestre (sem. 13-28): 10.5 */
  function puntoCorte(tipo, semanas) {
    if (tipo === 'gestante' && semanas >= 13 && semanas <= 28) return 10.5;
    return 11;
  }

  /** Severidad MINSA para niños 6-59 m y gestantes: severa < 7; moderada 7-9.9; leve 10 hasta el corte */
  function severidad(hb, tipo, semanas) {
    if (hb === null || hb === undefined) return null;
    if (hb >= puntoCorte(tipo, semanas)) return 'sin';
    if (hb < 7) return 'severa';
    if (hb < 10) return 'moderada';
    return 'leve';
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
        id: b.id, alias: b.alias, edad: b.edad, unidadEdad: b.unidadEdad, sexo: b.sexo || null,
        semanas: b.semanasGestacion, tipo: clasificar(b), grupoEdad: null,
        ccpp: b.ccpp, ccppNombre: nombreCcpp[b.ccpp] || ('Código ' + (b.ccpp || '?')),
        esCapital: categoriaCcpp[b.ccpp] === 'Capital' || /capital/i.test(nombreCcpp[b.ccpp] || ''),
        edadMeses: edadMeses(b),
        agente: b.agente, agenteNombre: nombreAgente[b.agente] || 'Sin agente',
        fechaRegistro: b.fechaRegistro, visitasTodas: [], sesiones: 0, viviendaBase: null, alimentosBase: null
      };
      x.grupoEdad = x.tipo === 'nino' ? grupoEdad(b) : null;
      if (x.tipo === 'revisar') revisar.push(fila(x, b.edad === null ? 'Edad vacía' : 'Edad de ' + b.edad + ' ' + (b.unidadEdad || '') + ': ni niño/a (≤4) ni gestante (>10)'));
      if (b.dniSospechoso) revisar.push(fila(x, 'DNI de prueba o inválido (ej. 99999999)'));
      if (b.duplicado) revisar.push(fila(x, 'DNI registrado más de una vez en datos_personales'));
      if (!nombreCcpp[b.ccpp]) revisar.push(fila(x, 'Centro poblado no está en el catálogo'));
      porId[b.id] = x;
      return x;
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
      b.visitasTodas.push({
        n: v.n, fecha: v.fecha, hb: hb === undefined ? null : hb, agente: v.agente,
        agua: aguaSegura(v.agua), aguaTxt: v.agua, viviendaSaludable: v.viviendaSaludable,
        consumeSup: v.consumeSup, supNoMotivo: v.supNoMotivo, hierro: hierroAdecuado(v.frec),
        prodEntregado: v.prodEntregado,
        supProducto: v.suplementoProducto || null, supCantidad: v.suplementoCantidad === undefined ? null : v.suplementoCantidad
      });
    });
    Object.keys(huerfanas).forEach(function (k) {
      revisar.push({ alias: '(sin registro)', codigo: k, centro: '-', tipo: '-', motivo: huerfanas[k] + ' visita(s) de un DNI que no está en datos_personales' });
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

    (datos.sesiones || []).forEach(function (s) { if (porId[s.id]) porId[s.id].sesiones++; });
    (datos.viviendas || []).forEach(function (v) { if (porId[v.id]) porId[v.id].viviendaBase = v; });
    (datos.alimentos || []).forEach(function (a) { if (porId[a.id]) porId[a.id].alimentosBase = a; });

    return { beneficiarios: bens, revisar: revisar, nombreAgente: nombreAgente, ccpp: datos.ccpp || [], agentes: datos.agentes || [], categoriaCcpp: categoriaCcpp, nombreCcpp: nombreCcpp };
  }

  function fila(b, motivo) {
    return { alias: b.alias, codigo: b.id, centro: b.ccppNombre, tipo: nombreTipo(b.tipo), motivo: motivo };
  }
  function nombreTipo(t) { return t === 'nino' ? 'Niño/a' : t === 'gestante' ? 'Gestante' : 'Revisar dato'; }

  // ------------------------------------------------------------ filtros
  /** filtros: { ccpp: 'todos'|'capital'|'anexos'|codigo, tipo: 'todos'|'nino'|'gestante', agente: 'todos'|id, desde, hasta } */
  function filtrar(base, f) {
    f = f || {};
    var out = base.beneficiarios.filter(function (b) {
      if (b.tipo === 'revisar') return false;
      if (f.tipo && f.tipo !== 'todos' && b.tipo !== f.tipo) return false;
      if (f.agente && f.agente !== 'todos' && b.agente !== f.agente) return false;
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
      var conHb = c.visitas.filter(function (v) { return v.hb !== null; });
      c.primera = conHb[0] || null;
      c.ultima = conHb.length ? conHb[conHb.length - 1] : null;
      c.hbInicial = c.primera ? c.primera.hb : null;
      c.hbActual = c.ultima ? c.ultima.hb : null;
      c.nHb = conHb.length;
      c.sevInicial = severidad(c.hbInicial, c.tipo, c.semanas);
      c.sevActual = severidad(c.hbActual, c.tipo, c.semanas);
      c.cambio = c.nHb >= 2 ? c.hbActual - c.hbInicial : null;
      c.ultimaFecha = c.visitas.length ? c.visitas.map(function (v) { return v.fecha || ''; }).sort().pop() : null;
      return c;
    });
  }

  // ------------------------------------------------------------ indicadores
  function analizar(datos, filtros, cfg, hoy) {
    cfg = cfg || {};
    var TOT = cfg.TOTAL_VISITAS || 8;
    var MEJ = cfg.MEJORA_MIN_GDL === undefined ? 0.5 : cfg.MEJORA_MIN_GDL;
    var base = preparar(datos, cfg);
    var B = filtrar(base, filtros);
    var ref = (filtros && filtros.hasta) || hoy || hoyISO();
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
      porRevisar: base.revisar.length,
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
        return {
          alias: b.alias, centro: b.ccppNombre, tipo: nombreTipo(b.tipo), visitas: b.visitas.length,
          hbInicial: b.hbInicial, hbActual: b.hbActual, cambio: r1(b.cambio),
          estadoInicial: NOMBRE_SEV[b.sevInicial], estadoActual: NOMBRE_SEV[b.sevActual],
          resultado: b.nHb < 2 ? 'Solo 1 medición' : (b.sevInicial === 'sin' && b.sevActual === 'sin') ? 'Se mantiene sin anemia' : (b.sevInicial !== 'sin' && b.sevActual === 'sin') ? 'Salió de anemia'
            : b.cambio >= MEJ ? 'Mejoró' : b.cambio < 0 ? 'Bajó' : 'Sin mejora'
        };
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
      B.forEach(function (b) { b.visitas.forEach(function (v) { if (v.n === n && v.hb !== null) hbs.push({ hb: v.hb, sev: severidad(v.hb, b.tipo, b.semanas) }); }); });
      var e = { visita: 'V' + n, n: hbs.length, hbProm: r1(prom(hbs.map(function (x) { return x.hb; }))) };
      SEVERIDADES.forEach(function (s) { var c = contar(hbs, function (x) { return x.sev === s; }); e[s] = c; e[s + 'Pct'] = r1(pct(c, hbs.length)); });
      e.anemiaPct = hbs.length ? r1(100 - e.sinPct) : null;
      evolucion.push(e);
    }
    var individuales = B.filter(function (b) { return b.nHb > 0; }).map(function (b) {
      var serie = [];
      for (var i = 1; i <= TOT; i++) { var v = b.visitas.filter(function (x) { return x.n === i; })[0]; serie.push(v ? v.hb : null); }
      return { id: b.id, etiqueta: b.alias + ' · ' + b.ccppNombre + ' · ' + b.id.slice(0, 4), corte: puntoCorte(b.tipo, b.semanas), serie: serie };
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
        if (d === null || d > DIAS) alertas.push({ tipo: 'Sin visita reciente', alias: b.alias, centro: b.ccppNombre, agente: b.agenteNombre,
          detalle: b.visitas.length ? d + ' días desde la visita ' + b.visitas[b.visitas.length - 1].n : 'Sin visitas (' + (d === null ? '?' : d) + ' días desde el registro)', prioridad: 2 });
      }
      if (b.sevActual === 'severa') alertas.push({ tipo: 'Anemia severa', alias: b.alias, centro: b.ccppNombre, agente: b.agenteNombre, detalle: 'Última Hb ' + b.hbActual + ' g/dL', prioridad: 1 });
      if (b.nHb >= 2 && b.sevActual !== 'sin' && b.cambio < MEJ) alertas.push({ tipo: 'Hb sin mejora', alias: b.alias, centro: b.ccppNombre, agente: b.agenteNombre,
        detalle: 'De ' + b.hbInicial + ' a ' + b.hbActual + ' g/dL (' + (b.cambio >= 0 ? '+' : '') + r1(b.cambio) + ') en ' + b.nHb + ' mediciones', prioridad: 1 });
    });
    alertas.sort(function (a, c) { return a.prioridad - c.prioridad || a.tipo.localeCompare(c.tipo) || a.alias.localeCompare(c.alias); });
    alertas.forEach(function (a) { delete a.prioridad; });

    var visAgente = {};
    B.forEach(function (b) { b.visitas.forEach(function (v) { var k = v.agente || b.agente; visAgente[k] = (visAgente[k] || 0) + 1; }); });
    var agentes = agrupar(B, function (b) { return b.agente || 'sin'; }).map(function (g) {
      var atras = contar(alertas, function (a) { return a.tipo === 'Sin visita reciente' && g.items.some(function (b) { return b.alias === a.alias && b.ccppNombre === a.centro; }); });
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
    B.forEach(function (b) { b.visitas.forEach(function (v) { if (v.supProducto && productos.indexOf(v.supProducto) < 0) productos.push(v.supProducto); }); });
    var supFilas = [], supTotales = [], visitasConSup = 0, visitasSinCantidad = 0, conAlguno = {};
    B.forEach(function (b) { b.visitas.forEach(function (v) {
      if (!v.supProducto) return;
      visitasConSup++; conAlguno[b.id] = true;
      if (v.supCantidad === null || v.supCantidad === undefined) visitasSinCantidad++;
    }); });
    productos.forEach(function (prod) {
      var singular = prod.toLowerCase().replace(/s$/, '');
      var totBen = 0, totCant = 0;
      GRUPOS_SUP.forEach(function (g) {
        var ben = 0, cant = 0;
        B.filter(g.fn).forEach(function (b) {
          var vs = b.visitas.filter(function (v) { return v.supProducto === prod; });
          if (!vs.length) return;
          ben++; cant += vs.reduce(function (s, v) { return s + (v.supCantidad || 0); }, 0);
        });
        totBen += ben; totCant += cant;
        supFilas.push({ descripcion: ben + ' ' + (ben === 1 ? g.uno : g.varios) + ' que ' + (ben === 1 ? 'consume ' : 'consumen ') + singular,
          beneficiarios: ben, cantidad: cant, producto: prod });
      });
      supTotales.push({ producto: prod, beneficiarios: totBen, cantidad: totCant });
    });
    var suplementos = {
      columnas: !!datos.columnasSuplementos, filas: supFilas, totales: supTotales,
      visitasConSuplemento: visitasConSup, visitasSinCantidad: visitasSinCantidad, beneficiarios: Object.keys(conAlguno).length,
      cantidadTotal: supTotales.reduce(function (s, x) { return s + x.cantidad; }, 0)
    };

    // ---------- Lista de beneficiarios por alias con su avance
    var lista = B.map(function (b) {
      return {
        alias: b.alias, centro: b.ccppNombre, tipo: nombreTipo(b.tipo),
        edad: b.edad === null || b.edad === undefined ? null : b.edad + ' ' + String(b.unidadEdad || '').toLowerCase(),
        agente: b.agenteNombre, visitas: b.visitas.length, avancePct: r1(pct(Math.min(b.visitas.length, TOT), TOT)),
        ultimaVisita: b.ultimaFecha || null, nHb: b.nHb, hbInicial: b.hbInicial, hbActual: b.hbActual,
        estadoActual: b.sevActual ? NOMBRE_SEV[b.sevActual] : 'Sin Hb', codigo: b.id
      };
    }).sort(function (a, c) { return a.centro.localeCompare(c.centro) || a.alias.localeCompare(c.alias); });

    return {
      semaforo: semaforo, suplementos: suplementos, beneficiarios: lista,
      fechaReferencia: ref, resumen: resumen, resultados: resultados, evolucion: evolucion, individuales: individuales,
      impacto: impacto, agentes: agentes, visitasPorMes: visitasPorMes, alertas: alertas, revisar: base.revisar,
      opciones: {
        // solo centros poblados / anexos que tienen beneficiarios
        centros: base.ccpp.filter(function (c) { return conBenef[c.codigo]; }).map(function (c) {
          return { valor: c.codigo, texto: c.nombre, capital: c.categoria === 'Capital' || /capital/i.test(c.nombre || ''), beneficiarios: conBenef[c.codigo] };
        }),
        hayCapital: base.beneficiarios.some(function (b) { return b.tipo !== 'revisar' && b.esCapital; }),
        agentes: base.agentes.map(function (a) { return { valor: a.id, texto: a.nombre }; })
      }
    };
  }

  /** Metas por defecto. Anemia: Plan Nacional 2017-2021 (meta 2021: 19 % en niños/as de 6 a 35 meses;
      línea de base 2016: 43.6 %). Gestantes: el Plan no fija meta; referencia ENDES 2016: 27.9 %. */
  var METAS = {
    anemiaNinos: { meta: 19, alerta: 43.6, fuente: 'Meta 2021 del Plan: 19 % · línea de base nacional 2016: 43.6 %' },
    anemiaGestantes: { meta: 19, alerta: 27.9, fuente: 'Meta de referencia 19 % · nacional 2016 (ENDES): 27.9 %' },
    cobertura: { meta: 90, alerta: 70, fuente: 'Meta del programa: 90 % con al menos una visita' },
    avanceVisitas: { meta: 75, alerta: 50, fuente: 'Meta del programa: 75 % de las visitas esperadas' }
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

  var API = { analizar: analizar, clasificar: clasificar, severidad: severidad, puntoCorte: puntoCorte, hbDeVisita: hbDeVisita,
    aguaSegura: aguaSegura, hierroAdecuado: hierroAdecuado, METAS: METAS, NOMBRE_SEV: NOMBRE_SEV, SEVERIDADES: SEVERIDADES };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else raiz.Logica = API;
})(this);
