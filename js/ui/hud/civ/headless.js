/** The HUD without a DOM: same methods, only flags, sound and startBuild. */

export function createHeadlessHud(ctx, playNewSfx, startBuild) {
  let techModalOpen = false;
  let diploModalOpen = false;
  let warStatsModalOpen = false;
  let skirmishModalOpen = false;
  let objectivesModalOpen = false;
  let victorySummaryModalOpen = false;
  return {
    el: null,
    update() {
      playNewSfx();
    },
    setGame(nextGame) { ctx.game = nextGame || null; },
    startBuild,
    openTechTree() { techModalOpen = true; },
    closeTechTree() { techModalOpen = false; },
    toggleTechTree() { techModalOpen = !techModalOpen; },
    openDiplomacy() { diploModalOpen = true; },
    closeDiplomacy() { diploModalOpen = false; },
    toggleDiplomacy() { diploModalOpen = !diploModalOpen; },
    openWarStats() { warStatsModalOpen = true; },
    closeWarStats() { warStatsModalOpen = false; },
    toggleWarStats() { warStatsModalOpen = !warStatsModalOpen; },
    openSkirmish() { skirmishModalOpen = true; },
    closeSkirmish() { skirmishModalOpen = false; },
    toggleSkirmish() { skirmishModalOpen = !skirmishModalOpen; },
    openObjectives() { objectivesModalOpen = true; },
    closeObjectives() { objectivesModalOpen = false; },
    toggleObjectives() { objectivesModalOpen = !objectivesModalOpen; },
    openVictorySummary() { victorySummaryModalOpen = true; },
    closeVictorySummary() { victorySummaryModalOpen = false; },
    toggleVictorySummary() { victorySummaryModalOpen = !victorySummaryModalOpen; },
    destroy() {},
  };
}
