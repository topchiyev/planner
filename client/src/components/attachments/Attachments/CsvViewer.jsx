/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import Papa from 'papaparse';
import { Loader, Pagination, Table } from 'semantic-ui-react';

import PreviewFrame from './PreviewFrame';

import styles from './CsvViewer.module.scss';

const ROWS_PER_PAGE = 50;

const CsvViewer = React.memo(({ src, className }) => {
  const [rows, setRows] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);

  const handlePageChange = useCallback((_, { activePage }) => {
    setCurrentPage(activePage);
  }, []);

  useEffect(() => {
    async function fetchFile() {
      try {
        const response = await fetch(src, {
          credentials: 'include',
        });

        const text = await response.text();

        Papa.parse(text, {
          skipEmptyLines: true,
          complete: ({ data }) => {
            setRows(data);
          },
        });
      } catch {
        /* empty */
      }
    }

    fetchFile();
  }, [src]);

  if (rows === null) {
    return <Loader active size="big" />;
  }

  const startIndex = (currentPage - 1) * ROWS_PER_PAGE;
  const endIndex = startIndex + ROWS_PER_PAGE;
  const currentRows = rows.slice(startIndex, endIndex);
  const totalPages = Math.ceil(rows.length / ROWS_PER_PAGE);

  return (
    <PreviewFrame className={classNames(styles.wrapper, className)}>
      <div>
        <Table celled compact>
          <Table.Header>
            <Table.Row>
              {rows[0].map((cell) => (
                <Table.HeaderCell key={cell}>{cell}</Table.HeaderCell>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {currentRows.slice(1).map((row) => (
              <Table.Row key={row}>
                {row.map((cell) => (
                  <Table.Cell key={cell}>{cell}</Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
      {totalPages > 1 && (
        <Pagination
          secondary
          pointing
          totalPages={totalPages}
          activePage={currentPage}
          firstItem={null}
          lastItem={null}
          onPageChange={handlePageChange}
        />
      )}
    </PreviewFrame>
  );
});

CsvViewer.propTypes = {
  src: PropTypes.string.isRequired,
  className: PropTypes.string,
};

CsvViewer.defaultProps = {
  className: undefined,
};

export default CsvViewer;
