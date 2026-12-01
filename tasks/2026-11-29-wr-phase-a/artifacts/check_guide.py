import re, sys, pathlib
s = pathlib.Path('docs/PLAYER_GUIDE.md').read_text()
lines = s.split('\n')

def slug(h):
    h = h.strip().lower()
    h = re.sub(r'[^\w\- ]', '', h)
    return h.replace(' ', '-')

heads = [re.sub(r'^#+\s*', '', l) for l in lines if re.match(r'^#{1,6} ', l)]
slugs = {slug(h) for h in heads}
dups = [h for h in set(heads) if heads.count(h) > 1]
bad = [(i+1, m) for i, l in enumerate(lines) for m in re.findall(r'\]\(#([^)]+)\)', l) if m not in slugs]
print('headings:', len(heads), 'duplicate headings:', dups or 'none')
print('broken anchor links:', bad or 'none')

# tables: contiguous runs of lines starting with |
bad_tables = []
i = 0
while i < len(lines):
    if lines[i].lstrip().startswith('|'):
        j = i
        rows = []
        while j < len(lines) and lines[j].lstrip().startswith('|'):
            rows.append(lines[j]); j += 1
        counts = [r.count('|') for r in rows]
        if len(set(counts)) != 1 or len(rows) < 2:
            bad_tables.append((i+1, counts))
        i = j
    else:
        i += 1
print('tables with ragged columns:', bad_tables or 'none')
print('lines:', len(lines))
