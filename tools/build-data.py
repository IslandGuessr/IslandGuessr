import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://services7.arcgis.com/yvCbn3q8PPtPLZIM/arcgis/rest/services/island_20240509/FeatureServer/0'

def simplify(points, tolerance):
    if len(points) < 3: return points
    a, b = points[0], points[-1]
    dx, dy = b[0]-a[0], b[1]-a[1]
    def dist(p):
        t = max(0, min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy))) if dx or dy else 0
        return math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy)
    i = max(range(1, len(points)-1), key=lambda i: dist(points[i]))
    if dist(points[i]) <= tolerance: return [a, b]
    return simplify(points[:i+1], tolerance)[:-1] + simplify(points[i:], tolerance)


def record(feature):
    props = feature['properties']
    geom = feature['geometry']
    polygons = geom['coordinates']
    if geom['type'] == 'Polygon':
        polygons = [polygons]
    rings = [ring for poly in polygons for ring in poly]
    xs, ys = zip(*(point for ring in rings for point in ring))
    lat, lon = (max(ys)+min(ys))/2, (max(xs)+min(xs))/2
    k = math.cos(math.radians(lat))
    w, h = (max(xs)-min(xs))*k, max(ys)-min(ys)
    scale = min(430/w, 285/h)
    path = ''
    for ring in rings:
        points = simplify([(300+(x-lon)*scale*k,210-(y-lat)*scale) for x,y in ring], .65)
        if len(points) >= 4:
            path += 'M'+'L'.join(f'{x:.1f},{y:.1f}' for x,y in points[:-1])+'Z'
    name = props['islandName'].strip()
    code = props['FCODE'].strip()
    category = props['category'].strip()
    if category == 'l':
        category = ''
    atoll = props['atoll']
    dv = props['islandNa_1'].strip()
    assert path and not set('<>&').intersection(name+code+category+atoll+dv)
    return dict(id=code, name=name, dv=dv, atoll=atoll, category=category,
                lat=round(lat,6), lon=round(lon,6), span=round(max(w,h)*111.2,3),
                aliases=[code,dv], path=path, source=SOURCE+'/query?where=OBJECTID%3D'+str(feature['id'])+'&returnGeometry=false&outFields=*&f=pjson',
                area=props['Area_ha'], capital=props['capital']=='Y',
                usage=props['Usage'].strip().replace('Managment','Management'))


def add_facts(rows):
    for region in sorted({r['atoll'] for r in rows}):
        members = sorted((r for r in rows if r['atoll']==region), key=lambda r:-r['area'])
        capital, = [r for r in members if r['capital']]
        for rank, row in enumerate(members, 1):
            area = row['area']
            assert area > 0 and not set('<>&').intersection(row['usage'])
            row['size'] = f'{area*10000:,.0f} m²' if area < 1 else f'{area:,.1f} ha'
            row['rank'] = rank
            row['total'] = len(members)
            if row is capital:
                row['fact'] = ('Malé is the capital of the Maldives.' if region=='MLE'
                               else f"{row['name']} is listed as the capital of {region}.")
                continue
            # Great-circle distance and initial bearing between outline midpoints.
            a, b = map(math.radians, (capital['lat'],row['lat']))
            dl = math.radians(row['lon']-capital['lon'])
            h = math.sin((b-a)/2)**2 + math.cos(a)*math.cos(b)*math.sin(dl/2)**2
            km = 12742*math.asin(math.sqrt(h))
            angle = math.atan2(math.sin(dl)*math.cos(b),
                               math.cos(a)*math.sin(b)-math.sin(a)*math.cos(b)*math.cos(dl))
            directions = 'north northeast east southeast south southwest west northwest'.split()
            direction = directions[round(angle*4/math.pi)%8]
            dist = f'{km*1000:.0f} m' if km < 1 else f'{km:.1f} km'
            subject = row['name'] or 'This island'
            row['fact'] = f"{subject} lies about {dist} {direction} of {capital['name']}."


def coastlines(features):
    # Store every vertex in millionths of a degree, delta encoded per ring.
    result = {}
    for feature in features:
        geometry = feature['geometry']
        polys = geometry['coordinates']
        if geometry['type'] == 'Polygon':
            polys = [polys]
        rings = []
        for poly in polys:
            for ring in poly:
                assert ring[0] == ring[-1]
                prev_x = prev_y = 0
                deltas = []
                for lon, lat in ring[:-1]:
                    x,y = round(lon*1e6),round(lat*1e6)
                    deltas.extend([x-prev_x,y-prev_y])
                    prev_x,prev_y = x,y
                rings.append(deltas)
        result[feature['properties']['FCODE'].strip()] = rings
    return result


if __name__ == '__main__':
    with gzip.open(ROOT/'data/onemap.json.gz','rt') as stream:
        features = json.load(stream)
        rows = sorted(map(record,features),key=lambda r:r['id'])
    assert len(rows) == len({r['id'] for r in rows}) == 1560
    outlines = coastlines(features)
    assert outlines.keys() == {r['id'] for r in rows}
    (ROOT/'data/coasts.js').write_text(
        '// OneMap Maldives. See data/README.md.\nwindow.COASTS = '+
        json.dumps(outlines,separators=(',',':'))+';\n',encoding='utf8')
    add_facts(rows)
    data = json.dumps(rows,ensure_ascii=False,separators=(',',':'))
    (ROOT/'data/islands.js').write_text('// Source: Maldives Geomatics Department, OneMap. See data/README.md.\nwindow.ISLANDS = '+data+';\n',encoding='utf8')
