# GLB checklist - every asset in the game, by era

Generated from game config (`js/config/civUnits.js`, gear in `tools/sprites/unit-gear.json`). Tick items as you drop files in.

Suggested order: Stone Age units + buildings + trees first, then one era at a time.

## Rules
- File name = the id shown here, lowercase, e.g. `characters/clubman.glb`.
- Characters: front facing, standing straight, arms slightly away from body (A-pose), legs apart. Modular weapons (separate files in `weapons/`): the character's hands must be EMPTY. Characters with tools embedded in the mesh keep them.
- Riders: make the rider as a normal character (sitting not needed), and the animal separately in `animals/` (horse, camel, elephant, ox ...).
- Vehicles/ships/aircraft/siege: one object, front pointing toward the camera-right in the image is fine; wheels/turrets/rotors may be separate files `<id>__wheel.glb`, `<id>__turret.glb`, `<id>__rotor.glb` (optional).
- Buildings/trees: one object each, ground at the bottom. Low detail is fine (2-20k triangles).

## 1. Units (by era)

### Stone Age

Received (game units, in `models-inbox/characters/`, embedded tools in mesh, no separate weapon files needed):
- [x] `characters/villager_stone_age_male.glb` (farmer) - received
- [x] `characters/villager_stone_age_female.glb` (gatherer) - received
- [x] `characters/clubman.glb` - Clubman (humanoid, club embedded in R_hand) - received
- [x] `characters/spearman.glb` - Spearman (humanoid, spear embedded in R_hand) - received

Preview only (review sheet, not game units, not mapped in runtime):
- [x] `characters/stone_age_archer.glb` - received (preview only)
- [x] `characters/stone_age_chief.glb` - received (preview only)
- [x] `characters/stone_age_scout.glb` - received (preview only)
- [x] `characters/stone_age_shaman.glb` - received (preview only)
- [x] `characters/stone_age_oldman.glb` - received (preview only)
- [x] `characters/stone_age_stone_thrower.glb` - received (preview only)
### Bronze Age

- [ ] `characters/villager_bronze_age_male.glb`, `characters/villager_bronze_age_female.glb` (era workers)
- [ ] `vehicles/war_chariot.glb` - War Chariot (vehicle + animal) + animal `animals/horse.glb`
- [ ] `ships/galley.glb` - War Galley (static (+oars/sails optional))
- [ ] `characters/horse_archer.glb` - Horse Archer (rider + mount) + animal `animals/horse.glb`
- [ ] `vehicles/bullock_cart.glb` - Bullock Cart (vehicle + animal) + animal `animals/ox.glb`
- [ ] `characters/scholar.glb` - Scholar (humanoid)

### Iron & Classical Age

- [ ] `characters/villager_iron_classical_male.glb`, `characters/villager_iron_classical_female.glb` (era workers)
- [ ] `characters/archer.glb` - Archer (humanoid)
- [ ] `characters/pikeman.glb` - Pikeman (humanoid)
- [ ] `characters/skirmisher.glb` - Elite Skirmisher (humanoid)
- [ ] `characters/camel_rider.glb` - Camel Rider (rider + mount) + animal `animals/camel.glb`
- [ ] `characters/camel_archer.glb` - Camel Archer (rider + mount) + animal `animals/camel.glb`
- [ ] `characters/war_elephant.glb` - War Elephant (rider + mount) + animal `animals/elephant.glb`
- [ ] `characters/general.glb` - General (rider + mount) + animal `animals/horse.glb`
- [ ] `characters/iron_smith.glb` - Iron Smith (humanoid)

### Medieval Age

- [ ] `characters/villager_medieval_feudal_male.glb`, `characters/villager_medieval_feudal_female.glb` (era workers)
- [ ] `characters/cavalry.glb` - Heavy Cavalry (rider + mount) + animal `animals/horse.glb`
- [ ] `characters/hand_cannoneer.glb` - Hand Cannoneer (humanoid)
- [ ] `characters/knight.glb` - Armored Knight (rider + mount) + animal `animals/horse.glb`
- [ ] `vehicles/battering_ram.glb` - Battering Ram (static (+turret/wheels optional))
- [ ] `vehicles/mangonel.glb` - Mangonel (static (+turret/wheels optional))
- [ ] `vehicles/trebuchet.glb` - Trebuchet (static (+turret/wheels optional))
- [ ] `characters/champion.glb` - Champion (humanoid)
- [ ] `characters/crossbowman.glb` - Crossbowman (humanoid)
- [ ] `characters/monk.glb` - Monk (humanoid)
- [ ] `vehicles/trade_cart.glb` - Trade Cart (vehicle + animal) + animal `animals/horse.glb`
- [ ] `characters/hussar.glb` - Hussar (rider + mount) + animal `animals/horse.glb`
- [ ] `characters/paladin.glb` - Paladin (rider + mount) + animal `animals/horse.glb`
- [ ] `ships/fire_ship.glb` - Fire Ship (static (+oars/sails optional))
- [ ] `ships/transport_ship.glb` - Transport Ship (static (+oars/sails optional))
- [ ] `characters/spy.glb` - Spy (humanoid)
- [ ] `vehicles/supply_wagon.glb` - Supply Wagon (vehicle + animal) + animal `animals/horse.glb`

### Gunpowder & Maritime Age

- [ ] `characters/villager_gunpowder_maritime_male.glb`, `characters/villager_gunpowder_maritime_female.glb` (era workers)
- [ ] `characters/musketeer.glb` - Musketeer (humanoid)
- [ ] `vehicles/field_cannon.glb` - Field Cannon (static (+turret/wheels optional))
- [ ] `ships/frigate.glb` - Steam Frigate (static (+oars/sails optional))
- [ ] `characters/dragoon.glb` - Dragoon (rider + mount) + animal `animals/horse.glb`
- [ ] `vehicles/bombard_cannon.glb` - Bombard Cannon (static (+turret/wheels optional))
- [ ] `characters/grenadier.glb` - Grenadier (humanoid)
- [ ] `ships/cannon_galleon.glb` - Cannon Galleon (static (+oars/sails optional))

### Industrial & Steam Age

- [ ] `characters/villager_industrial_steam_male.glb`, `characters/villager_industrial_steam_female.glb` (era workers)
- [ ] `characters/rifleman.glb` - Rifleman (humanoid)
- [ ] `characters/mounted_rifleman.glb` - Mounted Rifleman (rider + mount) + animal `animals/horse.glb`

### Modern & Information Age

- [ ] `characters/villager_modern_information_male.glb`, `characters/villager_modern_information_female.glb` (era workers)
- [ ] `vehicles/armored_car.glb` - Armored Car (static (+turret/wheels optional))
- [ ] `vehicles/battle_tank.glb` - Main Battle Tank (static (+turret/wheels optional))
- [ ] `vehicles/artillery.glb` - Precision Artillery (static (+turret/wheels optional))
- [ ] `ships/battleship.glb` - Dreadnought Battleship (static (+oars/sails optional))
- [ ] `aircraft/fighter_jet.glb` - Fighter Jet (static (+rotor optional))
- [ ] `aircraft/stealth_bomber.glb` - Stealth Bomber (static (+rotor optional))
- [ ] `characters/sniper.glb` - Sniper (humanoid)
- [ ] `characters/machine_gunner.glb` - Machine Gunner (humanoid)
- [ ] `characters/rail_sniper.glb` - Rail Sniper (humanoid)
- [ ] `vehicles/mechanized_infantry.glb` - Mechanized Infantry (static (+turret/wheels optional))
- [ ] `aircraft/hover_cavalry.glb` - Hover Cavalry (static (+rotor optional))
- [ ] `characters/anti_tank_squad.glb` - Anti-Tank Rocket Squad (humanoid)
- [ ] `characters/commando.glb` - Commando (humanoid)
- [ ] `characters/flamethrower.glb` - Flamethrower (humanoid)
- [ ] `vehicles/aa_gun.glb` - Anti-Air Flak Gun (static (+turret/wheels optional))
- [ ] `aircraft/attack_helicopter.glb` - Attack Helicopter (static (+rotor optional))
- [ ] `ships/aircraft_carrier.glb` - Aircraft Carrier (static (+oars/sails optional))
- [ ] `vehicles/merchant_truck.glb` - Merchant Cargo Truck (static (+turret/wheels optional))

### AI & Singularity Age

- [ ] `characters/villager_ai_singularity_male.glb`, `characters/villager_ai_singularity_female.glb` (era workers)
- [ ] `aircraft/autonomous_drone.glb` - Autonomous Drone (static (+rotor optional))
- [ ] `characters/singularity_mech.glb` - Singularity Mech (humanoid (robot))

## 2. Animals (rigged as 4-legged)

- [ ] `animals/boar.glb`
- [ ] `animals/camel.glb`
- [ ] `animals/deer.glb`
- [ ] `animals/elephant.glb`
- [ ] `animals/horse.glb`
- [ ] `animals/ox.glb`

## 3. Weapons and gear (shared)

- [ ] `weapons/lance.glb` - Couched lance (used by `cavalry`, `knight`, `paladin` in `tools/sprites/unit-gear.json`)
- [ ] `weapons/stone_club.glb`
- [ ] `weapons/flint_spear.glb`
- [ ] `weapons/stone_axe.glb`
- [ ] `weapons/wooden_bow.glb`
- [ ] `weapons/sling.glb`
- [ ] `weapons/bone_shield.glb`
- [ ] `weapons/bronze_sword.glb`
- [ ] `weapons/bronze_spear.glb`
- [ ] `weapons/round_shield.glb`
- [ ] `weapons/javelin.glb`
- [ ] `weapons/iron_sword.glb`
- [ ] `weapons/pike.glb`
- [ ] `weapons/kite_shield.glb`
- [ ] `weapons/longsword.glb`
- [ ] `weapons/crossbow.glb`
- [ ] `weapons/mace.glb`
- [ ] `weapons/staff.glb`
- [ ] `weapons/hand_cannon.glb`
- [ ] `weapons/musket.glb`
- [ ] `weapons/grenade.glb`
- [ ] `weapons/rifle.glb`
- [ ] `weapons/sniper_rifle.glb`
- [ ] `weapons/machine_gun.glb`
- [ ] `weapons/rocket_launcher.glb`
- [ ] `weapons/flamethrower.glb`
- [ ] `weapons/energy_rifle.glb`
- [ ] `weapons/hammer.glb`
- [ ] `weapons/pickaxe.glb`
- [ ] `weapons/basket.glb`

## 4. Buildings (by era)

### Stone Age

- [ ] `buildings/civic_center.glb` - Civic Center (footprint {'w': 3, 'h': 3})
- [ ] `buildings/mud_hut.glb` - Mud Hut (footprint {'w': 1, 'h': 1})
- [ ] `buildings/lumber_camp.glb` - Lumber Camp (footprint {'w': 2, 'h': 2})
- [ ] `buildings/granary.glb` - Granary (footprint {'w': 2, 'h': 2})
- [ ] `buildings/storage_pit.glb` - Storage Pit (footprint {'w': 2, 'h': 2})
- [ ] `buildings/barracks.glb` - Barracks (footprint {'w': 3, 'h': 2})
- [ ] `buildings/palisade_wall.glb` - Palisade Wall (footprint {'w': 1, 'h': 1})
- [ ] `buildings/palisade_gate.glb` - Palisade Gate (footprint {'w': 1, 'h': 1})
- [ ] `buildings/watch_tower.glb` - Watch Tower (footprint {'w': 1, 'h': 1})

### Bronze Age

- [ ] `buildings/timber_house.glb` - Timber House (footprint {'w': 2, 'h': 2})
- [ ] `buildings/quarry_camp.glb` - Quarry & Mining Camp (footprint {'w': 2, 'h': 2})
- [ ] `buildings/chariot_stable.glb` - Chariot & Cavalry Stable (footprint {'w': 3, 'h': 2})
- [ ] `buildings/watchtower.glb` - Watchtower (footprint {'w': 1, 'h': 1})
- [ ] `buildings/gatehouse.glb` - Gatehouse (footprint {'w': 2, 'h': 2})
- [ ] `buildings/research_hall.glb` - Research Hall (footprint {'w': 2, 'h': 2})
- [ ] `buildings/shipyard.glb` - Shipyard (footprint {'w': 3, 'h': 2})
- [ ] `buildings/archery_range.glb` - Archery Range (footprint {'w': 3, 'h': 2})
- [ ] `buildings/market.glb` - Market (footprint {'w': 3, 'h': 2})
- [ ] `buildings/wonder_pyramids.glb` - Great Pyramids (footprint {'w': 4, 'h': 4})
- [ ] `buildings/wonder_colossus.glb` - Colossus (footprint {'w': 3, 'h': 3})
- [ ] `buildings/adobe_house.glb` - Adobe House (footprint {'w': 2, 'h': 2})
- [ ] `buildings/granary_silo.glb` - Granary & Silo (footprint {'w': 2, 'h': 2})
- [ ] `buildings/storage_depot.glb` - Storage Depot (footprint {'w': 2, 'h': 2})
- [ ] `buildings/bronze_smithy.glb` - Bronze Smithy (footprint {'w': 2, 'h': 2})
- [ ] `buildings/pottery_kiln.glb` - Pottery Kiln (footprint {'w': 2, 'h': 2})
- [ ] `buildings/irrigation_sluice.glb` - Irrigation Sluice (footprint {'w': 2, 'h': 2})
- [ ] `buildings/mudbrick_wall.glb` - Mud-brick Wall (footprint {'w': 1, 'h': 1})
- [ ] `buildings/wall_gate.glb` - Wall Gate (footprint {'w': 1, 'h': 1})
- [ ] `buildings/chariot_yard.glb` - Chariot Yard (footprint {'w': 3, 'h': 2})
- [ ] `buildings/river_port.glb` - River Port (footprint {'w': 3, 'h': 2})

### Iron & Classical Age

- [ ] `buildings/siege_workshop.glb` - Siege Workshop (footprint {'w': 3, 'h': 3})
- [ ] `buildings/monastery.glb` - Monastery (footprint {'w': 3, 'h': 3})
- [ ] `buildings/wonder_colosseum.glb` - Colosseum (footprint {'w': 4, 'h': 4})
- [ ] `buildings/wonder_terracotta_army.glb` - Terracotta Army (footprint {'w': 4, 'h': 4})

### Medieval Age

- [ ] `buildings/castle.glb` - Castle (footprint {'w': 4, 'h': 4})
- [ ] `buildings/manor_house.glb` - Manor House (footprint {'w': 2, 'h': 2})
- [ ] `buildings/watermill.glb` - Watermill (footprint {'w': 2, 'h': 2})
- [ ] `buildings/blacksmith.glb` - Blacksmith (footprint {'w': 2, 'h': 2})
- [ ] `buildings/stone_wall.glb` - Stone Wall (footprint {'w': 1, 'h': 1})
- [ ] `buildings/dock.glb` - Dock (footprint {'w': 3, 'h': 2})

### Gunpowder & Maritime Age

- [ ] `buildings/gunsmith_armory.glb` - Gunsmith Armory (footprint {'w': 3, 'h': 2})
- [ ] `buildings/wonder_versailles.glb` - Palace of Versailles (footprint {'w': 4, 'h': 4})

### Industrial & Steam Age

- [ ] `buildings/brick_apartment.glb` - Brick Apartment Block (footprint {'w': 2, 'h': 2})
- [ ] `buildings/siege_tank_factory.glb` - Siege & Armor Factory (footprint {'w': 3, 'h': 3})

### Modern & Information Age

- [ ] `buildings/military_airfield.glb` - Military Airfield (footprint {'w': 4, 'h': 3})
- [ ] `buildings/air_defense_turret.glb` - Air Defense Turret (footprint {'w': 2, 'h': 2})
- [ ] `buildings/missile_silo.glb` - Strategic Missile Silo (footprint {'w': 3, 'h': 3})
- [ ] `buildings/wonder_supercollider.glb` - Supercollider (footprint {'w': 4, 'h': 4})

### AI & Singularity Age

- [ ] `buildings/arcology.glb` - Fusion Arcology (footprint {'w': 3, 'h': 3})
- [ ] `buildings/drone_hangar.glb` - Autonomous Drone Hangar (footprint {'w': 3, 'h': 3})
- [ ] `buildings/singularity_core_site.glb` - Singularity Core Site (footprint {'w': 4, 'h': 4})

## 5. Trees and resources

Received trees (in `models-inbox/trees/`, cataloged in `assets/trees/catalog.js`; `object_0(1).glb` skipped as duplicate of `fixwild.glb` -> `wild_fig.glb`):
- [x] `trees/oak.glb` - Oak (group: oak; fused tan ground disc at root) - received
- [x] `trees/pine.glb` - Pine (group: pine; fused sandy ground disc at root) - received
- [x] `trees/birch.glb` - White Birch (group: birch) - received
- [x] `trees/palm.glb` - Wild Palm (group: mixed) - received
- [x] `trees/baobab.glb` - Baobab (group: mixed; wide surface roots) - received
- [x] `trees/fern_tree.glb` - Tree Fern (group: mixed; basal fern skirt) - received
- [x] `trees/giant_redwood.glb` - Giant Redwood (group: pine) - received
- [x] `trees/golden_ginkgo.glb` - Golden Ginkgo (group: birch) - received
- [x] `trees/hollow_dry_tree.glb` - Hollow Dry Tree (group: mixed; arched hollow root, 2 tiny detached upper twig tips) - received
- [x] `trees/savanna_acacia.glb` - Savanna Acacia (group: mixed; detached fallen log & pebble beside trunk) - received
- [x] `trees/wild_fig.glb` - Wild Fig (group: oak; from `fixwild.glb`) - received
- [x] `trees/wild_fruit_tree.glb` - Wild Fruit Tree (group: oak; fallen fruit tuft beside trunk) - received
- [x] `trees/wild_papaya.glb` - Wild Papaya (group: mixed) - received

Pending trees & resources:
- [ ] `trees/bush.glb`
- [ ] `props/berry_bush.glb`
- [ ] `props/stone_deposit.glb`
- [ ] `props/gold_deposit.glb`
- [ ] `props/iron_deposit.glb`
- [ ] `props/oil_well.glb`
- [ ] `props/fish_school.glb`

## 6. Construction machines

- [ ] `vehicles/paver.glb`
- [ ] `vehicles/roller.glb`
- [ ] `vehicles/crane.glb`
- [ ] `vehicles/pile_driver.glb`
- [ ] `vehicles/track_layer.glb`
- [ ] `vehicles/tamper.glb`
- [ ] `vehicles/excavator.glb`
- [ ] `vehicles/robo_paver.glb`
- [ ] `vehicles/robo_crane.glb`
- [ ] `vehicles/robo_assembler.glb`

## 7. Transport vehicles (trains, road, ships, aircraft)

### Historic carts

- [ ] `vehicles/bullock_cart.glb` - Bullock Cart
- [ ] `vehicles/heavy_ox_wagon.glb` - Heavy Ox Wagon
- [ ] `vehicles/horse_cart.glb` - Horse-Drawn Cart
- [ ] `vehicles/horse_stagecoach.glb` - Horse Stagecoach

### Trains and road vehicles

- [ ] `vehicles/eng_puffer.glb` - Puffer 2-4-0 Steam
- [ ] `vehicles/eng_comet.glb` - Comet 4-6-2 Steam
- [ ] `vehicles/eng_thunder.glb` - Thunder Diesel
- [ ] `vehicles/eng_arrow.glb` - Arrow Express Diesel
- [ ] `vehicles/eng_bolt.glb` - Bolt HST
- [ ] `vehicles/wag_coach.glb` - Passenger Coach
- [ ] `vehicles/wag_mail.glb` - Mail Van
- [ ] `vehicles/wag_hopper.glb` - Hopper Wagon
- [ ] `vehicles/wag_tanker.glb` - Tank Wagon
- [ ] `vehicles/wag_flat.glb` - Flat Wagon
- [ ] `vehicles/wag_box.glb` - Box Van
- [ ] `vehicles/wag_cattle.glb` - Livestock Van
- [ ] `vehicles/bus_city.glb` - City Omnibus
- [ ] `vehicles/bus_express.glb` - Express Coach
- [ ] `vehicles/bus_modern.glb` - Metro Bus
- [ ] `vehicles/trk_mail.glb` - Mail Truck
- [ ] `vehicles/trk_bulk.glb` - Bulk Truck
- [ ] `vehicles/trk_tanker.glb` - Tanker Truck
- [ ] `vehicles/trk_log.glb` - Log Truck
- [ ] `vehicles/trk_goods.glb` - Goods Truck
- [ ] `vehicles/trk_steel.glb` - Steel Truck
- [ ] `vehicles/trk_cattle.glb` - Livestock Truck
- [ ] `vehicles/trk_heavy.glb` - Heavy Hauler

### Extra vehicles

- [ ] `vehicles/eng_twin_thunder.glb` - Twin Thunder Diesel (multihead pair)
- [ ] `vehicles/trk_armoured.glb` - Armoured Truck
- [ ] `vehicles/trk_water.glb` - Water Tanker
- [ ] `vehicles/wag_water.glb` - Water Tanker Wagon
- [ ] `vehicles/trk_rubber.glb` - Rubber Truck
- [ ] `vehicles/trk_fruit.glb` - Fruit Truck
- [ ] `vehicles/trk_maize.glb` - Maize Truck
- [ ] `vehicles/trk_copper.glb` - Copper Ore Truck
- [ ] `vehicles/trk_diamonds.glb` - Diamond Truck
- [ ] `vehicles/wag_rubber.glb` - Rubber Wagon
- [ ] `vehicles/wag_fruit.glb` - Fruit Wagon
- [ ] `vehicles/wag_maize.glb` - Maize Wagon
- [ ] `vehicles/wag_copper.glb` - Copper Ore Wagon
- [ ] `vehicles/wag_diamonds.glb` - Diamond Wagon
- [ ] `vehicles/wag_stone.glb` - Stone Hopper
- [ ] `vehicles/wag_crate.glb` - Food & Paper Van
- [ ] `vehicles/trk_stone.glb` - Stone Truck
- [ ] `vehicles/trk_food.glb` - Food Truck

### Articulated

- [ ] `vehicles/bus_artic.glb` - Articulated City Bus
- [ ] `vehicles/trk_artic.glb` - Articulated Bulk Lorry
- [ ] `vehicles/tram_artic.glb` - Articulated Tram

### Electric

- [ ] `vehicles/eng_volt.glb` - Volt Electric
- [ ] `vehicles/eng_spark.glb` - Spark Electric

### Trams

- [ ] `vehicles/tram_horse.glb` - Horse Tram
- [ ] `vehicles/tram_electric.glb` - Electric Tram

### Ships

- [ ] `vehicles/ship_oiltanker.glb` - MPS Oil Tanker
- [ ] `vehicles/ship_ferry.glb` - MPS Passenger Ferry
- [ ] `vehicles/ship_cargo.glb` - Yate Cargo Ship
- [ ] `vehicles/ship_caravel.glb` - Trade Caravel
- [ ] `vehicles/ship_galleon.glb` - Merchant Galleon
- [ ] `vehicles/ship_steamer.glb` - Steam Freighter

### Aircraft

- [ ] `vehicles/ac_li2.glb` - Li-2 Prop Airliner
- [ ] `vehicles/ac_il14.glb` - Il-14 Twin Prop
- [ ] `vehicles/ac_tu104.glb` - Tu-104 Jet
- [ ] `vehicles/ac_tu134.glb` - Tu-134 Jet
- [ ] `vehicles/ac_il86.glb` - Il-86 Widebody
- [ ] `vehicles/ac_a320.glb` - A320 Airliner
- [ ] `vehicles/ac_ssj100.glb` - SSJ-100 Regional Jet
- [ ] `vehicles/ac_tricario.glb` - Tricario Helicopter
- [ ] `vehicles/ac_guru_x2.glb` - Guru X2 Helicopter
- [ ] `vehicles/ac_b777.glb` - B777 Widebody

