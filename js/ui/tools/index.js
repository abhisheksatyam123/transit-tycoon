/**
 * Tool registry. A tool receives tile coordinates from input.js:
 *   move(tile) on hover, down(tile) on left press, up(tile) on left release,
 *   key(event) for tool-specific keys (return true if consumed), cancel() on deactivate.
 */
import { createTramTool } from './tram.js';
import { createRailTool } from './rail.js';
import { createRoadTool } from './road.js';
import { createStationTool } from './station.js';
import { createBusStopTool } from './busStop.js';
import { createTramStopTool } from './tramStop.js';
import { createTruckStopTool } from './truckStop.js';
import { createBusTerminalTool, createTruckTerminalTool } from './terminal.js';
import { createDepotTool } from './depot.js';
import { createDemolishTool } from './demolish.js';
import { createElectrifyTool } from './electrify.js';
import { createWaypointTool, createRoadWaypointTool } from './waypoint.js';
import { createQueryTool } from './query.js';
import { createAirportTool } from './airport.js';
import { createTerraformTool } from './terraform.js';
import { createPlantTool } from './plant.js';
import { createFoundTownTool, createFundIndustryTool } from './found.js';
import { createHQTool } from './hq.js';
import { createObjectsTool } from './objects.js';
import { createSignalTool } from './signal.js';
import { createOneWayTool } from './oneWay.js';
import { createShipTool } from './ship.js';
import { createCanalTool, createLockTool } from './canal.js';
import { createSignTool } from './sign.js';
import { createHighwayTool, createRoundaboutTool, createInterchangeTool, createTrafficLightsTool, createJunctionInspectorTool, createRoundaboutSizedTool, createSpiralRoundaboutTool, createCloverleafTool, createTrumpetTool, createAddLaneTool, createRemoveLaneTool } from './trafficInfra.js';
import { createCityBuildingTool, createZoneTool } from './cityBuilding.js';
import { createNationBuildingTool } from './nationBuildingController.js';
import { createBlueprintTool } from './blueprint.js';
import { createWaterTool } from './water.js';
import { createViaductTool } from './viaduct.js';
import { createUtilityLinkTool } from './utilityLink.js';
import { createConduitTool } from './conduit.js';

/**
 * @typedef {Object} Tool
 * @property {string} id
 * @property {string} label
 * @property {string} hint
 * @property {(t:{x:number,y:number})=>void} move
 * @property {(t:{x:number,y:number})=>void} down
 * @property {(t:{x:number,y:number})=>void} up
 * @property {(e:KeyboardEvent)=>boolean} [key]
 * @property {()=>void} cancel
 */

/**
 * Build all toolbar tools.
 * @param {import('../app.js').App} app
 * @returns {Record<string, Tool>}
 */
export function createTools(app) {
  return {
    rail: createRailTool(app),
    road: createRoadTool(app),
    viaduct: createViaductTool(app),
    oneWay: createOneWayTool(app),
    blueprint: createBlueprintTool(app),
    tram: createTramTool(app),
    station: createStationTool(app),
    busStop: createBusStopTool(app),
    tramStop: createTramStopTool(app),
    truckStop: createTruckStopTool(app),
    busTerminal: createBusTerminalTool(app),
    truckTerminal: createTruckTerminalTool(app),
    railDepot: createDepotTool(app, 'rail'),
    roadDepot: createDepotTool(app, 'road'),
    demolish: createDemolishTool(app),
    electrify: createElectrifyTool(app),
    waypoint: createWaypointTool(app),
    roadWaypoint: createRoadWaypointTool(app),
    query: createQueryTool(app),
    airport: createAirportTool(app, 'city'),
    smallAirport: createAirportTool(app, 'small'),
    heliport: createAirportTool(app, 'heliport'),
    commuterAirport: createAirportTool(app, 'commuter'),
    metroAirport: createAirportTool(app, 'metropolitan'),
    intlAirport: createAirportTool(app, 'international'),
    helidepot: createAirportTool(app, 'helidepot'),
    helistation: createAirportTool(app, 'helistation'),
    vertiport: createAirportTool(app, 'vertiport'),
    terraform: createTerraformTool(app),
    plant: createPlantTool(app),
    waterRaise: createWaterTool(app, 'raise'),
    waterLower: createWaterTool(app, 'lower'),
    foundTown: createFoundTownTool(app),
    fundIndustry: createFundIndustryTool(app),
    hq: createHQTool(app),
    objects: createObjectsTool(app),
    signal: createSignalTool(app),
    sign: createSignTool(app),
    dock: createShipTool(app, 'dock'),
    shipDepot: createShipTool(app, 'shipDepot'),
    buoy: createShipTool(app, 'buoy'),
    canal: createCanalTool(app),
    lock: createLockTool(app),
    highway: createHighwayTool(app),
    roundabout: createRoundaboutTool(app),
    interchange: createInterchangeTool(app),
    trafficLights: createTrafficLightsTool(app),
    junctionInspector: createJunctionInspectorTool(app),
    roundaboutMini: createRoundaboutSizedTool(app, 2),
    roundaboutGrand: createRoundaboutSizedTool(app, 5),
    roundaboutSpiral: createSpiralRoundaboutTool(app),
    cloverleaf: createCloverleafTool(app),
    trumpet: createTrumpetTool(app),
    addLane: createAddLaneTool(app),
    removeLane: createRemoveLaneTool(app),
    cityBuilding: createCityBuildingTool(app),
    nationBuilding: createNationBuildingTool(app),
    zone: createZoneTool(app, 'R'),
    utility_link: createUtilityLinkTool(app),
    conduit: createConduitTool(app),
  };
}
