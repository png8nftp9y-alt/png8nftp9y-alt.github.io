import xml.etree.ElementTree as ET,sys,re,json
def parse(page):
 words=[]
 for w in page.findall('.//{*}word'):
  x,y,r,b=[float(w.get(k)) for k in ('xMin','yMin','xMax','yMax')]
  words.append(((x+r)/2,(y+b)/2,w.text or ''))
 lines=[]
 for x,y,t in sorted(words,key=lambda a:a[1]):
  if not lines or y-lines[-1][0]>2.5: lines.append((y,[]))
  lines[-1][1].append((x,t))
 for _,line in lines:line.sort()
 def text(line):return ' '.join(t for x,t in line)
 for i,(y,line) in enumerate(lines):
  courts=[((x+line[j+1][0])/2,'Campo '+line[j+1][1]) for j,(x,t) in enumerate(line[:-1]) if t.upper() in ('CAMPO','COURT') and re.fullmatch(r'\w+',line[j+1][1])]
  if courts:break
 else:raise ValueError('intestazione campi non riconosciuta')
 header=' '.join(text(l) for _,l in lines[:i])
 cells=[]
 for j,(x,court) in enumerate(courts):
  left=(x+courts[j-1][0])/2 if j else (x-(courts[1][0]-x)/2 if len(courts)>1 else 0)
  right=(x+courts[j+1][0])/2 if j+1<len(courts) else 1e6
  data=[(yy,text([(xx,t) for xx,t in l if left<=xx<right])) for yy,l in lines[i+1:]]
  data=[(yy,t) for yy,t in data if t]
  starts=[k for k,(_,s) in enumerate(data) if re.search(r'(?i)inizio|a seguire|non prima|dopo riposo|^\d{1,2}[:.]\d\d$',s)]
  for n,k in enumerate(starts):
   block=[s for _,s in data[k:starts[n+1] if n+1<len(starts) else None]]
   if not any(re.search(r'(?i)\bvs\b',s) for s in block):continue
   cells.append(dict(court=court,lines=block))
 if len(cells)!=sum(t.lower().strip('.')=='vs' for x,y,t in words):raise ValueError('copertura incompleta')
 return dict(header=header,cells=cells)
print(json.dumps([parse(p) for p in ET.parse(sys.stdin.buffer).findall('.//{*}page')]))
