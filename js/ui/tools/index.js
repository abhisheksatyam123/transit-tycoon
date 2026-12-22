/**
 * Tool registry. A tool receives tile coordinates from input.js:
 *   move(tile) on hover, down(tile) on left press, up(tile) on left release,
 *   key(event) for tool-specific keys (return true if consumed), cancel() on deactivate.
 */
import { createTramTool } from './transport/tram.js';
import { createRailTool } from './transport/rail.js';
import { createRoadTool } from './transport/road.js';
import { createStationTool } from './transport/station.js';
import { createBusStopTool } from './transport/busStop.js';
import { createTramStopTool } from './transport/tramStop.js';
import { createTruckStopTool } from './transport/truckStop.js';
import { createBusTerminalTool, createTruckTerminalTool } from './transport/terminal.js';
import { createDepotTool } from './transport/depot.js';
import { createDemolishTool } from './demolish.js';
import { createElectrifyTool } from './transport/electrify.js';
import { createWaypointTool, createRoadWaypointTool } from './transport/waypoint.js';
import { createQueryTool } from './query.js';
import { createAirportTool } from './transport/airport.js';
import { createTerraformTool } from './terraform.js';
import { createPlantTool } from './city/plant.js';
import { createFoundTownTool, createFundIndustryTool } from './city/found.js';
import { createHQTool } from './city/hq.js';
import { createObjectsTool } from './objects.js';
import { createSignalTool } from './transport/signal.js';
import { createOneWayTool } from './transport/oneWay.js';
import { createShipTool } from './transport/ship.js';
import { createCanalTool, createLockTool } from './transport/canal.js';
import { createSignTool } from './sign.js';
import { createHighwayTool, createRoundaboutTool, createInterchangeTool, createTrafficLightsTool, createJunctionInspectorTool, createRoundaboutSizedTool, createSpiralRoundaboutTool, createCloverleafTool, createTrumpetTool, createAddLaneTool, createRemoveLaneTool } from './transport/trafficInfra.js';
import { createCityBuildingTool, createZoneTool } from './city/cityBuilding.js';
import { createBlueprintTool } from './blueprint.js';
import { createWaterTool } from './transport/water.js';
import { createViaductTool } from './transport/viaduct.js';
import { createUtilityLinkTool } from './city/utilityLink.js';
import { createConduitTool } from './city/conduit.js';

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
 * @param {import('../core/app.js').App} app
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
    zone: createZoneTool(app, 'R'),
    utility_link: createUtilityLinkTool(app),
    conduit: createConduitTool(app),
  };
}
