import React, { useId, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import styles from './Workspace.module.scss';

function WorkspaceDialog({ title, children, onClose }) {
  const ref = useRef(null);
  const titleId = useId();
  const [t] = useTranslation();
  useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    node.querySelector('input[type="search"]')?.focus();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={styles.dialog}
      onCancel={onClose}
      onKeyDownCapture={(event) => {
        // A nonempty search field otherwise consumes Escape to clear its text.
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onPointerDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className={styles.sheet}>
        <div className={styles.bar}>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className={styles.icon}
            onClick={onClose}
            aria-label={t('discovery.treeClose')}
            title={t('discovery.treeClose')}
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

WorkspaceDialog.propTypes = {
  title: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default WorkspaceDialog;
