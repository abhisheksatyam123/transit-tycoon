import sys
class F:
    def __init__(self,p):
        self.p=p; self.s=open(p).read()
    def rep(self,old,new='',count=1):
        n=self.s.count(old)
        if n!=count: raise SystemExit(f"{self.p}: expected {count} got {n}: {old[:80]!r}")
        self.s=self.s.replace(old,new)
    def dellines(self,stripped,count=None):
        lines=self.s.split('\n'); keep=[]; n=0
        for l in lines:
            if l.strip()==stripped: n+=1; continue
            keep.append(l)
        if count is not None and n!=count: raise SystemExit(f"{self.p}: dellines {stripped[:60]!r} removed {n}")
        self.s='\n'.join(keep)
    def save(self):
        open(self.p,'w').write(self.s)
