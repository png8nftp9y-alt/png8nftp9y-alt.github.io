import xml.etree.ElementTree as ET,sys,re,json
class Word(str): pass
def coordinates(page):
 words=[]
 for w in page.findall('.//{*}word'):
  x,y,r,b=[float(w.get(k)) for k in ('xMin','yMin','xMax','yMax')]
  token=Word(w.text or '')
  token.left,token.right=x,r
  words.append(((x+r)/2,(y+b)/2,token))
 return words

def parse(words):
 lines=[]
 for x,y,t in sorted(words,key=lambda a:a[1]):
  if not lines or y-lines[-1][0]>2.5: lines.append((y,[]))
  lines[-1][1].append((x,t))
 for _,line in lines:line.sort()
 def text(line):return ' '.join(t for x,t in line)
 # Separate the officials' area before counting or aligning court columns.
 footer=[]
 for k,(_,line) in enumerate(lines):
  if re.search(r'(?i)direttore di gara|odg pubblicato|giudice arbitro',text(line)):
   footer=lines[k:];lines=lines[:k]
   break
 notes=''
 if footer:
  boundary=min((x for x,t in footer[0][1] if t.lower() in ('direttore','giudice','odg')),default=0)
  notes=' '.join(t for _,line in footer for x,t in line if x<boundary-12)
 words=[(x,yy,t) for yy,line in lines for x,t in line]
 for i,(y,line) in enumerate(lines):
  # Wrapped court headings can start above the No. row.
  if i+1<len(lines) and lines[i+1][0]-y<=16 and lines[i+1][1][0][1].lower().rstrip('.')=='no' and re.search(r'(?i)\b(?:campo|court) +\d+',text(line)):
   continue
  courts=[((x+line[j+1][0])/2,'Campo '+line[j+1][1]) for j,(x,t) in enumerate(line[:-1]) if t.upper() in ('CAMPO','COURT') and re.fullmatch(r'\w+',line[j+1][1])]
  if not courts:
   courts=[(x,'Campo '+m[1]) for x,t in line if (m:=re.fullmatch(r'(?i)(?:campo|court|c\.)[-.:]?(\d+)',t))]
  if not courts and re.search(r'(?i)\b(?:campi|courts)\b',text(line)):
   courts=[(x,'Campo '+t) for x,t in line if t.isdigit()]
  # Map multi-word venue names to the actual centres of the match columns.
  if line and line[0][1].lower().rstrip('.')=='no':
   axes=sorted(set(round(xx) for xx,yy,t in words if yy>y and t.lower().strip('.')=='vs'))
   # An unnamed column still has a centred time, category and separator.
   if len(axes)>len(courts)>0 and all(b-a>75 for a,b in zip(axes,axes[1:])):
    blank=[a for a in axes if not any(abs(a-xx)<35 for xx,t in line[1:])]
    if blank and all(any(abs(a-xx)<50 and yy>y and re.fullmatch(r'\d{1,2}[:.]\d\d',t) for xx,yy,t in words) for a in blank):
     courts.extend((a,'Campo da definire · '+str(axes.index(a)+1)) for a in blank)
     courts.sort()
     break
   axes=[a for a in axes if any(abs(a-xx)<30 for xx,t in line[1:])]
   if axes and all(b-a>45 for a,b in zip(axes,axes[1:])):
    labels=[' '.join(t for xx,t in line[1:] if min(axes,key=lambda a:abs(xx-a))==axis) for axis in axes]
    if i and y-lines[i-1][0]<=16 and re.search(r'(?i)\b(?:campo|court) +\d+',text(lines[i-1][1])):
     for index,axis in enumerate(axes):
      upper=text([(xx,t) for xx,t in lines[i-1][1] if min(axes,key=lambda a:abs(xx-a))==axis])
      if upper:labels[index]=upper+' '+labels[index]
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
  if not re.search(r'(?i)\bvs\b',notes) and words and not any(t.lower().strip('.')=='vs' for x,y,t in words):return dict(header='',cells=[])
  return dict(header='',cells=[],missed=max(1,sum(t.lower().strip('.')=='vs' for x,y,t in words)),total=len(words),issue='header')
 header=' '.join(text(l) for _,l in lines[:i])
 venue=''
 for k in range(i):
  if re.search(r'(?i)orario di\b',text(lines[k][1])) and k:
   venue=re.sub(r'(?i)\s*REVISED\b','',text(lines[k-1][1])).strip()
   break
 labels=[label for _,label in courts]
 courts=[(x,label+(' · '+str(j+1) if labels.count(label)>1 else '')) for j,(x,label) in enumerate(courts)]
 cells=[]
 # Keep contiguous alternative names together across estimated column edges.
 for _,line in lines[i+1:]:
  if not any(t.lower() in ('o','oppure') for _,t in line):continue
  start=0
  for end in range(1,len(line)+1):
   if end<len(line) and line[end][1].left-line[end-1][1].right<7:continue
   run=line[start:end]
   if len(run)>=3 and any(t.lower() in ('o','oppure') for _,t in run):
    midpoint=(run[0][1].left+run[-1][1].right)/2
    axis=min((a for a,_ in courts),key=lambda a:abs(a-midpoint))
    if abs(axis-midpoint)<15:
     line[start:end]=[(axis,t) for _,t in run]
   start=end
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
 refs=len(re.findall(r'(?i)(?<!\w)vs\.?(?!\w)',notes))
 missed=abs(total-len(cells))
 if refs:
  # Unknown footer-only matches must still trigger a coverage warning.
  import unicodedata
  def tokens(value):
   return set(re.findall('[A-Z]{3,}',unicodedata.normalize('NFKD',value.upper())))
  names=tokens(' '.join(t for c in cells for t in c['lines'] if not re.search(r'(?i)singolare|doppio|inizio|riposo|prima|seguire',t)))
  pieces=re.split(r'(?i)\s*//\s*|(?:-\s*){3,}|\.{4,}',notes)
  for piece in pieces:
   if not re.search(r'(?i)\bvs\b',piece):continue
   # A truncated surname is only a reference if a unique grid name matches.
   keys=tokens(piece)-{'DELLA','DEL','ORE','VINCENTE','PARTITA','ATTENZIONE','QUALIFICATI','SINGOLARE'}
   if not keys&names and not any(len(t)>=5 and sum(n.startswith(t) and len(n)==len(t)+1 for n in names)==1 for t in keys):missed+=1
 return dict(header=header,venue=venue,cells=cells,total=total,missed=missed,noteRefs=refs)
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
 pages=[parse(words) for _,words in groups]
 venues={p.get('venue') for p in pages if p.get('venue') and p['cells']}
 if len(venues)>1:
  for p in pages:
   if p.get('venue'):
    for c in p['cells']:c['court']+=' · '+re.sub(r'(?i)\s+S\.?S\.?D\.?\s*(?:A\.?\s*R\.?\s*L\.?)?$','',p['venue'])
 return pages
print(json.dumps(documents(ET.parse(sys.stdin.buffer))))
