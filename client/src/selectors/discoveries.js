import { createSelector } from 'reselect';
import { selectPathsMatch, selectPath } from './router';
import Paths from '../constants/Paths';

export const selectDiscoveryIndex = (state) => state.discoveries;

export const selectDiscoveryProjectId = createSelector(
  selectPathsMatch,
  selectPath,
  (match, path) => (match?.pattern.path === Paths.PROJECTS ? match.params.id : path.projectId),
);

// A Discovery-only project shell must not make any board or roster available.
export const selectProjectDiscoveries = createSelector(
  selectDiscoveryIndex,
  selectDiscoveryProjectId,
  ({ items }, projectId) => items?.filter((item) => item.projectId === projectId) || [],
);

export default { selectDiscoveryIndex, selectProjectDiscoveries, selectDiscoveryProjectId };
