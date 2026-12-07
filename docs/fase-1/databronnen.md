# Databronnen en voorwaarden (stand 4 december 2026)

| Bron | Wat | Toegang | Kosten | Voorwaarden en gevolgen | Bron |
| --- | --- | --- | --- | --- | --- |
| Funda / Funda in Business | Aanbod, vraagprijs, kenmerken | Geen publieke API | n.v.t. | Gebruiksvoorwaarden verbieden scrapen, dataminen en verveelvoudigen zonder voorafgaande schriftelijke toestemming. **Niet automatisch ophalen.** Gebruiker levert advertentie aan; toestemming vragen voor koppeling. | [Gebruiksvoorwaarden](https://fundainbusiness.nl/gebruiksvoorwaarden/funda_nv_gebruiksvoorwaarden_3) |
| BAG via PDOK (OGC API Features) | Adres, bouwjaar, oppervlakte, gebruiksdoel | Open, zonder sleutel | Gratis | Publiek domein. Geschikt voor opzoeken per adres. | [data.overheid.nl](https://data.overheid.nl/dataset/10491-bag) |
| BAG API Individuele Bevragingen (Kadaster) | Zelfde, actueler | API-sleutel | Gratis | Niet bedoeld voor bulkbevragingen; voor bulk de BAG Geopackage of het BAG-extract gebruiken. | [INSPIRE-metadata](https://inspire-geoportal.ec.europa.eu/srv/api/records/aa3b5e6e-7baa-40c0-8972-3353e927ec2f) |
| EP-Online (RVO) | Geregistreerd energielabel | API-sleutel | Gratis | Bij aanvraag worden organisatienaam, type, e-mail en KvK-nummer gevraagd. Zonder KvK-nummer: label handmatig opzoeken op ep-online.nl. | [Voorwaarden](https://apikey.ep-online.nl/Home/TermsOfUse) |
| CBS wijk- en buurtcijfers | Buurtkenmerken | Open data | Gratis | Hergebruik toegestaan met bronvermelding. | cbs.nl (fase 3 controleren) |
| Omgevingsloket (DSO) | Regels omgevingsplan per locatie | Publieke API's | Gratis | Fase 4. | developer.overheid.nl (fase 4 controleren) |
| Kadaster (koopsommen, eigendom) | Transacties | Per bevraging | Betaald | Valt buiten budget EUR 0. | - |
| WOZ-waardeloket | WOZ-waarde | Website | Gratis | Niet voor bulkgebruik; gebruiker vult WOZ-waarde zelf in. | - |
| Betaalde marktdata (brainbay/NVM, modelwaarderingen) | Referenties, modelwaarde | Licentie | Betaald | Pas bij commerciele versie. | - |

## Besluiten voor het MVP (budget EUR 0)

1. BAG via PDOK zonder sleutel voor adres, bouwjaar en oppervlakte.
2. Energielabel: invullen door de gebruiker, met link naar ep-online.nl. EP-Online-API pas als er een KvK-nummer is.
3. WOZ-waarde: invullen door de gebruiker. Nodig voor WWS-punten en de opkoopbescherming-check.
4. Advertentiegegevens: gebruiker plakt tekst of vult in; vaste herkenningsregels voor prijs, m2, label en postcode. AI-extractie als optie, standaard uit.
