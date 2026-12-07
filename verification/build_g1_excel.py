"""Bouwt een onafhankelijk Excel-model van testcasus G1 met formules (los van de rekenkern)."""
import sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.comments import Comment

out = sys.argv[1]
wb = Workbook()
F = Font(name="Arial", size=10)
B = Font(name="Arial", size=10, bold=True)
BLUE = Font(name="Arial", size=10, color="0000FF")

inv = wb.active
inv.title = "Invoer"
rows = [
    ("Koopsom", 265000, "EUR"), ("WOZ-waarde", 255000, "EUR"), ("Overdrachtsbelasting", 0.08, "fractie"),
    ("Kosten koper (notaris, keuring, taxatie)", 2700, "EUR"), ("Afsluitkosten lening", 2500, "EUR"),
    ("LTV", 0.7, "fractie"), ("Rente", 0.05, "jaar"), ("Looptijd lening (maanden)", 360, "maanden"),
    ("Huur per maand", 1150, "EUR"), ("Huurstijging", 0.03, "jaar"), ("Leegstand", 0.02, "fractie"),
    ("Exploitatiekosten per jaar", 3750, "EUR"), ("Indexatie kosten", 0.02, "jaar"),
    ("Waardegroei", 0.02, "jaar"), ("Verkoopkosten %", 0.015, "fractie"), ("Verkoopkosten vast", 500, "EUR"),
    ("Looptijd (maanden)", 120, "maanden"), ("Spaargeld box 3", 20000, "EUR"),
    ("Box 3 forfait banktegoeden", 0.0128, "2026, doorgetrokken"), ("Box 3 forfait overige bezittingen", 0.06, "2026, doorgetrokken"),
    ("Box 3 forfait schulden", 0.027, "2026, doorgetrokken"), ("Box 3 tarief", 0.36, "2026, doorgetrokken"),
    ("Heffingsvrij vermogen (2027 e.v.)", 60098, "2027, doorgetrokken"), ("Schuldendrempel", 3800, "2026, doorgetrokken"),
]
inv["A1"], inv["B1"], inv["C1"] = "Post", "Waarde", "Eenheid / bron"
for c in ("A1", "B1", "C1"): inv[c].font = B
name = {}
for i, (k, v, u) in enumerate(rows, start=2):
    inv.cell(i, 1, k).font = F
    c = inv.cell(i, 2, v); c.font = BLUE
    if isinstance(v, float) and v < 1: c.number_format = "0.00%"
    else: c.number_format = "#,##0"
    inv.cell(i, 3, u).font = F
    name[k] = f"Invoer!$B${i}"
inv.cell(len(rows) + 3, 1, "Bron tarieven: parameters/nl.json in de repository. Fictieve casus G1 (docs/fase-1/testcasussen.md).").font = F
# leegwaarderatiotabel
t0 = len(rows) + 5
inv.cell(t0, 1, "Leegwaarderatio: huur/WOZ meer dan").font = B; inv.cell(t0, 2, "Percentage").font = B
lw = [(0, .73), (0.01, .79), (0.02, .84), (0.03, .90), (0.04, .95), (0.05, 1.0)]
for j, (a, p) in enumerate(lw, start=1):
    inv.cell(t0 + j, 1, a).font = BLUE; inv.cell(t0 + j, 2, p).font = BLUE
lw_lo = f"Invoer!$A${t0+1}:$A${t0+6}"; lw_p = f"Invoer!$B${t0+1}:$B${t0+6}"
inv.column_dimensions["A"].width = 42; inv.column_dimensions["B"].width = 14; inv.column_dimensions["C"].width = 22

N = name
ms = wb.create_sheet("Maanden")
hdr = ["Maand", "Jaar", "Kalendermaand", "Huur", "Leegstand", "Kosten", "Rente", "Aflossing", "Restschuld", "Investering", "Lening", "Verkoop", "Box 3", "Kasstroom EV"]
for j, h in enumerate(hdr, 1): ms.cell(1, j, h).font = B
pmt = f"PMT({N['Rente']}/12,{N['Looptijd lening (maanden)']},-{N['LTV']}*{N['Koopsom']})"
for m in range(0, 121):
    r = m + 2
    ms.cell(r, 1, m)
    ms.cell(r, 2, f"=2026+INT((A{r}+5)/12)")     # levering juni 2026
    ms.cell(r, 3, f"=MOD(A{r}+5,12)+1")
    if m == 0:
        for col in "DEFGH": ms[f"{col}{r}"] = 0
        ms[f"I{r}"] = f"={N['LTV']}*{N['Koopsom']}"
        ms[f"J{r}"] = f"={N['Koopsom']}*(1+{N['Overdrachtsbelasting']})+{N['Kosten koper (notaris, keuring, taxatie)']}+{N['Afsluitkosten lening']}"
        ms[f"K{r}"] = f"=I{r}"
        ms[f"L{r}"] = 0
    else:
        ms[f"D{r}"] = f"={N['Huur per maand']}*(1+{N['Huurstijging']})^INT((A{r}-1)/12)"
        ms[f"E{r}"] = f"=D{r}*{N['Leegstand']}"
        ms[f"F{r}"] = f"={N['Exploitatiekosten per jaar']}*(1+{N['Indexatie kosten'] })^INT((A{r}-1)/12)/12"
        ms[f"G{r}"] = f"=I{r-1}*{N['Rente']}/12"
        ms[f"H{r}"] = f"={pmt}-G{r}"
        ms[f"I{r}"] = f"=I{r-1}-H{r}"
        ms[f"J{r}"] = 0; ms[f"K{r}"] = 0
        ms[f"L{r}"] = (f"=IF(A{r}={N['Looptijd (maanden)']},{N['Koopsom']}*(1+{N['Waardegroei']})^({N['Looptijd (maanden)']}/12)*(1-{N['Verkoopkosten %']})-{N['Verkoopkosten vast']}-I{r},0)")
    # box 3 uit tabblad Box3: geboekt in december, of in de laatste maand als het jaar daar niet meer in valt
    ms[f"M{r}"] = (f"=IF(A{r}={N['Looptijd (maanden)']},SUMIFS(Box3!$J:$J,Box3!$A:$A,\">=\"&B{r}),"
                   f"IF(C{r}=12,SUMIFS(Box3!$J:$J,Box3!$A:$A,B{r}),0))")
    ms[f"N{r}"] = f"=D{r}-E{r}-F{r}-G{r}-H{r}-J{r}+K{r}+L{r}-M{r}"
    for col in "DEFGHIJKLMN": ms[f"{col}{r}"].number_format = "#,##0.00"

bx = wb.create_sheet("Box3")
bh = ["Jaar", "Maand voor peildatum", "WOZ", "Jaarhuur jan", "Ratio", "Waarde woning", "Schuld", "Belasting met", "Belasting zonder", "Box 3 project"]
for j, h in enumerate(bh, 1): bx.cell(1, j, h).font = B
def tax(S, P, D):
    sch = f"MAX(0,{D}-{N['Schuldendrempel']})"
    rend = f"({S}*{N['Box 3 forfait banktegoeden']}+{P}*{N['Box 3 forfait overige bezittingen']}-{sch}*{N['Box 3 forfait schulden']})"
    rg = f"({S}+{P}-{sch})"
    return f"IF({rg}>0,MAX(0,{rend}*MAX(0,{rg}-{N['Heffingsvrij vermogen (2027 e.v.)']})/{rg}),0)*{N['Box 3 tarief']}"
for i, y in enumerate(range(2027, 2037)):
    r = i + 2
    bx[f"A{r}"] = y
    bx[f"B{r}"] = f"=(A{r}-2027)*12+6"
    bx[f"C{r}"] = f"={N['WOZ-waarde']}*(1+{N['Waardegroei']})^(A{r}-2026)"
    bx[f"D{r}"] = f"=INDEX(Maanden!$D:$D,B{r}+3)*12"
    bx[f"E{r}"] = f"=INDEX({lw_p},MAX(1,COUNTIF({lw_lo},\"<\"&D{r}/C{r})))"
    bx[f"F{r}"] = f"=C{r}*E{r}"
    bx[f"G{r}"] = f"=INDEX(Maanden!$I:$I,B{r}+2)"
    bx[f"H{r}"] = "=" + tax(N['Spaargeld box 3'], f"F{r}", f"G{r}")
    bx[f"I{r}"] = "=" + tax(N['Spaargeld box 3'], "0", "0")
    bx[f"J{r}"] = f"=H{r}-I{r}"
    for col in "CDFGHIJ": bx[f"{col}{r}"].number_format = "#,##0.00"
    bx[f"E{r}"].number_format = "0%"

u = wb.create_sheet("Uitkomst")
u["A1"] = "Uitkomst G1 (onafhankelijk Excel-model)"; u["A1"].font = B
items = [
    ("Eigen vermogen bij aankoop", "=-Maanden!N2"),
    ("Totale winst na belasting", "=SUM(Maanden!N2:N122)"),
    ("Totaal box 3", "=SUM(Maanden!M2:M122)"),
    ("Maandcashflow jaar 1 voor belasting", "=SUM(Maanden!D3:D14)/12-SUM(Maanden!E3:H14)/12"),
    ("IRR per maand", "=IRR(Maanden!N2:N122,0.005)"),
    ("IRR per jaar", "=(1+B6)^12-1"),
]
for i, (k, f) in enumerate(items, start=2):
    u.cell(i, 1, k).font = F; c = u.cell(i, 2, f); c.font = F
    c.number_format = "0.0000%" if "IRR" in k else "#,##0.00"
u.column_dimensions["A"].width = 40; u.column_dimensions["B"].width = 16
wb.save(out)
