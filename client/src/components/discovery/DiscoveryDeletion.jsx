import React, { createContext, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate } from 'react-router';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { deleteDiscovery } from '../../api/discoveries';
import useLeaveGuard from './useLeaveGuard';

const Context = createContext(null);
export const useDiscoveryDeletion = () => useContext(Context);

// A socket refresh may remove Settings or the whole workspace before the
// delete response arrives. Keep the operation on the initiating route only.
export default function DiscoveryDeletion({ children }) {
  const dispatch = useDispatch();
  const token = useSelector(selectors.selectAccessToken);
  const [{ status, destination }, setDeletion] = useState({});
  useLeaveGuard({ busy: status === 'pending' });

  const value = useMemo(
    () => ({
      status,
      async remove(item) {
        setDeletion({ status: 'pending' });
        try {
          await deleteDiscovery(item, { Authorization: `Bearer ${token}` });
          setDeletion({
            destination: Paths.PROJECTS.replace(':id', item.projectId),
          });
        } catch {
          setDeletion({ status: 'failed' });
        } finally {
          dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
        }
      },
    }),
    [dispatch, status, token],
  );

  if (destination) {
    return <Navigate to={destination} replace state={{ afterDiscoveryDelete: true }} />;
  }
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

DiscoveryDeletion.propTypes = { children: PropTypes.node.isRequired };
