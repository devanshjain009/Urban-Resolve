# India place index

Source [GeoNames](https://www.geonames.org/export/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adapted for Urban Resolve from the 24 December 2026 download. Attribution applies to the place index, not the separate municipal ward imports.

The file `india-places.json` contains 6,487 rows sorted by latitude. Each row has latitude, longitude, ASCII place name, optional second-level administrative name, and state or union territory.

To reproduce the extract, use [cities5000.zip](https://download.geonames.org/export/dump/cities5000.zip), [admin1CodesASCII.txt](https://download.geonames.org/export/dump/admin1CodesASCII.txt), and [admin2Codes.txt](https://download.geonames.org/export/dump/admin2Codes.txt). Filter to country IN, feature codes PPL, PPLC and PPLA variants with a matching state. Join ASCII administrative names using IN, admin1 and admin2 codes. Drop other fields, sort by latitude, then longitude, and write a JSON array. Newer releases may change the row count.

Outside imported boundary coverage, the registration lookup suggests the nearest included place within 10 km. This distance is a product heuristic. No exact municipal boundary, ward or proof of residence can be inferred from a place centre.
