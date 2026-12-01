import * as I from '../../../js/config/industries.js';
for (const k of Object.keys(I)) { const v=I[k]; if(Array.isArray(v)) console.log(k, v.length); }
