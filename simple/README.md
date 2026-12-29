# Dashboard sencillo: papillas y chocolates

Una sola página, de arriba a abajo: **1. El resultado** (3 números) → **2. Por centro poblado** → **3. Por beneficiario** → **4. Datos por corregir**.
El dashboard completo sigue igual en su dirección de siempre.

## Cómo subirlo a GitHub

1. Descomprima `dashboard-simple.zip`. Sale una carpeta llamada `simple`.
2. En GitHub abra el repositorio **anemia_evands** → *Add file → Upload files* y arrastre **la carpeta `simple` completa**. *Commit changes*.
3. En 1 o 2 minutos abra **https://vendermasai.github.io/anemia_evands/simple/** y entre con la misma contraseña.

No hay que tocar el Google Sheet, `Code.gs` ni `config.js`. La carpeta debe quedar **dentro** de `anemia_evands`, porque usa `js/config.js` y `js/logica.js` de ahí.

## Qué significa cada resultado

| Color | Resultado | Significa |
|---|---|---|
| Verde | Salió de anemia · Sigue sin anemia | su última Hb ya no es anemia |
| Amarillo | Mejoró, aún con anemia | la Hb subió 0.5 g/dL o más, pero aún tiene anemia |
| Rojo | Sigue igual · Bajó | con anemia y sin subir 0.5; "Bajó" = cayó 0.5 o más, o pasó a tener anemia |
| Gris | Falta Hb final · Falta Hb inicial | falta una medición para saberlo |

## Reglas usadas (supuestos)

- **Atendido**: recibió al menos una entrega de papillas o chocolates.
- **Entregas**: hoja Alimentos y, si las hay, las anotadas en Visitas, sin contar dos veces la misma.
- **Hb inicial**: la de la hoja Alimentos; si está vacía, la última de sus visitas hasta el día de la primera entrega.
- **Hb final**: el resultado final de la hoja Alimentos o, si no lo hay, la última Hb de una visita **posterior a la primera entrega**, aunque hayan pasado pocos días. Debajo del número sale su fecha, si existe.
- **"Mejoraron X de Y"**: Y son solo quienes empezaron con anemia y ya tienen Hb final.
- **Anemia**: corte de la NTS 213 con ajuste de 0.4 por altitud, igual que en el dashboard completo.
- Quien está en Alimentos pero no en `datos_personales` sale en la parte 4 y no se suma.
- Muestra lo que pasó después de las entregas; no prueba que fue solo por las papillas y los chocolates.

Prueba con datos inventados: `node pruebas/prueba_simple.js` (en la carpeta `anemia_evands`).
