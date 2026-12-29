/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import selectors from '../../../selectors';
import entryActions from '../../../entry-actions';
import { ProjectGroups } from '../../../constants/Enums';
import { ProjectGroupIcons } from '../../../constants/Icons';
import Projects from './Projects';

const titles = {
  [ProjectGroups.MANAGED]: 'common.managedProjects',
  [ProjectGroups.MEMBER]: 'common.memberProjects',
  [ProjectGroups.OTHER]: 'common.otherProjects',
};

const GroupedProjectsView = React.memo(() => {
  const groups = useSelector(selectors.selectFilteredProjectIdsByGroupForCurrentUser);
  const canAdd = useSelector(selectors.selectCanCreateProject);
  const dispatch = useDispatch();
  const handleAdd = useCallback(() => {
    dispatch(entryActions.openAddProjectModal());
  }, [dispatch]);

  return (
    <>
      {Object.values(ProjectGroups).map((group) => {
        const onAdd = group === ProjectGroups.MANAGED && canAdd ? handleAdd : undefined;
        return (
          (groups[group].length > 0 || onAdd) && (
            <Projects
              key={group}
              ids={groups[group]}
              title={titles[group]}
              titleIcon={ProjectGroupIcons[group]}
              onAdd={onAdd}
            />
          )
        );
      })}
    </>
  );
});

export default GroupedProjectsView;
