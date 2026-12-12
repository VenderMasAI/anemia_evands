# Dashboard de anemia · Santa Lucía

Página web que lee el Google Sheet de Santa Lucía y muestra indicadores de anemia. Diseño y fórmulas en [DISENO.md](DISENO.md).

```
santa-lucia/
├── index.html            página del dashboard
├── css/estilos.css
├── js/config.js          ← aquí va la URL de Apps Script y los parámetros
├── js/logica.js          cálculo de indicadores
├── js/app.js             pantallas, gráficos y descargas
└── apps-script/Code.gs   ← se copia en el editor de Apps Script del Sheet
```

---

## Paso 1 · Preparar el Google Sheet

1. Abra el Google Sheet de Santa Lucía. Debe tener las hojas: `datos_personales`, `visitas`, `datos_viviendas`, `consumo_alimentos`, `sesion_demostrativa`, `personal_responsable` y `santa_lucia` (mismos nombres que el Excel de ejemplo).
2. No cambie los nombres de las columnas de la fila 1 (sí puede cambiar su orden).
3. Opcional: agregue en `datos_personales` las columnas `dat_sexo` y `dat_semanas_gestacion` para activar el análisis por sexo y el corte de 10.5 en gestantes del 2.º trimestre.

## Paso 2 · Instalar el Apps Script

1. En el Sheet: **Extensiones → Apps Script**.
2. Borre el contenido de `Código.gs` y pegue todo el archivo `apps-script/Code.gs`. Guarde (ícono de disquete). Ponga de nombre al proyecto "API Anemia Santa Lucía".
3. Arriba, en el selector de funciones, elija **configurarSal** y pulse **Ejecutar**. Google pedirá permisos: *Revisar permisos → su cuenta → Configuración avanzada → Ir a API Anemia (no seguro) → Permitir*. Esto crea la SAL que anonimiza los DNI.
4. Vaya a **⚙ Configuración del proyecto → Propiedades del script → Agregar propiedad**:
   - Propiedad: `CLAVE` · Valor: la contraseña del equipo (ej. una frase larga). Guarde.
   - No borre ni cambie la propiedad `SAL` (si cambia, cambian los códigos anónimos).
5. Opcional: ejecute **probarLectura** y revise en *Registro de ejecución* cuántos beneficiarios y visitas lee.

## Paso 3 · Publicar el Apps Script como aplicación web

1. **Implementar → Nueva implementación**. En el engranaje elija **Aplicación web**.
2. Descripción: "v1". **Ejecutar como: Yo**. **Quién tiene acceso: Cualquier usuario** (la contraseña la valida el script).
3. Pulse **Implementar** y copie la **URL de la aplicación web** (termina en `/exec`).
4. Pruebe la URL en el navegador: debe decir `API del dashboard de anemia activa`.
5. Abra `js/config.js` y pegue la URL en `API_URL`:
   ```js
   API_URL: 'https://script.google.com/macros/s/AKfy..../exec',
   ```

> **Si cambia el Code.gs más adelante**: *Implementar → Administrar implementaciones → lápiz → Versión: Nueva versión → Implementar*. Así la URL no cambia. Si crea una "Nueva implementación", la URL cambia y hay que actualizar `config.js`.

> **Para cambiar la contraseña**: edite la propiedad `CLAVE`. Tiene efecto inmediato, sin volver a implementar.

## Paso 4 · Subir a GitHub y activar GitHub Pages

1. En GitHub cree el repositorio **Anemia** (puede ser público: no contiene datos ni la contraseña).
2. Suba la carpeta `santa-lucia/` completa (y `uchiza/` cuando exista). Desde la web: *Add file → Upload files* y arrastre la carpeta. O con git:
   ```bash
   git clone https://github.com/SU_USUARIO/Anemia.git
   cp -r santa-lucia Anemia/
   cd Anemia && git add . && git commit -m "Dashboard Santa Lucía" && git push
   ```
3. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: main / (root) → Save**.
4. En 1-2 minutos el dashboard queda en:
   `https://SU_USUARIO.github.io/Anemia/santa-lucia/`
5. Abra la dirección, escriba la contraseña del equipo y listo. Comparta solo el enlace y la contraseña con el equipo.

## Uso diario

- Los agentes siguen llenando el Sheet. En el dashboard pulse **Actualizar datos** para traer lo último.
- La contraseña queda guardada solo mientras la pestaña esté abierta (se borra al cerrarla o con **Salir**).
- Parámetros en `js/config.js`: días para alerta de visita (`DIAS_SIN_VISITA`), mejora mínima (`MEJORA_MIN_GDL`), fuente de Hb (`FUENTE_HB`).

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| Falta configurar API_URL | Pegue la URL `/exec` en `js/config.js` y vuelva a subir el archivo |
| No se pudo conectar con la API | Revise que el acceso sea "Cualquier usuario" y que la URL termine en `/exec` |
| La API no está configurada | Falta ejecutar `configurarSal` o crear la propiedad `CLAVE` |
| Demasiados intentos | 10 contraseñas erradas seguidas: espere 10 minutos |
| Un niño no aparece | Revise la pestaña **Revisar datos** (edad 5-10 años, DNI sin registro, etc.) |
