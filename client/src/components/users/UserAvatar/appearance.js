/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import upperFirst from 'lodash/upperFirst';
import camelCase from 'lodash/camelCase';

import styles from './UserAvatar.module.scss';

const COLORS = [
  'emerald',
  'peter-river',
  'wisteria',
  'carrot',
  'alizarin',
  'turquoise',
  'midnight-blue',
];

export const getInitials = (name) => {
  const words = name
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return [...words[0]].slice(0, 2).join('');
  return words
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('');
};

export const getBackgroundClass = (name) => {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) {
    sum += name.charCodeAt(i);
  }

  const color = COLORS[sum % COLORS.length];
  return styles[`background${upperFirst(camelCase(color))}`];
};
