/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

/**
 * terms hook
 *
 * @description :: A hook definition. Extends Sails by adding shadow routes, implicit actions,
 *                 and/or initialization logic.
 * @docs        :: https://sailsjs.com/docs/concepts/extending-sails/hooks
 */

const fsPromises = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

const hashContent = (content) => crypto.createHash('sha256').update(content).digest('hex');

module.exports = function defineTermsHook(sails) {
  const { termsPath } = sails.config.custom;
  const directory = termsPath ? path.resolve(sails.config.appPath, termsPath) : null;
  let languages = [];
  let defaultLanguage;
  let signature;

  const getLanguages = async () => {
    const entries = await fsPromises.readdir(directory, {
      withFileTypes: true,
    });

    return entries
      .filter(
        (entry) => (entry.isFile() || entry.isSymbolicLink()) && path.extname(entry.name) === '.md',
      )
      .map((entry) => path.basename(entry.name, '.md'))
      .sort();
  };

  const getContent = (language) =>
    fsPromises.readFile(path.join(directory, `${language}.md`), 'utf8');

  return {
    /**
     * Runs when this Sails app loads/lifts.
     */

    async initialize() {
      sails.log.info('Initializing custom hook (`terms`)');

      if (!directory) {
        return;
      }

      languages = await getLanguages();
      if (languages.length === 0) {
        throw new Error('TERMS_PATH must contain at least one Markdown file named for a locale.');
      }

      defaultLanguage = languages.includes(sails.config.i18n.defaultLocale)
        ? sails.config.i18n.defaultLocale
        : languages[0];

      const content = await getContent(defaultLanguage);
      signature = hashContent(content);
    },

    async getPayload(language) {
      if (!defaultLanguage) {
        return null;
      }

      if (!language || !languages.includes(language)) {
        language = defaultLanguage; // eslint-disable-line no-param-reassign
      }

      const content = await getContent(language);

      return {
        language,
        content,
        signature,
      };
    },

    getLanguages() {
      return languages;
    },

    isSignatureValid(value) {
      return !!signature && value === signature;
    },
  };
};
