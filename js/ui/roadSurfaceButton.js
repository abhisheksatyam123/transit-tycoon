/** Surface a registry road button should lay: explicit item.roadSurface, else Dirt Trail -> dirt, Industrial+ -> asphalt, other -> cobble. */
export function roadSurfaceForButton(item) {
  if (item && ['dirt', 'gravel', 'cobble', 'asphalt'].includes(item.roadSurface)) return item.roadSurface;
  const id = String(item?.id || ''), label = String(item?.label || '');
  if (/dirt|trail/i.test(label) || id === 'stone_road') return 'dirt';
  if (/^(ind|mod|ai|info|sing)_/i.test(id) || /asphalt|highway/i.test(label)) return 'asphalt';
  return 'cobble';
}
