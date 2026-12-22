/** Tree grove and resource node inspectors. */

import { createResourceInspector } from './resourceInspector.js';
import { createTreeInspector } from './treeInspector.js';

export function createNodeInspectors(ctx, parts) {
  return {
    renderTreeInspector: createTreeInspector(ctx, parts),
    renderResourceInspector: createResourceInspector(ctx, parts),
  };
}
