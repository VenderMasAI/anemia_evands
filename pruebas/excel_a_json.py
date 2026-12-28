"""Convierte un Excel exportado del Google Sheet a JSON para las pruebas.
Uso: python3 pruebas/excel_a_json.py anemia.xlsx salida.json
Las celdas con fecha se guardan como {"$fecha": "aaaa-mm-dd"} (como las ve Apps Script)."""
import json, sys, datetime
import openpyxl

wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)
salida = {}
for ws in wb.worksheets:
    filas = []
    for fila in ws.iter_rows(values_only=True):
        filas.append([{"$fecha": c.strftime("%Y-%m-%d")} if isinstance(c, (datetime.datetime, datetime.date))
                      else ("" if c is None else c) for c in fila])
    salida[ws.title] = filas
with open(sys.argv[2], "w", encoding="utf-8") as f:
    json.dump(salida, f, ensure_ascii=False)
print("Hojas:", ", ".join(f"{k} ({len(v) - 1})" for k, v in salida.items()))
