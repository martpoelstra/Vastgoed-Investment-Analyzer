# Vastgoed Investment Analyzer

Webapplicatie om Nederlandse vastgoedbeleggingen door te rekenen (Buy & Hold, Buy Renovate & Sell, later herontwikkeling) en interessante objecten te vinden (Deal Finder).

Het product- en ontwikkelplan staat in een Claude Doc: https://claude.ai/artifact/9dtFGebsvUGBitK2jUUpqD

## Status

Fase 1 (onderzoek en ontwerp) is afgerond. Fase 2 is gestart met de rekenkern in `packages/calc-core`: zonder externe afhankelijkheden, 19 tests (`node --test test/*.test.ts` vanuit die map, Node 22.18 of nieuwer) en een onafhankelijke Excel-controle in `verification/`.

### Fase 1

| Onderdeel | Bestand |
| --- | --- |
| Parameterbibliotheek (tarieven met bron, geldigheid, status) | `parameters/nl.json`, schema in `parameters/parameter.schema.json` |
| Lokale regels gemeente Groningen | `parameters/local/groningen.json` |
| Databronnen en voorwaarden | `docs/fase-1/databronnen.md` |
| Testcasussen Groningen | `docs/fase-1/testcasussen.md` |
| Databaseschema Supabase (met rijbeveiliging) | `supabase/migrations/20261204000000_init.sql` |

## Uitgangspunten

- Financiele berekeningen lopen via een eigen, testbare rekenkern met vaste formules. AI levert alleen invoer en toelichting.
- Elke tarief of wettelijke grens komt uit de parameterbibliotheek, met bron, geldigheidsdatum, status (geldend, aangekondigd, aangenomen, wetsvoorstel, voornemen) en controledatum.
- Elke berekening bewaart de versie van de rekenkern en de parameterset, zodat oude analyses reproduceerbaar blijven.
- Geen scraping van platforms die dat verbieden.
- Dit is een rekenhulpmiddel, geen fiscaal of juridisch advies.

## Database installeren

1. Open het Supabase-project, ga naar SQL Editor.
2. Plak de inhoud van `supabase/migrations/20261204000000_init.sql` en voer uit.
3. Zet in Vercel (Project Settings, Environment Variables) `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY`. Zet nooit de service_role-sleutel in de frontend of in deze repository.
