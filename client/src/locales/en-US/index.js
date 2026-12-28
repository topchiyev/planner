import merge from 'lodash/merge';

import login from './login';
import core from './core';
import discovery from './discovery';

export default {
  language: 'en-US',
  country: 'us',
  name: 'English',
  embeddedLocale: merge(login, core, { translation: { discovery } }),
};
