import type { AgentToolStep, AgentUiAction } from '../types';

export function formatAgentActionLabel(action: AgentUiAction): string {
  switch (action.type) {
    case 'fly_to':
      return `Carte → ${action.placeName || `${action.latitude.toFixed(2)}, ${action.longitude.toFixed(2)}`}`;
    case 'apply_spectral_index':
      return `Indice ${action.index}`;
    case 'set_basemap':
      return `Fond ${action.basemap}`;
    case 'set_view_mode':
      return `Vue ${action.viewMode.toUpperCase()}`;
    case 'open_tab':
      return `Module ${action.tab}`;
    case 'reset_zone':
      return 'Zone réinitialisée';
  }
}

export function formatAgentToolLabel(step: AgentToolStep): string {
  switch (step.tool) {
    case 'get_live_app_state':
      return 'Lecture état app';
    case 'geocode_place':
      return 'Localisation';
    case 'analyze_zone':
      return 'Analyse climat & sol';
    case 'fetch_earth_science':
      return 'Sciences de la Terre';
    case 'search_spectral_indices':
      return 'Catalogue spectral';
    case 'control_orbis_ui':
      return 'Action interface';
    default:
      return step.tool;
  }
}

export function filterNewAgentActions(
  incoming: AgentUiAction[],
  seenIds: Set<string>,
  maxSeen = 200
): AgentUiAction[] {
  const unseen: AgentUiAction[] = [];
  for (const act of incoming) {
    if (!act || !act.id || seenIds.has(act.id)) continue;
    seenIds.add(act.id);
    unseen.push(act);
  }
  while (seenIds.size > maxSeen) {
    const oldest = seenIds.values().next().value;
    if (!oldest) break;
    seenIds.delete(oldest);
  }
  return unseen;
}
