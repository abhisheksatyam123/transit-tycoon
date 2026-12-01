p='js/ui/tools/trafficInfra.js'
s=open(p).read()
def rep(old,new):
    global s
    assert s.count(old)==1,old[:60]
    s=s.replace(old,new)
rep("""  const DIRS = ['S', 'W', 'N', 'E'];
  let dirIdx = 0;
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    const res""","""  const DIRS = ['S', 'W', 'N', 'E'];
  let dirIdx = 0;
  let lastT = null;
  const show = (t) => {
    if (!t || !app.renderer?.overlay) return;
    lastT = t;
    const res""")
rep("""    id: 'trumpet', label: 'Trumpet T-Interchange (5x5)',""","""    id: 'trumpet', label: 'Trumpet T-Interchange (5x5)',
    /** Road Builder compass (N/E/S/W stem) and the hint keys: setOption('dir', v) refreshes the ghost. */
    getOptions() { return { dir: DIRS[dirIdx] }; },
    setOption(key, value) {
      if (key === 'dir' && DIRS.includes(value)) {
        dirIdx = DIRS.indexOf(value);
        if (lastT) show(lastT);
        app.ui?.updateHint?.();
      }
    },""")
rep("""        dirIdx = (dirIdx + 1) % DIRS.length;
        app.toast?.(`Trumpet stem direction: ${DIRS[dirIdx]}`, 'info');""","""        dirIdx = (dirIdx + 1) % DIRS.length;
        if (lastT) show(lastT);
        app.toast?.(`Trumpet stem direction: ${DIRS[dirIdx]}`, 'info');""")
open(p,'w').write(s); print('ok')
