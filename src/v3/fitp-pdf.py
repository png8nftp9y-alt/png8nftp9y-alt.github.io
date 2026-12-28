import xml.etree.ElementTree as ET,sys,re,json
def coordinates(page):
 words=[]
 for w in page.findall('.//{*}word'):
  x,y,r,b=[float(w.get(k)) for k in ('xMin','yMin','xMax','yMax')]
  words.append(((x+r)/2,(y+b)/2,w.text or ''))
 return words

def parse(words):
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
  # Map multi-word venue names to the actual centres of the match columns.
  if line and line[0][1].lower().rstrip('.')=='no':
   axes=sorted(set(round(xx) for xx,yy,t in words if yy>y and t.lower().strip('.')=='vs'))
   axes=[a for a in axes if any(abs(a-xx)<30 for xx,t in line[1:])]
   if axes and all(b-a>45 for a,b in zip(axes,axes[1:])):
    labels=[' '.join(t for xx,t in line[1:] if min(axes,key=lambda a:abs(xx-a))==axis) for axis in axes]
    if all(labels) and all(any(abs(xx-a)<50 for a in axes) for xx,t in line[1:]):
     courts=[]
     for j,(axis,label) in enumerate(zip(axes,labels)):
      label=re.sub(r'(?i)^campo\b','Campo',label)
      if labels.count(labels[j])>1:label+=' · '+str(j+1)
      courts.append((axis,label))
     break
  if courts:
   # A venue name can be a court heading. Require a matching VS column below it.
   axes=[xx for xx,yy,t in words if yy>y and t.lower().strip('.')=='vs']
   for xx,t in line:
    if re.fullmatch(r'(?i)no\.?|n°|campo|court|campi|courts|\d+',t):continue
    if any(abs(xx-a)<20 for a,_ in courts):continue
    if any(abs(xx-a)<4 for a in axes):courts.append((xx,t))
   def align(c):
    center,label=c
    near=sorted(a for a in axes if abs(a-center)<12)
    return (near[len(near)//2] if near else center,label)
   for j,(center,label) in enumerate(courts):
    start=next((k for k,(xx,t) in enumerate(line[:-1]) if t.upper() in ('CAMPO','COURT') and abs((xx+line[k+1][0])/2-center)<1),None)
    if start is None:continue
    for k in range(start+2,len(line)):
     if line[k][1].upper() in ('CAMPO','COURT') or line[k][0]-line[k-1][0]>55:break
     label+=' '+line[k][1]
    courts[j]=(center,label)
   courts=sorted(map(align,courts))
   break
 else:
  if words and not any(t.lower().strip('.')=='vs' for x,y,t in words):return dict(header='',cells=[])
  return dict(header='',cells=[],missed=max(1,sum(t.lower().strip('.')=='vs' for x,y,t in words)),total=len(words),issue='header')
 header=' '.join(text(l) for _,l in lines[:i])
 for stop in range(i+1,len(lines)):
  if re.search(r'(?i)direttore di gara|odg pubblicato|giudice arbitro',text(lines[stop][1])):
   lines=lines[:stop]
   break
 cells=[]
 for j,(x,court) in enumerate(courts):
  left=(x+courts[j-1][0])/2 if j else (x-(courts[1][0]-x)/2 if len(courts)>1 else 0)
  right=(x+courts[j+1][0])/2 if j+1<len(courts) else 1e6
  data=[(yy,text([(xx,t) for xx,t in l if left<=xx<right])) for yy,l in lines[i+1:]]
  # Normalise both vertical labels and a single inline A vs B.
  split=[]
  for yy,t in data:
   if not t:continue
   parts=re.split(r'(?i)(?<!\S)vs\.?(?!\S)',t)
   if len(parts)>2:
    print('FITP_AMBIGUOUS_ROW',court,round(yy),file=sys.stderr)
    continue
   if len(parts)==2:
    if parts[0].strip():split.append((yy,parts[0].strip()))
    split.append((yy,'vs'))
    if parts[1].strip():split.append((yy,parts[1].strip()))
   else:split.append((yy,t))
  data=split
  shared=[(yy,text([(xx,t) for xx,t in l if xx<leftMargin])) for yy,l in lines[i+1:]] if (leftMargin:=(courts[0][0]-(courts[1][0]-courts[0][0])/2 if len(courts)>1 else 0))>0 else []
  joined=[]
  for yy,t in data:
   if joined and re.search(r'(?i)(?:dopo(?: debito)? riposo(?: non)?|non|non prima(?: delle)?)$',joined[-1][1]) and re.match(r'(?i)^(?:non prima|prima|delle|\d{1,2}[:.]\d{2})',t):
    joined[-1]=(joined[-1][0],joined[-1][1]+' '+t)
   else:joined.append((yy,t))
  data=joined
  starts=[k for k,(_,s) in enumerate(data) if re.search(r'(?i)orario (?:e campo )?da definire|inizio|a seguire|non prima|dopo(?: debito)? riposo|^\d{1,2}[:.]\d\d$',s)]
  markers=[k for k,(_,t) in enumerate(data) if re.fullmatch(r'(?i)vs\.?',t)]
  for n,k in enumerate(markers):
   prev=markers[n-1] if n else -1
   nxt=markers[n+1] if n+1<len(markers) else len(data)
   before=[z for z in starts if prev<z<k]
   after=[z for z in starts if k<z<nxt]
   begin=before[0] if before else (k-2 if k>=2 and re.search('singolare|doppio',data[k-2][1],re.I) else k-1)
   end=after[0] if after else min(nxt,k+2)
   if not after and nxt==len(data) and before:end=len(data)
   block=[t for _,t in data[begin:end]]
   if k==0 or k+1>=len(data) or k+1 in starts or k-1 in markers or k+1 in markers:continue
   if not before:
    y0=data[k][0]
    distance=min([abs(y0-data[z][0]) for z in markers if z!=k] or [100])
    note=' '.join(t for yy,t in shared if abs(yy-y0)<distance*.48 and re.search(r'(?i)seguire|riposo|prima|inizio|\d[:.]\d\d',t))
    if not note:
     note='ORARIO_ASSENTE'
     print('FITP_PDF_NO_CLOCK',court,n+1,file=sys.stderr)
    block=[note]+block
   cells.append(dict(court=court,lines=block,position=n+1))
 total=sum(t.lower().strip('.')=='vs' for x,y,t in words)
 return dict(header=header,cells=cells,total=total,missed=abs(total-len(cells)))
def documents(root):
 groups=[]
 for page in root.findall('.//{*}page'):
  words=coordinates(page)
  if not words:continue
  width=page.get('width')
  new=any(t.lower()=='no.' for x,y,t in words) or any(t.lower() in ('campo','court','campi','courts') and any(abs(yy-y)<3 and xx>x and xx-x<55 and u.isdigit() for xx,yy,u in words) for x,y,t in words)
  if groups and not new and width and width==groups[-1][0]:
   prev=groups[-1][1]
   top=min(y for _,y,_ in words)
   bottom=max(y for _,y,_ in prev)
   words=[(x,y,t) for x,y,t in words if not (t.lower()=='vs' and y-top<4 and any(u.lower()=='vs' and bottom-yy<4 and abs(x-xx)<2 for xx,yy,u in prev))]
   if not words:continue
   delta=max(y for _,y,_ in prev)+12-min(y for _,y,_ in words)
   prev.extend((x,y+delta,t) for x,y,t in words)
  else:groups.append((width,words))
 return [parse(words) for _,words in groups]
print(json.dumps(documents(ET.parse(sys.stdin.buffer))))
