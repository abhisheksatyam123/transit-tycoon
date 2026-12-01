import re
def rm_goal_block(s, id_str):
    """Remove the object literal containing `id: '<id_str>'` (the enclosing `{...}` entry in an array)."""
    m = re.search(r"\n(\s*)(Object\.freeze\(\{|\{)\n\s*id: '%s'" % re.escape(id_str), s)
    if not m:
        raise SystemExit("no block for " + id_str)
    indent = m.group(1)
    start = m.start() + 1
    # end: first line after start equal to indent + '})' ... or '}' with trailing ',' or ')'
    end_re = re.compile(r"^%s\}\)?\)?,?\n" % re.escape(indent), re.M)
    e = end_re.search(s, m.end())
    if not e:
        raise SystemExit("no end for " + id_str)
    return s[:start] + s[e.end():], s[start:e.end()]
