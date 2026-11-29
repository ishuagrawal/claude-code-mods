import sys,json,math,re
d=json.load(open(sys.argv[1])); F=d['frames']; fps=d['fps']
def centroid(p): return (sum(x for x,_ in p)/len(p), sum(y for _,y in p)/len(p))
n_pts=max(len(e) for f in F for e in f['eyes'])
prev=None; eyes=[]
for f in F:
  es=sorted(f['eyes'], key=lambda p: centroid(p)[0])
  if len(es)==2: pair=es
  elif prev is None: pair=es*2 if es else [[[20,20]]*n_pts]*2
  elif len(es)==1:
    c=centroid(es[0]); dl=abs(c[0]-centroid(prev[0])[0]); dr=abs(c[0]-centroid(prev[1])[0])
    pair=[es[0], [centroid(prev[1])]*n_pts] if dl<=dr else [[centroid(prev[0])]*n_pts, es[0]]
  else:
    pair=[[centroid(prev[0])]*n_pts, [centroid(prev[1])]*n_pts]
  eyes.append(pair)
  prev=[p if len(set(map(tuple,p)))>1 else (prev[i] if prev else p) for i,p in enumerate(pair)]
def bodynums(b): return [float(x) for x in re.findall(r'-?\d+\.?\d*',b)]
def pose(i): return bodynums(F[i]['body'])+[v for e in eyes[i] for p in e for v in p]
B=d['boundaries']; cands=[]
for a in B:
  for b in B:
    if b>a and 90<=b-a<=170:
      pa,pb=pose(a),pose(b)
      if len(pa)==len(pb): cands.append((math.dist(pa,pb)/len(pa)**.5,a,b))
cands.sort(); _,a,b=cands[0]
def r1(v): s=f'{v:.1f}'; return s[:-2] if s.endswith('.0') else s
def bodyd(i): return re.sub(r'-?\d+\.?\d*', lambda m: r1(float(m.group())), F[i]['body'])
def eyed(i): return ''.join('M'+' '.join(f'{r1(x)} {r1(y)}' for x,y in e)+'Z' for e in eyes[i])
idx=list(range(a,b+1))
bodies=[bodyd(i) for i in idx[:-1]]+[bodyd(a)]
eyeds=[eyed(i) for i in idx[:-1]]+[eyed(a)]
out={'fps':fps,'seconds':round((len(idx)-1)/fps,3),'body':';'.join(bodies),'eyes':';'.join(eyeds),'window':[a,b],'seam':round(cands[0][0],3),'clips':sorted(set(F[i]['clip'] for i in idx))}
json.dump(out,open(sys.argv[2],'w'))
print('window',a,b,'seam',out['seam'],'seconds',out['seconds'],'chars',len(out['body'])+len(out['eyes']),'clips',out['clips'])
