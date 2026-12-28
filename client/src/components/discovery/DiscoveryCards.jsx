import React, { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Icon } from 'semantic-ui-react';

import selectors from '../../selectors';
import ActionTypes from '../../constants/ActionTypes';
import Paths from '../../constants/Paths';
import { listDiscoveries, changeCardLink } from '../../api/discoveries';
import styles from './DiscoveryPage.module.scss';

const canLink = (item) => item.isMember && ['draft', 'active'].includes(item.status);

function DiscoveryCards({ cardId }) {
  const [t] = useTranslation();
  const token = useSelector(selectors.selectAccessToken);
  const projects = useSelector(selectors.selectProjectDiscoveries);
  const dispatch = useDispatch();
  const [response, setResponse] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    if (projects.length) {
      listDiscoveries({ cardId }, { Authorization: `Bearer ${token}` })
        .then(({ items }) => {
          if (current) {
            setResponse({ projects, items });
          }
        })
        .catch(() => {
          if (current) {
            setResponse({ projects, items: null });
          }
        });
    } else {
      setResponse(null);
    }
    return () => {
      current = false;
    };
  }, [projects, cardId, token]);

  const refresh = () => dispatch({ type: ActionTypes.DISCOVERIES_REFRESH });
  const update = async (item, linked) => {
    setFailed(false);
    setBusy(true);
    try {
      await changeCardLink(item, cardId, linked, { Authorization: `Bearer ${token}` });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  if (response?.projects !== projects) {
    return null;
  }
  if (!response.items) {
    return <Button onClick={refresh}>{t('discovery.retryList')}</Button>;
  }
  const available = projects.filter(
    (item) => canLink(item) && !response.items.some((linked) => linked.id === item.id),
  );
  if (!available.length && !response.items.length) {
    return null;
  }

  return (
    <section className={styles.panel}>
      <strong>
        <Icon name="compass outline" />
        {t('discovery.discoveries')}
      </strong>
      {failed && <p role="alert">{t('discovery.writeFailed')}</p>}
      {response.items.map((item) => (
        <div key={item.id} className={styles.row}>
          <Link to={Paths.DISCOVERY.replace(':id', item.id)}>{item.title}</Link>
          {canLink(item) && (
            <Button size="small" disabled={busy} onClick={() => update(item, false)}>
              {t('discovery.unlinkCard')}
            </Button>
          )}
        </div>
      ))}
      {!!available.length && (
        <details>
          <summary>{t('discovery.linkDiscovery')}</summary>
          {available.map((item) => (
            <Button size="small" key={item.id} disabled={busy} onClick={() => update(item, true)}>
              {item.title}
            </Button>
          ))}
        </details>
      )}
    </section>
  );
}

DiscoveryCards.propTypes = { cardId: PropTypes.string.isRequired };
export default DiscoveryCards;
