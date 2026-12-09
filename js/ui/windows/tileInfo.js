/**
 * Tile / Query info window: shows game.tileInfo(x,y).lines plus links to the
 * town / industry / station / depot found on that tile, and 1-click removal for
 * any factory conduits or utility corridors crossing the tile.
 */
import { el, clear } from '../dom.js';

const UTILITY_KIND_LABELS = {
  power_line: 'Power Line',
  water_pipe: 'Water Pipe',
  heating_pipe: 'Heating Pipe',
};

function formatUtilityKind(kind) {
  return UTILITY_KIND_LABELS[kind] || String(kind || 'Utility').replace(/_/g, ' ');
}

function formatConduitKind(kind) {
  return kind === 'pipeline' ? 'Pipeline' : 'Conveyor';
}

/**
 * @param {import('../app.js').App} app
 * @param {{x:number,y:number}} pos
 */
export function openTileInfo(app, pos) {
  app.wm.close('tileInfo');
  return app.wm.open('tileInfo', {
    title: 'Tile ' + pos.x + ', ' + pos.y,
    width: 300,
    build(body) {
      const lines = el('div.info-lines');
      const corridors = el('div.tile-corridors');
      const links = el('div.btn-row');
      body.append(lines, corridors, links);
      let sig = '';
      const refresh = () => {
        const info = app.game.tileInfo(pos.x, pos.y);
        const fcList = Array.isArray(info.factoryConduits) ? info.factoryConduits : [];
        const ulList = Array.isArray(info.utilityLinks) ? info.utilityLinks : [];

        const s = JSON.stringify(info.lines)
          + (info.station ? info.station.id : '')
          + (info.depot ? info.depot.id : '')
          + (info.nationStructure ? `${info.nationStructure.id}:${info.nationStructure.kind}` : '')
          + '|fc:' + fcList.map((l) => `${l.id}:${l.kind}:${l.lastResId || ''}:${l.lastMoved || 0}/${l.throughput || 0}`).join(',')
          + '|ul:' + ulList.map((l) => `${l.id}:${l.kind}`).join(',');
        if (s === sig) return;
        sig = s;

        clear(lines);
        for (const l of info.lines || []) lines.appendChild(el('div.info-line', { text: l }));

        clear(corridors);
        for (const link of fcList) {
          const label = `${formatConduitKind(link.kind)} · ${link.lastResId || 'idle'} (${Math.round(link.lastMoved || 0)}/${link.throughput || 0})`;
          const row = el('div.list-row', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginTop: '4px' } },
            el('span.small.mono', { text: label }),
            el('button.btn.sm.danger', {
              type: 'button',
              text: 'Remove',
              onclick: () => {
                if (typeof app.game?.removeFactoryConduit === 'function') {
                  app.game.removeFactoryConduit(link.id);
                }
                sig = '';
                refresh();
              },
            }));
          corridors.appendChild(row);
        }
        for (const link of ulList) {
          const label = `Corridor: ${formatUtilityKind(link.kind)}`;
          const row = el('div.list-row', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginTop: '4px' } },
            el('span.small.mono', { text: label }),
            el('button.btn.sm.danger', {
              type: 'button',
              text: 'Remove',
              onclick: () => {
                if (typeof app.game?.removeUtilityLink === 'function') {
                  app.game.removeUtilityLink(pos.x, pos.y, link.kind);
                }
                sig = '';
                refresh();
              },
            }));
          corridors.appendChild(row);
        }

        clear(links);
        if (info.town) links.appendChild(el('button.btn', { type: 'button', text: 'Town: ' + info.town.name, onclick: () => app.open('town', info.town.id) }));
        if (info.industry) links.appendChild(el('button.btn', { type: 'button', text: info.industry.name, onclick: () => app.open('industry', info.industry.id) }));
        if (info.station) links.appendChild(el('button.btn', { type: 'button', text: 'Station: ' + info.station.name, onclick: () => app.open('station', info.station.id) }));
        if (info.depot) links.appendChild(el('button.btn', { type: 'button', text: 'Open depot', onclick: () => app.open('depot', info.depot.id) }));
        if (info.nationStructure) {
          const ns = info.nationStructure;
          const label = ns.kind === 'nation_site' ? 'Cancel Site' : 'Demolish';
          links.appendChild(el('button.btn', {
            type: 'button',
            text: label,
            onclick: () => {
              const res = app.demolishNationStructure(ns.id);
              if (res?.ok) {
                app.wm.close('tileInfo');
              } else {
                refresh();
              }
            },
          }));
        }
      };
      return refresh;
    },
  }, { x: 12, y: 12 });
}
