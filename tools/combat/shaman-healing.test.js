import { expect, test } from 'bun:test';
import { tickCivCombat } from '../../js/simulation/civCombat.js';
import { SHAMAN_HEALING_PULSE } from '../../js/config/civUnits.js';

function stateWith(units, tick=100){
  return { tick, nextCivId:1000, civUnits:units, civBuildings:[], civFactions:[{id:1,unlockedTechs:[],stockpile:{}},{id:2,unlockedTechs:[],stockpile:{}}], civProjectiles:[], civDiplomacy:undefined, settings:{civRtsMode:true} };
}
function unit(id,typeId,factionId,x,y,hp,maxHp=100,extra={}){ return {id,typeId,factionId,x,y,hp,maxHp,action:'idle',role:'civilian',attack:0,attackCooldown:0,armor:0,range:1,speed:0,...extra}; }
function run(s,n){ for(let i=0;i<n;i++){ s.tick++; tickCivCombat(s,null);} }
const vfx=(s,k)=> (s.civRts?.vfxEvents||[]).filter(e=>e.kind===k);

test('config shape',()=>{ expect(SHAMAN_HEALING_PULSE).toEqual({healAmount:12,healRadius:4.5,cooldownTicks:40,castHitTicks:16,castTicks:32}); });

test('heals at +16 ticks only, capped, one shaman_heal event',()=>{
  const sh=unit(1,'shaman',1,10,10,45,45); const p=unit(2,'clubman',1,12,10,97,100);
  const s=stateWith([sh,p]);
  run(s,1); // tick101: cast starts, no heal yet (tick++ before tickCivCombat: castTick=101)
  expect(sh.shamanCastTick).toBe(101); expect(p.hp).toBe(97);
  run(s,15); expect(p.hp).toBe(97); // tick116, 15 elapsed
  run(s,1); // tick117 = +16
  expect(p.hp).toBe(100); expect(sh.shamanCastTick).toBe(101); // persists past midpoint
  expect(vfx(s,'shaman_heal').length).toBe(1); expect(vfx(s,'shaman_heal')[0]).toMatchObject({x:10,y:10});
  expect(vfx(s,'heal_pulse').length).toBeGreaterThan(0);
});

test('eligibility: no self, enemy, dead, full, inside, out-of-range',()=>{
  const sh=unit(1,'shaman',1,10,10,10,45);
  const enemy=unit(2,'clubman',2,11,10,50);
  const dead=unit(3,'clubman',1,11,10,0,100,{action:'dead'});
  const full=unit(4,'clubman',1,11,10,100);
  const inside=unit(5,'clubman',1,11,10,50,100,{insideBuildingId:9});
  const far=unit(6,'clubman',1,20,10,50);
  const ok=unit(7,'clubman',1,11,10,50);
  const s=stateWith([sh,enemy,dead,full,inside,far,ok]);
  run(s,20);
  expect(ok.hp).toBe(62); expect(sh.hp).toBe(10); expect(enemy.hp).toBe(50); expect(far.hp).toBe(50); expect(inside.hp).toBe(50); expect(full.hp).toBe(100);
});

test('cooldown: no recast within 40 ticks of start, recasts after',()=>{
  const sh=unit(1,'shaman',1,10,10,45,45); const p=unit(2,'clubman',1,12,10,10);
  const s=stateWith([sh,p]); run(s,17); // healed +6 at 117, cast start 101 ready 141
  expect(p.hp).toBe(22); p.hp=10; const events=vfx(s,'shaman_heal').length;
  run(s,23); // tick140 <141
  expect('shamanCastTick' in sh).toBe(false); expect(p.hp).toBe(10);
  run(s,2); // tick142: cast started 141
  expect(sh.shamanCastTick).toBe(141);
  run(s,14); expect(p.hp).toBe(10); run(s,1); expect(p.hp).toBe(22); expect(vfx(s,'shaman_heal').length).toBe(1); // first event expired (ttl), second present
});

test('overlap: two shamans + monk do not stack same tick',()=>{
  const a=unit(1,'shaman',1,10,10,45,45), b=unit(2,'shaman',1,10,10,45,45), p=unit(3,'clubman',1,11,10,50);
  const monk=unit(4,'monk',1,10,10,60,60);
  const s=stateWith([a,b,p,monk]); run(s,17);
  // shaman burst 6 (one shaman, other blocked while mid-cast) + monk 0.3 on ticks where not healed by shaman => <= 6 + 16*0.3 = 10.8, and exactly one burst
  expect(p.hp).toBeCloseTo(66.8,5); // monk 16*0.3 before burst + single 12 burst; locked after
  expect(vfx(s,'shaman_heal').length).toBe(1);
  expect([a,b].filter(u=>'shamanCastTick' in u).length).toBe(2); // both cast independently, persist to +32
});

test('death before hit interrupts cast, no heal, stale cast cleared',()=>{
  const sh=unit(1,'shaman',1,10,10,45,45); const p=unit(2,'clubman',1,12,10,50);
  const s=stateWith([sh,p]); run(s,2); expect('shamanCastTick' in sh).toBe(true);
  sh.action='dead'; run(s,20);
  expect(p.hp).toBe(50); expect('shamanCastTick' in sh).toBe(false); expect(vfx(s,'shaman_heal').length).toBe(0);
});

test('no injured -> no cast; monk aura unchanged (no shaman)',()=>{
  const sh=unit(1,'shaman',1,10,10,45,45); const p=unit(2,'clubman',1,12,10,100);
  const s=stateWith([sh,p]); run(s,5); expect('shamanCastTick' in sh).toBe(false);
  const monk=unit(1,'monk',1,10,10,60,60), p2=unit(2,'clubman',1,12,10,50);
  const s2=stateWith([monk,p2]); run(s2,1); expect(p2.hp).toBeCloseTo(50.3,5);
});

test('distant squads heal simultaneously (no faction lock)',()=>{
  const a=unit(1,'shaman',1,10,10,45,45), pa=unit(2,'clubman',1,11,10,50);
  const b=unit(3,'shaman',1,100,10,45,45), pb=unit(4,'clubman',1,101,10,50);
  const s=stateWith([a,pa,b,pb]); run(s,17);
  expect(pa.hp).toBe(62); expect(pb.hp).toBe(62);
  expect(vfx(s,'shaman_heal').length).toBe(2);
});

test('castTick persists start+16..31, cleared at +32',()=>{
  const sh=unit(1,'shaman',1,10,10,45,45); const p=unit(2,'clubman',1,12,10,10);
  const s=stateWith([sh,p]); run(s,17); // tick117, cast 101
  expect(sh.shamanCastTick).toBe(101);
  run(s,14); expect(sh.shamanCastTick).toBe(101); // tick131 elapsed30
  run(s,1); expect(sh.shamanCastTick).toBe(101); // tick132 elapsed31
  run(s,1); expect('shamanCastTick' in sh).toBe(false); // tick133 elapsed32
});

test('staggered second shaman burst skipped while patient locked; monk blocked whole lock',()=>{
  const a=unit(1,'shaman',1,10,10,45,45); const p=unit(3,'clubman',1,11,10,50);
  const monk=unit(4,'monk',1,10,10,60,60);
  const b=unit(2,'shaman',1,10,10,45,45,{}); b.shamanHealReadyTick=120; // casts at 120, bursts 136 while locked (until157)
  const s=stateWith([a,p,monk,b]); run(s,17); // a bursts 117; p=50+16*0.3+12=66.8
  expect(p.hp).toBeCloseTo(66.8,5);
  run(s,39); // to tick156: b burst at136 skipped, monk blocked, a recast at141 hit157 not yet
  expect(p.hp).toBeCloseTo(66.8,5);
  run(s,1); // tick157: a burst (lock expires exactly)
  expect(p.hp).toBeCloseTo(78.8,5);
});
