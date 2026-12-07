# Testcasussen regio Groningen (fase 1)

Deze casussen worden de vaste testset van de rekenkern. Bedragen zijn **fictieve aannames** om het model te testen, geen echte advertenties. Vervang ze door echte Groningse advertenties zodra die beschikbaar zijn; de structuur blijft gelijk.

In fase 2 rekenen we elke casus twee keer door: met de rekenkern en met een los, handmatig Excel-model. Beide moeten tot op de euro gelijk uitkomen.

## Belangrijk lokaal gegeven

In de gemeente Groningen geldt opkoopbescherming voor bestaande woningen met een WOZ-waarde tot en met EUR 430.000 (behalve het gebied van de voormalige gemeente Ten Boer). Zonder vergunning mag zo'n woning de eerste vier jaar na inschrijving van de koop niet verhuurd worden. Bron: Huisvestingsverordening 2025, art. 41-49 ([CVDR739354](https://lokaleregelgeving.overheid.nl/CVDR739354)). De casussen zijn daarop gekozen.

## Algemene aannames (aanpasbaar per casus)

| Post | Waarde | Status |
| --- | --- | --- |
| Notaris levering + kadaster | EUR 1.500 | geschat |
| Notaris hypotheekakte | EUR 1.000 | geschat |
| Bouwkundige keuring | EUR 450 | geschat |
| Taxatie | EUR 750 | geschat |
| Aankoopmakelaar | geen | aanname |
| Leegstand | 2% van de bruto huur | geschat |
| Onderhoud | 1% van de koopsom per jaar | geschat |
| Beheer | zelf, EUR 0 | aanname |
| Verzekering opstal/verhuur | EUR 450 per jaar | geschat |
| Waardegroei | 2% per jaar (realistisch) | aanname |
| Huurgroei | binnen wettelijke maxima | parameter |

## Casussen

| Nr | Omschrijving | Strategie | Structuur | Kerninvoer | Wat de casus test |
| --- | --- | --- | --- | --- | --- |
| G1 | Tussenwoning in Ten Boer, 95 m2, label C | Buy & Hold | prive | koopsom EUR 265.000, levering 2026; verhuurhypotheek 70% LTV, 5,0%, annuitair 30 jaar; huur volgens WWS-punten | Basis Buy & Hold, box 3 forfait, DSCR, IRR |
| G2 | Gelijk aan G1, maar in een BV | Buy & Hold | bv | als G1; BV-kosten EUR 1.500 per jaar | Vpb, uitkering via box 2, vergelijking met G1 |
| G3 | Gelijk aan G1, levering januari 2027 | Buy & Hold | prive | als G1, levering 2027-01 | Overdrachtsbelasting 8% tegenover 7% (wetsvoorstel) |
| G4 | Gelijk aan G1, maar label F | Buy & Hold | prive | verduurzaming naar D vóór 2029: EUR 18.000 | Verduurzamingsplicht, WWS-aftrekpunten, huur voor en na |
| G5 | Appartement Groningen-stad, WOZ EUR 450.000, label B | Buy & Hold | prive | koopsom EUR 460.000; huur rond de liberalisatiegrens | Grens 186 punten: middenhuur versus vrije sector |
| G6 | Tussenwoning Groningen-stad, WOZ EUR 310.000, label F | Buy, Renovate & Sell | prive | koopsom EUR 300.000; renovatie EUR 45.000; verkoop na 12 maanden voor EUR 375.000; overbruggingsfinanciering 80%, 6,0% | Opkoopbescherming blokkeert verhuur; BRS als alternatief; box 3 bij korte looptijd |
| G7 | Woning Groningen-stad op de grens | Buy & Hold | prive | WOZ EUR 429.000 en EUR 431.000 | Opkoopbescherming-check: onder de grens blokkeren, erboven niet |
| G8 | Aankoopprijs terugrekenen op G1 | Buy & Hold | prive | max eigen vermogen EUR 80.000; min cashflow EUR 150 per maand; min DSCR 1,2 | Bisectie, welke eis bindend is |

## Verwachte controles per casus

- Som van alle kasstromen = eindwinst na belasting.
- NPV bij de IRR = 0 (binnen EUR 1).
- Geen kostenpost dubbel: elke post komt precies een keer voor in het kostenregister.
- Elke gebruikte parameter staat in het rekenrapport met bron en status.
