import React, { useLayoutEffect, useMemo } from 'react';
import PropTypes from 'prop-types';
import Frame, { useFrame } from 'react-frame-component';
import { useThemeValue } from '@gravity-ui/uikit';

function FrameTheme() {
  const { document: frameDocument } = useFrame();
  const theme = useThemeValue();
  useLayoutEffect(() => {
    frameDocument.documentElement.dataset.theme = theme;
    frameDocument.body.className = `g-root g-root_theme_${theme}`;
  }, [frameDocument, theme]);
  return null;
}

function PreviewFrame({ children, className }) {
  const css = useMemo(
    () =>
      [
        ...Array.from(document.styleSheets).flatMap((sheet) =>
          Array.from(sheet.cssRules, (rule) => rule.cssText),
        ),
        '#app{background:var(--surface);min-width:fit-content;overflow-x:visible}',
        '.frame-content{padding:40px}.frame-content>pre{margin:0}.hljs{padding:0}',
        '::-webkit-scrollbar{height:10px}',
        '.ui.pagination.menu{display:flex;justify-content:center;margin-top:20px;padding:10px 0}',
      ].join(''),
    [],
  );

  return (
    <Frame
      initialContent='<!doctype html><html><head></head><body id="app"><div></div></body></html>'
      head={<style>{css}</style>}
      className={className}
    >
      <FrameTheme />
      {children}
    </Frame>
  );
}

PreviewFrame.propTypes = {
  children: PropTypes.node.isRequired,
  className: PropTypes.string.isRequired,
};

export default PreviewFrame;
