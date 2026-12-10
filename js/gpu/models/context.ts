/** Read-only world context the object mesh builder needs beyond the tile grid (see ctxFromState.ts for the live adapter). */
export interface ObjCtx {
  industry(id: number): { typeId: string; x: number; y: number; w: number; h: number } | undefined;
  /** nation buildings / construction sites whose anchor tile lies in chunk (cx,cy) */
  nationIn(cx: number, cy: number): { buildingId?: string; id?: string; x: number; y: number; footprint?: number[]; isSite?: boolean; progress?: number }[];
  season: string;
  /** 'temperate' | 'arctic' | 'tropic' | 'toyland' | 'desert' */
  climate: string;
  /** nation era index (deposit reveal) or null = reveal all */
  eraIndex: number | null;
  /** cheap change key of everything above (folded into the chunk signature) */
  key: number;
}
