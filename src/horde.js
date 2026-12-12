export const MAX_ACTIVE_ZOMBIES = 18;

export function syncActiveRoster(run) {
  run.enemies = run.roster.filter(e => !e.dead);
}
