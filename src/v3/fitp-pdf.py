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
  if not courts:
   courts=[(x,'Campo '+m[1]) for x,t in line if (m:=re.fullmatch(r'(?i)(?:campo|court|c\.)[-.:]?(\d+)',t))]
  if not courts and re.search(r'(?i)\b(?:campi|courts)\b',text(line)):
   courts=[(x,'Campo '+t) for x,t in line if t.isdigit()]
  if courts:break
 else:
  if words and not any(t.lower().strip('.')=='vs' for x,y,t in words):return dict(header='',cells=[])
  raise ValueError('intestazione campi non riconosciuta')
 header=' '.join(text(l) for _,l in lines[:i])
 cells=[]
 for j,(x,court) in enumerate(courts):
  left=(x+courts[j-1][0])/2 if j else (x-(courts[1][0]-x)/2 if len(courts)>1 else 0)
  right=(x+courts[j+1][0])/2 if j+1<len(courts) else 1e6
  data=[(yy,text([(xx,t) for xx,t in l if left<=xx<right])) for yy,l in lines[i+1:]]
  data=[(yy,t) for yy,t in data if t]
  shared=[(yy,text([(xx,t) for xx,t in l if xx<leftMargin])) for yy,l in lines[i+1:]] if (leftMargin:=(courts[0][0]-(courts[1][0]-courts[0][0])/2 if len(courts)>1 else 0))>0 else []
  starts=[k for k,(_,s) in enumerate(data) if re.search(r'(?i)inizio|a seguire|non prima|dopo riposo|^\d{1,2}[:.]\d\d$',s)]
  markers=[k for k,(_,t) in enumerate(data) if re.fullmatch(r'(?i)vs\.?',t)]
  for n,k in enumerate(markers):
   prev=markers[n-1] if n else -1
   nxt=markers[n+1] if n+1<len(markers) else len(data)
   before=[z for z in starts if prev<z<k]
   after=[z for z in starts if k<z<nxt]
   begin=before[0] if before else (k-2 if k>=2 and re.search('singolare|doppio',data[k-2][1],re.I) else k-1)
   end=after[0] if after else min(nxt,k+2)
   block=[t for _,t in data[begin:end]]
   if not before:
    if k==0 or k+1>=len(data):raise ValueError('cella incompleta')
    y0=data[k][0]
    distance=min([abs(y0-data[z][0]) for z in markers if z!=k] or [100])
    note=' '.join(t for yy,t in shared if abs(yy-y0)<distance*.48 and re.search(r'(?i)seguire|riposo|prima|inizio|\d[:.]\d\d',t))
    if not note:
     note='ORARIO_ASSENTE'
     print('FITP_PDF_NO_CLOCK',court,n+1,file=sys.stderr)
    block=[note]+block
   cells.append(dict(court=court,lines=block,position=n+1))
 if len(cells)!=sum(t.lower().strip('.')=='vs' for x,y,t in words):raise ValueError('copertura incompleta')
 return dict(header=header,cells=cells)
print(json.dumps([parse(p) for p in ET.parse(sys.stdin.buffer).findall('.//{*}page')]))
