#!/usr/bin/env python3
"""Manual rebuild of the Italian sports venue catalogue. Requires duckdb; no API key.
Example: python3 tools/build-overture-sports-catalogue.py --release 2026-11-18.0
Only places/overture-it.json is written. Review the diff, update the version in
v3.js and its cache version in v3.html, test and deploy through the normal release.
"""
import argparse,json,math,re,struct,unicodedata,urllib.request,xml.etree.ElementTree as ET
from pathlib import Path

def compact(raw,release):
    seen=set();places=[];providers=set()
    norm=lambda s:re.sub(r'[^a-z0-9]+',' ',unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower()).strip()
    for p in raw:
        a=p['address'];name=str(p['name'] or '').strip();city=str(a.get('locality') or '').strip()
        lat,lon=p['lat'],p['lon']
        if not name or not city or not all(isinstance(n,(int,float)) and math.isfinite(n) for n in [lat,lon]) or not(-90<=lat<=90 and -180<=lon<=180):continue
        if p.get('confidence') is not None and p['confidence']<0.75:continue
        key=(norm(name),round(lat,4),round(lon,4))
        if key in seen:continue
        seen.add(key)
        sources=sorted(set(s['dataset'] for s in p['sources'] if s.get('dataset')));providers.update(sources)
        region=str(a.get('region') or '').removeprefix('IT-');province='' if region.isdigit() else region
        places.append(dict(id=p['id'],name=name,address=str(a.get('freeform') or ''),city=city,province=province,postcode=str(a.get('postcode') or ''),lat=lat,lon=lon,sources=sources))
    places.sort(key=lambda p:(norm(p['name']),norm(p['city']),p['id']))
    if len(places)<1000:raise ValueError('Unexpected incomplete catalogue')
    if not any(p['name']=='Tennis Club Lecco' and p['city'].upper()=='LECCO' and 'GIOTTO' in p['address'].upper() for p in places):raise ValueError('Lecco coverage regression; review source release')
    return dict(version=1,release=release,notice='/places/NOTICE.txt',scope='Italian sports venues and sports-related named places; not a complete worldwide place directory',source='Overture Maps Foundation, theme=places/type=place',licences=['CDLA-Permissive-2.0','Apache-2.0','CC0-1.0'],providers=sorted(providers),places=places)

def download(release):
    import duckdb
    url='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
    prefix='release/'+release+'/theme=places/type=place/'
    from urllib.parse import urlencode
    root=ET.fromstring(urllib.request.urlopen(url+'?'+urlencode({'list-type':2,'prefix':prefix}),timeout=60).read())
    if root.findtext('{*}IsTruncated')=='true':raise ValueError('File listing truncated')
    urls=[url+e.text for e in root.findall('.//{*}Key') if e.text.endswith('.parquet')]
    if not urls:raise ValueError('Release not found')
    c=duckdb.connect();c.execute('INSTALL httpfs');c.execute('LOAD httpfs');c.execute('SET threads=4');c.execute('SET http_timeout=60')
    query="""SELECT id,names.primary,geometry,addresses,confidence,CAST(sources AS JSON) FROM read_parquet(?,hive_partitioning=true) WHERE bbox.xmin BETWEEN 6 AND 19 AND bbox.ymin BETWEEN 35 AND 48 AND list_contains(list_transform(addresses,lambda x: x.country),'IT') AND (regexp_matches(lower(names.primary),'(^|[^a-z])(tennis|padel|sport|sportivo|sportiva|sportivi|sportive|piscina|piscine|palasport|palazzetto|stadio|stadium|golf|rowing|canottieri|atletica|fitness)([^a-z]|$)') OR regexp_matches(CAST(taxonomy AS VARCHAR),'tennis|padel|sports_center|sports_club|recreation_center|swimming_pool|stadium|athletic_field|fitness_center|golf_course'))"""
    raw=[]
    for id,name,geom,addresses,confidence,sources in c.execute(query,[urls]).fetchall():
        endian='<' if geom[0]==1 else '>'
        if struct.unpack(endian+'I',geom[1:5])[0]!=1:raise ValueError('Expected source Point geometry')
        lon,lat=struct.unpack(endian+'dd',geom[5:21])
        raw.append(dict(id=id,name=name,lon=lon,lat=lat,address=next(a for a in addresses if a['country']=='IT'),confidence=confidence,sources=json.loads(sources) if sources else []))
    return raw

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--release',required=True);parser.add_argument('--raw',type=Path);args=parser.parse_args()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}\.\d+',args.release):raise ValueError('Invalid release')
    data=compact(json.loads(args.raw.read_text()) if args.raw else download(args.release),args.release)
    payload=(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n').encode()
    if len(payload)>20*1024*1024:raise ValueError('Static asset budget exceeded; shard before publishing')
    target=Path(__file__).resolve().parents[1]/'places/overture-it.json';target.parent.mkdir(exist_ok=True);target.write_bytes(payload)
    print(len(data['places']),'places;',len(payload),'bytes;',target)
