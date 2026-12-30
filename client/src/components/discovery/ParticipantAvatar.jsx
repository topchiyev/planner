import React from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import upperFirst from 'lodash/upperFirst';

import { getBackgroundClass, getInitials } from '../users/UserAvatar/appearance';
import avatar from '../users/UserAvatar/UserAvatar.module.scss';
import styles from './ParticipantAvatar.module.scss';

export default function ParticipantAvatar({ member, size, gravatarUrl, title }) {
  const name = member?.name?.trim();
  const src = member && member.eligible !== false && (member.avatarUrl || gravatarUrl);
  return (
    <span
      aria-hidden="true"
      title={title}
      className={classNames(
        avatar.wrapper,
        avatar[`wrapper${upperFirst(size)}`],
        styles.circle,
        name ? getBackgroundClass(name) : styles.unknown,
      )}
    >
      {/* A new source starts hidden; failed loads simply leave the initials visible. */}
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          hidden
          onLoad={(event) => event.currentTarget.removeAttribute('hidden')}
        />
      )}
      <span className={avatar.initials}>{(name && getInitials(name)) || '?'}</span>
    </span>
  );
}

ParticipantAvatar.propTypes = {
  member: PropTypes.shape({
    name: PropTypes.string,
    eligible: PropTypes.bool,
    avatarUrl: PropTypes.string,
  }),
  size: PropTypes.oneOf(['tiny', 'small', 'medium']),
  gravatarUrl: PropTypes.string,
  title: PropTypes.string,
};

ParticipantAvatar.defaultProps = {
  member: null,
  size: 'medium',
  gravatarUrl: null,
  title: null,
};
