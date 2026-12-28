import english from '../../locales/en-US/discovery';
import german from '../../locales/de-DE/discovery';
import french from '../../locales/fr-FR/discovery';
import russian from '../../locales/ru-RU/discovery';
import ukrainian from '../../locales/uk-UA/discovery';

// The existing locale checker only reads literal keys in core.js and login.js.
const placeholders = (text) => (text.match(/{{[^}]+}}/g) || []).sort();

test.each(Object.entries({ german, french, russian, ukrainian }))(
  'Discovery %s covers all labels and preserves interpolation',
  (_, messages) => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort());
    Object.entries(messages).forEach(([key, text]) => {
      expect(text.trim()).not.toBe('');
      expect(placeholders(text)).toEqual(placeholders(english[key]));
    });
  },
);
