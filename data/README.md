# OneMap island snapshot

Source: Geomatics Department of Ministry of Infrastructure, Housing and Urban Development. [Data Usage License](https://readme.onemap.mv/pdf/Data%20Usage%20License.pdf). IslandGuessr is an independent game.

[OneMap Island layer](https://services7.arcgis.com/yvCbn3q8PPtPLZIM/arcgis/rest/services/island_20240509/FeatureServer/0) downloaded 2026-12-24. The two GeoJSON pages (WGS84, all fields, offsets 0 and 1000) matched all 1,560 object IDs returned by the layer. The snapshot is stored as onemap.json.gz. This is registry coverage at download time. Physical shorelines and land uses change.

All 1,560 outlines are available in the guide. Of these, 429 lack names in both scripts, including 427 uninhabited and two tourism records. They retain their FCODE and are excluded from name puzzles. Categories follow OneMap and do not establish current occupancy. The unclear category 'l' on LD0021 is left blank.

The local importer retains multipart geometry and simplifies rings for display. Coordinates are bounding-box midpoints. Span is the larger of approximate east-west width and north-south height. Water, sand and vegetation treatments are decorative. These outlines are unsuitable for navigation.

The older boundaries.raw.geojson and source-metadata.json are archived geoBoundaries materials under CC BY 4.0 and are no longer used by the game.

## Island facts

Mapped area comes from Area_ha. Regional rankings sort all records in the same OneMap atoll group by decreasing unrounded area, including unnamed records. Rank 1 is the largest. Category and usage are registry labels. Where the capital flag is set, the reveal identifies the capital. For other islands, it gives approximate great-circle distance and compass direction from that capital using outline midpoints. Northern, middle and southern distinguish same-name records within a region by latitude.

## Geographic map

The same local build produces data/coasts.js from all registry polygons. It records each ring as consecutive longitude and latitude differences in millionths of a degree, with the duplicate closing point omitted. The browser closes each ring and uses even-odd fill. The map retains 382,562 vertices, including interior rings and detached parts. The quiz uses separately simplified shapes.

The north-up map uses spherical Mercator. The scale bar estimates ground distance at the center latitude. At country scale, tiny features use dots and regional labels point to registered capitals. Pins refer to bounding-box centers and may fall offshore for irregular shapes. Dashes connect guesses in order and do not represent travel routes. The source documents land outlines only. Water colors are decorative and carry no depth or reef information.
