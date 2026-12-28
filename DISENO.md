# Diseño del dashboard de anemia · Santa Lucía y Uchiza (Tocache)

## 1. Arquitectura

Una página con selector de localidad. Cada localidad: su Google Sheet + su Apps Script (mismo Code.gs) + su API_URL en js/config.js.
Una sola contraseña (CLAVE igual en todos los scripts); SAL distinta por script. Los datos no se mezclan.

```
Google Sheet de cada localidad (formularios de los agentes)
      │  Apps Script (Code.gs): valida la contraseña y devuelve JSON (con datos personales)
      ▼
Página estática (index.html + js/) en GitHub Pages: calcula indicadores, gráficos y descargas
```

- La contraseña del equipo vive en **Propiedades del script** (`CLAVE`), no en el HTML ni en GitHub.
- **Desde la versión 3 el dashboard no es anónimo** (decisión de Julio, 22/12/2026: solo lo usa personal del proyecto). Tras validar la CLAVE, el script envía DNI, nombres y apellidos y dirección; aparecen en tablas, ficha, descargas e informe. No se envían datos del apoderado.
- Los desplegables muestran solo el **alias** (`dat_pseudonimo`). Las hojas se unen con un código interno `SHA-256(SAL + DNI)`.

## 2. Columnas usadas

| Hoja | Columnas |
|---|---|
| datos_personales | dat_dni, dat_nombresapellidos, dat_direccion, dat_pseudonimo, dat_edad_paciente, dat_tipo_Edad, dat_centropoblado, dat_dni_agente, dat_fecha. Opcionales: **dat_sexo**, **dat_semanas_gestacion** (no existen hoy) |
| visitas | vis_dni, vis_resp_dni, vis_fecha_visita, vis_prod_entregado_nro (número de visita), **vis_tamizaje_hmg_res (Hb de la visita)**, vis_hmg_inicio, vis_agua_segura, vis_vivienda_saludable, vis_vivienda_limpia_res, vis_prod_entregado_res, vis_consume_sup, vis_consume_sup_no, vis_frecuencia_higado / _vaso / _sangresita / _menestras |
| datos_viviendas | viv_dni, viv_vivienda_saludable, viv_abastecimientoagua, viv_serviciohigienico |
| consumo_alimentos | alim_dni, frecuencias (línea de base) |
| sesion_demostrativa | sesion_dat_dni, sesion_fecha, sesion_hemoglobina |
| personal_responsable | resp_dni, resp_nombre_apellidos |
| santa_lucia | anda_codigo, anda_categoria (Capital / Centro Poblado / Caserío), anda_ccpp |

Las columnas se buscan **por nombre**, no por posición: se pueden reordenar sin romper nada.

## 3. Reglas y fórmulas

**Clasificación** (`dat_tipo_Edad` + `dat_edad_paciente`)
- Niño/a: edad en meses, o edad ≤ 4 años.
- Gestante: edad > 10 años.
- 5 a 10 años o edad vacía: va a **Revisar datos** y no entra en indicadores.

**Hemoglobina de cada visita**: `vis_tamizaje_hmg_res` (decisión de Julio). Si una visita no tiene tamizaje, esa visita no tiene Hb. Se puede cambiar en `js/config.js` → `FUENTE_HB`.

**Anemia (NTS 213-MINSA/DGIESP-2024, desde la versión 5)**: umbral sobre la Hb medida = corte de la norma + ajuste por altitud (0.4 en 500-999 msnm).

| Grupo | Sin anemia | Leve | Moderada | Severa |
|---|---|---|---|---|
| 6-23 meses | ≥ 10.9 | 9.9-10.8 | 7.4-9.8 | < 7.4 |
| 24-59 meses y gestante | ≥ 11.4 | 10.4-11.3 | 7.4-10.3 | < 7.4 |
| Gestante 2.º trimestre* | ≥ 10.9 | 10.4-10.8 | 7.4-10.3 | < 7.4 |

\* Solo si se agrega la columna `dat_semanas_gestacion`. La edad es la del día de la medición (fecha de nacimiento de Alimentos si coincide con la edad registrada; si no, edad del registro + tiempo). Los resultados de las secciones 5, 7 y 9 se calcularon con el corte anterior (11, sin ajuste).

**Indicadores**

| Indicador | Fórmula |
|---|---|
| Cobertura | beneficiarios con ≥ 1 visita / registrados |
| Avance de visitas | visitas realizadas / (registrados × 8) |
| Completaron 8 visitas | beneficiarios con 8 visitas distintas |
| Hb inicial / actual | primera / última Hb medida de cada beneficiario (en el rango de fechas) |
| % anemia actual | con anemia en la última Hb / con al menos una Hb |
| % sale de anemia | con anemia inicial y sin anemia actual / con anemia inicial (solo quienes tienen ≥ 2 Hb) |
| % mejora | aumento ≥ 0.5 g/dL / con ≥ 2 Hb (umbral en `MEJORA_MIN_GDL`) |
| Hb promedio por visita Vn | promedio de Hb de todas las visitas número n |
| Agua segura | `vis_agua_segura` = "Agua tratada" o "Agua hervida" |
| Alimentos con hierro adecuados | hígado, bazo o sangrecita "a) todos los días" o "b) 3 a 5 veces por semana" |
| Adherencia al suplemento | visitas con `vis_consume_sup` = Sí / visitas con respuesta; adherencia alta = Sí en ≥ 75 % de sus visitas |
| Asistencia a sesiones | beneficiarios con ≥ 1 fila en sesion_demostrativa / registrados |
| Atrasado (alerta) | < 8 visitas y última visita (o registro) hace más de 30 días |
| Hb sin mejora (alerta) | ≥ 2 Hb, sigue con anemia y subió menos de 0.5 g/dL |

**Impacto**: compara primera vs última visita en agua segura, suplemento y alimentos; vivienda saludable compara la ficha de `datos_viviendas` con la última visita. Además, el cambio promedio de Hb entre quienes tienen y no tienen cada factor (mayoría de sus visitas). Es descriptivo: con pocos casos no demuestra causa.

**Revisar datos**: edad 5-10 años o vacía, DNI de prueba (99999999), DNI repetido, centro poblado fuera del catálogo, visitas de DNI no registrados, visita repetida o sin número, Hb fuera de 3-20 g/dL.

## 4. Pantallas

Filtros (arriba, siempre visibles): ámbito (todo el distrito / capital / solo anexos / un centro poblado; solo se listan centros con beneficiarios), tipo de beneficiario, agente, rango de fechas de visita.

| Pestaña | Contenido |
|---|---|
| Resumen | Frase automática; KPIs; semáforo frente a metas; beneficiarios por localidad (niños/gestantes); suplementos entregados (DESCRIPCIÓN · CANTIDAD · PRODUCTO); barras por nº de visitas; avance y tabla por centro |
| Beneficiarios | Gráfico de resultados y ranking por visitas (datos personales, Hb, resultado, por qué); buscador |
| Resultados | Hb inicial vs actual, % sale de anemia, % mejora; severidad inicial vs actual (apilado); anemia por edad, centro poblado y sexo; tabla por alias |
| Evolución | **Gráfico principal**: Hb promedio V1-V8, línea de corte de la norma (10.9 de 6 a 23 meses), barras rojas bajo el corte y verdes encima; % anemia por severidad por visita; línea individual por alias |
| Impacto | Prácticas clave primera vs última visita; cambio de Hb por factor; adherencia y motivos de no consumo; sesiones demostrativas |
| Agentes | Visitas por agente y por mes; tabla con atrasados |
| Alertas | Anemia severa, Hb sin mejora, sin visita reciente |
| Revisar datos | Registros con problemas de calidad |

Cada gráfico y cada tabla tiene botones **PNG**, **Excel** y **CSV** (separador `;`).

## 5. Resultado con el Excel de ejemplo (prueba)

18 niños/as, 35 visitas (24.3 % de avance), 0 con 8 visitas. Solo 5 tienen Hb de tamizaje en 2 o más visitas: Hb promedio 9.1 → 10.8 g/dL, 3 de 4 salieron de anemia. 3 registros por revisar: DNI 99999999 (Camila) y 2 visitas de DNI que no están en datos_personales.

## 6. Agregado en la versión 2 (dic. 2026)

- **Semáforo** (`METAS` en config.js). Anemia en niños/as de 6 a 35 meses: verde ≤ 19 % (meta 2021 del Plan Nacional 2017-2021), ámbar hasta 43.6 % (línea de base 2016), rojo encima. Gestantes: el Plan no fija meta; verde ≤ 19 %, ámbar hasta 27.9 % (ENDES 2016). Cobertura (90/70 %) y avance de visitas (75/50 %) son metas del programa, editables.
- **Suplementos**: columnas `suplementos_entregados` (Papillas/Chocolates) y `suplementos_cantidad` en Visitas. Por producto y grupo (niños/as < 1 año, ≥ 1 año, gestantes): beneficiarios distintos y suma entregada. En 0 si no hay columnas.
- **Hojas tolerantes**: nombre normalizado (mayúsculas, tildes, alias como `Presonal_responsable`) o reconocimiento por columnas.
- **Fechas**: si los textos del libro son mes/día, las fechas que el Sheet convirtió con día ≤ 12 se invierten. Validado con el Excel de Uchiza: 141 de 142 visitas quedan con fecha ≤ a su registro.
- **Revisar datos**: nueva regla "fecha de visita posterior a la fecha de registro".
- Frase automática por pestaña, cuadrícula en todas las tablas, informe PDF con todas las pestañas y filtros, hora de última actualización.

## 7. Resultado con el Excel de ejemplo de Uchiza (prueba)

77 beneficiarios (76 niños/as, 1 gestante) en 26 de los 105 centros poblados del catálogo; 142 visitas leídas, 135 válidas (21.9 % de avance). 22 con 2 o más Hb: 10.6 → 10.9 g/dL; 10 de 18 salieron de anemia. Anemia actual 30.8 % (34.8 % en 6-35 meses). 10 registros por revisar.

## 8. Agregado en la versión 3 (22 dic. 2026): beneficiario

- **Filtro Beneficiario**: orden por visitas (mayor a menor), desempate por última visita más reciente. Respeta los demás filtros. Si un alias se repite se agrega el centro poblado.
- **Resultado** (primera vs última Hb): Sale de anemia · Sin anemia · Sigue con anemia · Pasó a anemia · Falta 2.ª Hb · Sin Hb.
- **Por qué**: suplemento, alimentos con hierro, agua segura y vivienda saludable cuentan "a favor" si se cumplieron en la mitad o más de las visitas con respuesta; si no, "faltó". Sesión demostrativa: asistió o no; "Sin dato" si la localidad no registra sesiones. Se agrega el motivo de no tomar el suplemento y si tiene menos de la mitad de las visitas.
- Es una descripción de lo registrado, **no prueba la causa**. Si salió de anemia con menos de 0.5 g/dL de aumento, se pide confirmar con otra medición.

## 9. Agregado en la versión 4 (22 dic. 2026): tablero Seguimiento

Interruptor Impacto | Seguimiento en la misma página. Los indicadores anteriores no cambian. Cálculo en `seguir()` de `js/logica.js`.

| Indicador | Fórmula |
|---|---|
| Cascada | registrados → con ≥ 1 visita → con Hb → anemia en la 1.ª Hb → sin anemia en la última Hb (mismas reglas que Impacto) |
| Hb al día | días desde la última Hb ≤ plazo + 7. Plazo según edad actual (edad de registro + tiempo transcurrido) o, con anemia, 30 días (gestante 28). En los 6 meses de tratamiento manda el control que venza antes. Menores de 6 meses sin Hb no se cuentan |
| Control de 1, 2, 3 y 6 meses | hay una Hb entre los días 20-45, 46-74, 75-120 y 165-210 desde la primera Hb con anemia. El de 2 meses, solo hasta los 35 meses. % = hechos / a quienes ya les tocaba |
| Completó el tratamiento | ≥ 180 días, última Hb normal medida desde el día 165 y suplemento en ≥ 50 % de las visitas con respuesta |
| Lista semanal | un renglón por persona: 1 severa · 2 sin mejora o no toma suplemento · 3 sin Hb o vencida · 4 atrasado o le toca control · 5 vence en 7 días |

Con los Excel de ejemplo al 22/12/2026: Uchiza 77 → 64 → 26 → 18 → 10, Hb al día 24 de 76. Santa Lucía 18 → 18 → 5 → 4 → 3, Hb al día 5 de 18.
Efecto de usar los cortes de la NTS 213 con ajuste por altitud: anemia actual en Uchiza de 8 a 6 de 26; en Santa Lucía sin cambio (1 de 5).

## 10. Agregado en la versión 5 (27 dic. 2026): hoja Alimentos

- `Code.gs` agrega `entregasAlimentos`, `entregasPorNino` y `columnasAlimentos` al JSON (versión 5). La hoja `Alimentos` ya no puede confundirse con `consumo_alimentos`. Sus fechas se leen siempre día/mes/año, sin la corrección de los formularios.
- `entregasDe()` da la situación de cada persona: Al día · Toca ahora · Atrasada · Falta último tamizaje · Tamizaje final hecho.
- `mediciones()` agrega el último tamizaje a las Hb de la persona solo si está lleno. Si coincide con la última visita no se cuenta dos veces. Si sin él no había otra Hb, la inicial es `alim_hb_inicial`; antes de eso, esa Hb inicial se muestra en Alimentos y no entra en los porcentajes generales.
- Un último tamizaje sin fecha no entra cuando se filtra por fechas.
- Santa Lucía, Excel del 12/12 más las 20 filas de Alimentos: 12 niños/as registrados, 23 entregas, 69 papillas, 4 con las 3 entregas, 8 atrasados al 27/12. Otros 8 (13 entregas, 39 papillas) no estaban en datos_personales de ese Excel.

## 11. Agregado en la versión 5.1 (28 dic. 2026): impacto de los alimentos

- `impactoAlimentos()` en `js/logica.js`. Caso = niño/a con Hb inicial de la hoja y una Hb posterior a la primera entrega (la del mismo día no cuenta). Cambio = Hb posterior − Hb inicial; se informa media y desviación estándar.
- Entregas = las recibidas hasta la fecha de la Hb posterior; si esa Hb no tiene fecha, hasta la fecha de referencia. Con atraso = intervalo > 37 días o entrega pendiente ya vencida. Sin entregas o con alguna sin fecha: fuera de Puntualidad.
- % que sale = sin anemia al final / con anemia al inicio. `MIN_CASOS` se aplica por separado a la media (niños/as) y al % (con anemia inicial).
- No hay grupo de comparación ni prueba estadística: los grupos difieren en edad, hierro, tiempo entre mediciones y Hb inicial (quien empieza más bajo tiende a subir más).
- Si la API publicada es anterior a la 5, el Resumen ya no muestra ceros sino el aviso con los pasos para republicar. `doGet` devuelve la versión publicada.

## 12. Agregado en la versión 5.2 (28 dic. 2026): qué influyó

- `practicasDe()` es la única regla de cumplimiento: la usan la ficha, el ranking y `influencia()`. Visitas: cumple con las 8, contando todas las recibidas (decisión de Julio). Con dos Hb, las entregas se cuentan hasta la última Hb (la del mismo día no cuenta). Sin segunda Hb, lo que aún no llega al mínimo queda "en curso", no como falta, salvo entrega atrasada.
- `influencia()` compara medias del cambio de Hb con la prueba de Welch al 99 %, porque se prueban unos 8 factores a la vez. Sin 10 casos por grupo no concluye. No ajusta por Hb inicial, edad ni tiempo entre mediciones: con el número actual de casos un modelo sería inestable.
- % por centro poblado: en visitas y entregas el denominador son todas las personas; en las prácticas, solo quienes tienen respuesta.
- `mediciones()` antepone la Hb inicial de Alimentos si la única Hb de visita es posterior a la primera entrega. `cambio` se redondea a 2 decimales (11.3 − 10.8 = 0.5 cuenta como mejora).
- Con los Excel del 12-13/12 (sin hoja Alimentos): Uchiza 22 personas con dos Hb, Santa Lucía 5. Ningún factor llega a 10 casos en ambos grupos.
