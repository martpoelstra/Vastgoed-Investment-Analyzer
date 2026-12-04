# Onafhankelijke controle rekenkern

`G1-onafhankelijk.xlsx` is een los Excel-model van testcasus G1 (Buy & Hold prive, box 3), opgebouwd met formules zonder code van de rekenkern te gebruiken. `compare_g1.ts` vergelijkt de uitkomsten.

Resultaat 4 december 2026 (rekenkern 0.1.0): eigen vermogen, totale winst na belasting, totaal box 3, maandcashflow jaar 1 en IRR komen tot op de cent overeen.

Opnieuw draaien:
```bash
python3 build_g1_excel.py G1-onafhankelijk.xlsx   # bouwt het model
# herberekenen met LibreOffice, waarden uitlezen naar JSON, daarna:
node compare_g1.ts g1_excel.json
```
