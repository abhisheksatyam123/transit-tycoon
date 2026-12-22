/** Bottom command bar: holds the build and selection sections and applies the era theme. */
export function createCommandBar({ buildSection, selSection }) {

  // ---- 2. Bottom RTS Command Bar (Build + Selected Building Train Queue + Inspector) ----
  const cmdbar = document.createElement('div');
  cmdbar.className = 'civ-rts-cmdbar';
  cmdbar.append(buildSection, selSection);

  function update({ inCampaign, eraIdx }) {
    // Singularity campaign: transport is the tile network (carts, roads, rail from the main toolbar), so the free-form
    // spline sandbox ('spawn a train / plane / ship') and its counters are hidden; military actions show up once the
    // building that trains them belongs to your era, and era-locked buildings are not listed.
    cmdbar.classList.toggle('is-campaign', inCampaign);
    // Frame material for the campaign split panels follows the player
    // faction era exactly like the campaign top bar's ctb-theme-* classes:
    // eras 0-1 wood/rope, 2-3 riveted iron, 4+ sci-fi glass.
    const campTheme = eraIdx <= 1 ? 'wood' : eraIdx <= 3 ? 'iron' : 'glass';
    const shudTheme = eraIdx === 0
      ? 'wood'
      : eraIdx <= 2
        ? 'stone'
        : eraIdx === 3
          ? 'iron'
          : eraIdx === 4
            ? 'brass'
            : eraIdx <= 6
              ? 'steel'
              : 'glass';
    for (const panelEl of [buildSection, selSection]) {
      panelEl.classList.toggle('ctb-theme-wood', campTheme === 'wood');
      panelEl.classList.toggle('ctb-theme-iron', campTheme === 'iron');
      panelEl.classList.toggle('ctb-theme-glass', campTheme === 'glass');
    }
    selSection.dataset.shudTheme = shudTheme;
    cmdbar.dataset.campaignTheme = campTheme;
  }

  return { el: cmdbar, update };
}
