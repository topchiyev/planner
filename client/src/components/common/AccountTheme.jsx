import React, { useLayoutEffect } from 'react';
import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';
import { ThemeProvider, useThemeValue } from '@gravity-ui/uikit';

import selectors from '../../selectors';

// Use Gravity's resolved theme for CSS, native controls and browser chrome too.
function DocumentTheme() {
  const resolved = useThemeValue();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
      .getPropertyValue('--canvas')
      .trim();
  }, [resolved]);
  return null;
}

function AccountTheme({ children }) {
  const mode = useSelector((state) => selectors.selectCurrentUser(state)?.themeMode);
  return (
    <ThemeProvider theme={mode || 'system'}>
      <DocumentTheme />
      {children}
    </ThemeProvider>
  );
}

AccountTheme.propTypes = { children: PropTypes.node.isRequired };

export default AccountTheme;
