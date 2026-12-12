# Diseño del dashboard de anemia · Santa Lucía (Tocache)

## 1. Arquitectura

```
Google Sheet (formularios de los agentes)
      │  Apps Script (Code.gs): valida la contraseña, quita nombres y DNI, devuelve JSON
      ▼
Página estática (index.html + js/) en GitHub Pages: calcula indicadores, gráficos y descargas
```

- La contraseña del equipo vive en **Propiedades del script** (`CLAVE`), no en el HTML ni en GitHub.
- El DNI nunca sale del Sheet: se convierte en un código anónimo `SHA-256(SAL + DNI)` de 10 caracteres. Con él se unen las hojas.
- En pantalla solo aparece el **alias** (`dat_pseudonimo`) y el centro poblado. Los agentes sí aparecen con su nombre.

## 2. Columnas usadas

| Hoja | Columnas |
|---|---|
| datos_personales | dat_dni, dat_pseudonimo, dat_edad_paciente, dat_tipo_Edad, dat_centropoblado, dat_dni_agente, dat_fecha. Opcionales: **dat_sexo**, **dat_semanas_gestacion** (no existen hoy) |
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

**Anemia (MINSA, < 1 000 msnm, sin ajuste por altitud; Santa Lucía ≈ 500 msnm)**

| Grupo | Sin anemia | Leve | Moderada | Severa |
|---|---|---|---|---|
| Niños/as 6-59 meses | ≥ 11.0 | 10.0-10.9 | 7.0-9.9 | < 7.0 |
| Gestante | ≥ 11.0 | 10.0-10.9 | 7.0-9.9 | < 7.0 |
| Gestante 2.º trimestre (sem. 13-28)* | ≥ 10.5 | 10.0-10.4 | 7.0-9.9 | < 7.0 |

\* Solo si se agrega la columna `dat_semanas_gestacion`; si no, se usa 11.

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

Filtros (arriba, siempre visibles): ámbito (todo el distrito / Santa Lucía capital / solo anexos / un centro poblado), tipo de beneficiario, agente, rango de fechas de visita.

| Pestaña | Contenido |
|---|---|
| Resumen | KPIs de cobertura, avance, 8 visitas, anemia actual; barras de beneficiarios por nº de visitas; avance por centro poblado; tabla por centro |
| Resultados | Hb inicial vs actual, % sale de anemia, % mejora; severidad inicial vs actual (apilado); anemia por edad, centro poblado y sexo; tabla por alias |
| Evolución | **Gráfico principal**: Hb promedio V1-V8, línea de corte 11, barras rojas bajo el corte y verdes encima; % anemia por severidad por visita; línea individual por alias |
| Impacto | Prácticas clave primera vs última visita; cambio de Hb por factor; adherencia y motivos de no consumo; sesiones demostrativas |
| Agentes | Visitas por agente y por mes; tabla con atrasados |
| Alertas | Anemia severa, Hb sin mejora, sin visita reciente |
| Revisar datos | Registros con problemas de calidad |

Cada gráfico tiene botón **PNG** y cada tabla botones **Excel** y **CSV** (separador `;`).

## 5. Resultado con el Excel de ejemplo (prueba)

18 niños/as, 35 visitas (24.3 % de avance), 0 con 8 visitas. Solo 5 tienen Hb de tamizaje en 2 o más visitas: Hb promedio 9.1 → 10.8 g/dL, 3 de 4 salieron de anemia. 3 registros por revisar: DNI 99999999 (Camila) y 2 visitas de DNI que no están en datos_personales.
