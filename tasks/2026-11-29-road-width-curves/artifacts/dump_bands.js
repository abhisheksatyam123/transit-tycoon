// Dumps roadSvg scenes for lanes 1..6 (ribbon: straight 5, junction: T-node 7) and a taper sample.
import { writeFileSync } from 'node:fs';
import { junctionItems, ribbonItems, itemsToSvg } from '../../../js/renderer/svg/roadSvg.js';
const out = process.argv[2];
for (const kind of ['paved', 'rural', 'hwy']) {
  for (let n = 1; n <= 6; n++) {
    const s = kind === 'paved' ? { paved: true, cls: 0, hwy: false, lanes: n }
      : kind === 'rural' ? { paved: false, cls: 0, hwy: false, lanes: n } : { paved: false, cls: 0, hwy: true, lanes: n };
    writeFileSync(`${out}/bands_${kind}_${n}.svg`, itemsToSvg(ribbonItems([{ p: [-6, 64, 134, 64], t0: 0 }], s)));
  }
}
const pv = { paved: true, cls: 0, hwy: false };
writeFileSync(`${out}/junction_T_6_4_2.svg`, itemsToSvg(junctionItems(7, { ...pv, lanes: 6 }, { armStyles: { 1: { paved: true, lanes: 4 }, 8: { paved: true, lanes: 2 } } })));
writeFileSync(`${out}/taper_6_to_2.svg`, itemsToSvg(junctionItems(5, { ...pv, lanes: 6 }, { armStyles: { 1: { paved: true, lanes: 2 } } })));
console.log('ok');
