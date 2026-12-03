import React from 'react';
import PropTypes from 'prop-types';

import Artwork from '../../assets/images/branding.svg?react';
import styles from './Brand.module.scss';

// Keep one inline copy of the supplied artwork, including when About is open
// over the header. Each placement references its full lockup or just its mark.
export function BrandArtwork() {
  return (
    <svg aria-hidden="true" width="0" height="0" className={styles.source}>
      <defs>
        <Artwork />
      </defs>
    </svg>
  );
}

function Brand({ compactHeader }) {
  return (
    <span className={compactHeader ? styles.header : styles.brand} role="img" aria-label="Planner">
      <svg aria-hidden="true" viewBox="0 0 1188 248" className={styles.full}>
        <use href="#Layer_1" />
      </svg>
      {compactHeader && (
        <svg aria-hidden="true" viewBox="0 0 350 248" className={styles.mark}>
          <use href="#icon" />
        </svg>
      )}
    </span>
  );
}

Brand.propTypes = { compactHeader: PropTypes.bool };
Brand.defaultProps = { compactHeader: false };

export default Brand;
