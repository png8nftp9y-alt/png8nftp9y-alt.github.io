import json,zipfile,unicodedata,hashlib
from pathlib import Path
import argparse
parser=argparse.ArgumentParser(description="Build the server-only GeoNames IANA registry from downloaded official dumps")
parser.add_argument("--input-dir",type=Path,required=True)
parser.add_argument("--repo",type=Path,default=Path(__file__).resolve().parents[1])
args=parser.parse_args()

def norm(s):
 return ' '.join(''.join(c.lower() if c.isalnum() else ' ' for c in unicodedata.normalize('NFKD',s) if not unicodedata.combining(c)).split())
zones=[];countries={};aliases={};admins={};cities={};adminZones={}
for line in (args.input_dir/'timeZones.txt').read_text().splitlines()[1:]:
 f=line.split('\t')
 if len(f)<2:continue
 cc,z=f[:2]
 if z not in zones:zones.append(z)
 countries.setdefault(cc,[]).append(zones.index(z))
for line in (args.input_dir/'countryInfo.txt').read_text().splitlines():
 if line.startswith('#') or not line:continue
 f=line.split('\t')
 if len(f)<5:continue
 for name in [f[0],f[1],f[4]]:aliases[norm(name)]=f[0]
for code,iso in {'SUI':'CH','GER':'DE','AUT':'AT','LAT':'LV','NCA':'NI','CHI':'CL','CRO':'HR','SLO':'SI','BUL':'BG','GRE':'GR','NED':'NL','POR':'PT','DEN':'DK','ROM':'RO','TPE':'TW','MAS':'MY','INA':'ID','ESA':'SV','HON':'HN','CRC':'CR','PHI':'PH','VIE':'VN','ALG':'DZ','IRI':'IR','KSA':'SA','UAE':'AE','OMA':'OM','KUW':'KW','BAH':'BS','BER':'BM','PUR':'PR','IVB':'VG','ISV':'VI','ARU':'AW','ANT':'CW','GUA':'GT','URU':'UY','PAR':'PY','ZIM':'ZW','RSA':'ZA','BOT':'BW','ZAM':'ZM','SRI':'LK','NEP':'NP','BAN':'BD','CAM':'KH','MYA':'MM','BHU':'BT','MON':'MC','TAN':'TZ','TOG':'TG','MAD':'MG','HAI':'HT','FIJ':'FJ','LES':'LS','MAW':'MW','NIG':'NE','NGR':'NG','GBR':'GB','ENG':'GB','SCO':'GB','WAL':'GB','UK':'GB','great britain':'GB','united kingdom':'GB','czech republic':'CZ','czechia':'CZ','turkiye':'TR','turkey':'TR','republic of korea':'KR','south korea':'KR','chinese taipei':'TW','the netherlands':'NL','bosnia-herzegovina':'BA','usa':'US','united states of america':'US','reunion':'RE','netherlands':'NL','st vincent the grenadines':'VC','st vincent and the grenadines':'VC'}.items():aliases[norm(code)]=iso
for line in (args.input_dir/'admin1CodesASCII.txt').read_text().splitlines():
 f=line.split('\t');code=f[0];cc=code.split('.')[0]
 if len(countries.get(cc,[]))>1:admins[code]=sorted({norm(f[1]),norm(f[2])})
# Kosovo is present in GeoNames countryInfo/cities; timeZones omits its country row.
if 'Europe/Belgrade' in zones:countries['XK']=[zones.index('Europe/Belgrade')]
known=set()
for file in ['dist/v3/source_itf_tournaments.json','dist/v3/source_tennis_europe_tournaments_sharded.json','dist/v3/tournaments.json']:
 d=json.loads((args.repo/file).read_text())
 for row in d.get('tournaments',[]):
  for field in ['location','city','venue','venueName','name','tournamentName','address']:
   words=norm(str(row.get(field) or '')).split()
   for i in range(len(words)):
    for size in range(1,min(6,len(words)-i+1)):known.add(' '.join(words[i:i+size]))
raw=zipfile.ZipFile(args.input_dir/'cities5000.zip').read('cities5000.txt').decode()
for line in raw.splitlines():
 f=line.split('\t');cc=f[8];z=f[17]
 if len(countries.get(cc,[]))<=1 or z not in zones:continue
 adminZones.setdefault(cc+'.'+f[10],set()).add(zones.index(z))
 names={f[1],f[2]}
 if f[2].endswith(' City'):names.add(f[2][:-5])
 for name in f[3].split(','):
  n=norm(name)
  if n in known:names.add(name)
 for name in sorted(names):
  n=norm(name)
  if len(n)<3:continue
  k=cc+'|'+n;v=[zones.index(z),f[10]]
  if v not in cities.setdefault(k,[]):cities[k].append(v)
# Supplement smaller venues only when their official names occur in the catalog.
rawSmall=zipfile.ZipFile(args.input_dir/'cities500.zip').read('cities500.txt').decode()
for line in rawSmall.splitlines():
 f=line.split('\t');cc=f[8];z=f[17]
 if len(countries.get(cc,[]))<=1 or z not in zones:continue
 names={norm(n) for n in [f[1],f[2],*f[3].split(',')]}
 names={n for n in names if n in known and len(n)>=3}
 for n in sorted(names):
  k=cc+'|'+n;v=[zones.index(z),f[10]]
  if v not in cities.setdefault(k,[]):cities[k].append(v)
# Punctuation/transliteration variants (e.g. Ma'anshan / Maanshan), only
# when the source catalog already uses that exact alias; retain all homonyms.
compactKnown={}
for name in known:compactKnown.setdefault(name.replace(' ',''),set()).add(name)
for key,values in list(cities.items()):
 cc,name=key.split('|',1)
 for alias in sorted(compactKnown.get(name.replace(' ',''),set())):
  for value in values:
   if value not in cities.setdefault(cc+'|'+alias,[]):cities[cc+'|'+alias].append(value)
data={'version':1,'asOf':'2026-12-17','source':'https://download.geonames.org/export/dump/','license':'CC BY 4.0','zones':zones,'countries':countries,'aliases':aliases,'admins':admins,'adminZones':{k:sorted(v) for k,v in adminZones.items()},'cities':cities}
p=(args.repo/'cloudflare/app-api/lib/tournament-time-zone-data.mjs');p.write_text('// GeoNames cities5000 / countryInfo / timeZones / admin1CodesASCII, 2026-12-17. CC BY 4.0.\n// https://www.geonames.org/export/ — see docs/tournament-time-zones.md.\nexport default '+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n')
import gzip
print('cities',len(cities),'bytes',p.stat().st_size,'gzip',len(gzip.compress(p.read_bytes())))
(args.repo/'docs/tournament-time-zones-sources.json').write_text(json.dumps({f:hashlib.sha256((args.input_dir/f).read_bytes()).hexdigest() for f in ['cities5000.zip','cities500.zip','countryInfo.txt','timeZones.txt','admin1CodesASCII.txt']},indent=2))
