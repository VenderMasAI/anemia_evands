# Dashboard de anemia · Santa Lucía y Uchiza (Tocache)

Una sola página web con un selector arriba: **Santa Lucía | Uchiza**. Cada localidad tiene su **propio Google Sheet** y su **propio Apps Script** (el mismo `Code.gs`, desplegado por separado). Los datos nunca se mezclan: al cambiar de pestaña se leen los de esa localidad. El equipo usa **una sola contraseña**.

Dirección: **https://vendermasai.github.io/anemia_evands/**

```
anemia_evands/
├── index.html              página del dashboard (raíz del repositorio)
├── css/estilos.css
├── js/config.js            ← URLs de Apps Script de cada localidad y metas del semáforo
├── js/logica.js            cálculo de indicadores
├── js/app.js               pantallas, gráficos, descargas e informe PDF
├── apps-script/Code.gs     ← se pega IGUAL en el Apps Script de cada Sheet
├── santa-lucia/index.html  redirige la dirección antigua (…/santa-lucia/) a la nueva
├── uchiza/index.html       abre directamente la pestaña Uchiza
├── pruebas/                pruebas con el Excel exportado del Sheet
└── DISENO.md               fórmulas y decisiones
```

---

## A. Subir la nueva versión a GitHub (repositorio VenderMasAI/anemia_evands)

1. Descomprima `anemia_evands.zip`.
2. En GitHub, en el repositorio **anemia_evands**: *Add file → Upload files* y arrastre **todo el contenido** de la carpeta (`index.html`, `css`, `js`, `apps-script`, `santa-lucia`, `uchiza`, `pruebas`, `README.md`, `DISENO.md`). Acepte reemplazar los archivos existentes. *Commit changes*.
3. GitHub Pages ya está activo (Settings → Pages → Branch main / root). En 1-2 minutos la página nueva queda en `https://vendermasai.github.io/anemia_evands/`.
4. La dirección antigua `…/anemia_evands/santa-lucia/` sigue funcionando: redirige a la nueva.

## B. Actualizar el Apps Script de Santa Lucía (recomendado)

El dashboard nuevo funciona con el script actual, pero el `Code.gs` nuevo agrega: búsqueda tolerante de hojas, lectura de suplementos, respuestas Y/N y corrección de fechas con día y mes invertidos.

1. Abra el Sheet de Santa Lucía → **Extensiones → Apps Script**.
2. Borre el contenido de `Código.gs` y pegue todo `apps-script/Code.gs`. Guarde.
3. **Implementar → Administrar implementaciones → lápiz ✏ → Versión: Nueva versión → Implementar**. Así la URL **no cambia**.

## C. Agregar Uchiza

Se hace con la cuenta de Google dueña del Sheet de Uchiza.

1. Abra el Google Sheet de Uchiza → **Extensiones → Apps Script**. Ponga de nombre al proyecto "API Anemia Uchiza".
2. Borre el contenido de `Código.gs` y pegue **todo** `apps-script/Code.gs` (el mismo archivo de Santa Lucía, sin cambios). Guarde.
3. En el selector de funciones elija **configurarSal** → **Ejecutar**. Acepte los permisos (*Revisar permisos → su cuenta → Configuración avanzada → Ir a API Anemia (no seguro) → Permitir*). Esto crea una SAL propia de Uchiza (distinta a la de Santa Lucía: está bien así).
4. **⚙ Configuración del proyecto → Propiedades del script → Agregar propiedad**:
   - Propiedad `CLAVE` · Valor: **la misma contraseña** que usa Santa Lucía (exactamente igual, con mayúsculas y espacios). Guarde.
5. Opcional: ejecute **probarLectura** y mire el *Registro de ejecución*: debe decir qué hojas encontró (ej. `Visitas`, `Presonal_responsable`, `Uchiza`) y cuántos beneficiarios y visitas lee.
6. **Implementar → Nueva implementación → ⚙ Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. **Implementar** y copie la URL (termina en `/exec`).
7. Pruebe la URL en el navegador: debe decir `API del dashboard de anemia activa`.
8. En `js/config.js`, en el bloque de Uchiza, pegue la URL:
   ```js
   { id: 'uchiza', nombre: 'Uchiza', API_URL: 'https://script.google.com/macros/s/AKfy..../exec', ALTITUD_MSNM: 544 }
   ```
9. Suba solo `js/config.js` al repositorio (*Add file → Upload files* dentro de la carpeta `js`). Listo: la pestaña Uchiza deja de decir "por configurar".

> Mientras `API_URL` de Uchiza esté vacía, la pestaña Uchiza muestra un aviso y Santa Lucía funciona normal.
> Si al abrir Uchiza dice "Contraseña incorrecta", la `CLAVE` del script de Uchiza no es igual a la de Santa Lucía.
> Para cambiar la contraseña del equipo: cambie `CLAVE` en **los dos** scripts.

## Hojas y columnas

El script reconoce las hojas aunque cambien mayúsculas, tildes o tengan errores conocidos:

| Tabla | Nombres aceptados (ejemplos) | Si el nombre no coincide, se reconoce por la columna |
|---|---|---|
| Datos personales | `datos_personales`, `Datos_personales` | `dat_dni` + `dat_pseudonimo` |
| Visitas | `visitas`, `Visitas` | `vis_dni` |
| Vivienda | `datos_viviendas`, `Datos_vivienda` | `viv_dni` |
| Consumo de alimentos | `consumo_alimentos`, `Consumo_alimentos` | `alim_dni` |
| Sesión demostrativa | `sesion_demostrativa` | `sesion_dat_dni` |
| Personal responsable | `personal_responsable`, `Presonal_responsable` | `resp_dni` |
| Centros poblados | `santa_lucia`, `Uchiza` (cualquier nombre) | `anda_codigo` + `anda_ccpp` |

No cambie los nombres de las columnas de la fila 1 (sí puede cambiar su orden).

### Suplementos entregados (nuevas columnas en la hoja Visitas)

Agregue en la hoja **Visitas** (de cada localidad) dos columnas al final:

| Columna | Valor por visita | Ejemplo |
|---|---|---|
| `suplementos_entregados` | `Papillas` o `Chocolates` (vacío si no se entregó) | Papillas |
| `suplementos_cantidad` | número de unidades entregadas en esa visita | 3 |

En la pestaña **Resumen** aparece la tabla **DESCRIPCIÓN | CANTIDAD | PRODUCTO**, por ejemplo "18 niños/as de 1 año a más que consumen papilla – 54 – Papillas". Se cuenta cada beneficiario una vez por producto y grupo (niños/as menores de 1 año, de 1 año a más, gestantes) y se suma la cantidad entregada en el periodo filtrado. Mientras no existan las columnas o no haya entregas, todo figura en 0.

### Opcionales en datos personales

`dat_sexo` (activa el análisis por sexo) y `dat_semanas_gestacion` (activa el corte de 10.5 g/dL en gestantes del 2.º trimestre).

### Fechas con día y mes invertidos

Si el formulario escribe las fechas como mes/día (ej. `11/24/2026`) y el Sheet está en formato día/mes, Google convierte `11/2/2026` en 11 de febrero. El script lo detecta y lo corrige solo, y avisa en el Resumen. Para evitarlo de raíz: en el Sheet, **Archivo → Configuración → Configuración regional = Estados Unidos**. (En el Excel de ejemplo de Uchiza se corrigieron 100 fechas.)

## Uso diario

- Entre con la contraseña del equipo y elija **Santa Lucía** o **Uchiza** arriba.
- **↻ Recargar datos** vuelve a leer el Google Sheet de la localidad abierta. Arriba se ve la hora de la última actualización y la fecha de la última visita registrada.
- **Imprimir informe (PDF)** arma un informe con todas las pestañas y los filtros aplicados; en la ventana de impresión elija *Guardar como PDF*.
- Filtro **Ámbito**: solo muestra los centros poblados y anexos que tienen beneficiarios (con su número entre paréntesis).
- Pestaña **Beneficiarios**: lista por alias con su avance (visitas de 8, Hb inicial y actual) y buscador.
- Cada gráfico se descarga en PNG; cada tabla en Excel o CSV.
- Metas del semáforo: `METAS` en `js/config.js`.

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| Uchiza "por configurar" | Falta pegar la URL `/exec` de Uchiza en `js/config.js` (paso C.8) |
| No se pudo conectar con la API | Revise que el acceso sea "Cualquier usuario" y que la URL termine en `/exec` |
| Contraseña incorrecta (solo en una localidad) | La propiedad `CLAVE` de ese script es distinta |
| La API no está configurada | Falta ejecutar `configurarSal` o crear la propiedad `CLAVE` |
| Demasiados intentos | 10 contraseñas erradas seguidas: espere 10 minutos |
| Un niño no aparece | Revise la pestaña **Revisar datos** (edad 5-10 años, DNI sin registro, fecha de visita posterior al registro, etc.) |

## Pruebas

```bash
pip install openpyxl
python3 pruebas/excel_a_json.py anemia_Uchiza.xlsx /tmp/uchiza.json
node pruebas/prueba_logica.js /tmp/uchiza.json "Uchiza"
```
