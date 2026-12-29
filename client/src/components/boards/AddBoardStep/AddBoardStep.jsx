/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

import React, { useId } from 'react';
import PropTypes from 'prop-types';
import { useTranslation } from 'react-i18next';
import { Button, Form } from 'semantic-ui-react';
import { Input } from '../../../lib/custom-ui';

import { useForm } from '../../../hooks';

import styles from './AddBoardStep.module.scss';

const AddBoardStep = React.memo(({ onSave, onCancel, pending, submitLabel, initialValues }) => {
  const [t] = useTranslation();
  const id = useId();
  const [data, handleFieldChange] = useForm(initialValues || { name: '' });
  const name = data.name.trim();

  return (
    <Form onSubmit={() => !pending && name && onSave({ name })}>
      <label htmlFor={id} className={styles.text}>
        {t('common.title')}
      </label>
      <Input
        fluid
        id={id}
        name="name"
        value={data.name}
        maxLength={128}
        required
        disabled={pending}
        className={styles.field}
        onChange={handleFieldChange}
      />
      <Button positive type="submit" disabled={pending || !name} content={submitLabel} />
      <Button type="button" disabled={pending} onClick={onCancel} content={t('action.cancel')} />
    </Form>
  );
});

AddBoardStep.propTypes = {
  initialValues: PropTypes.shape({ name: PropTypes.string }),
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  pending: PropTypes.bool.isRequired,
  submitLabel: PropTypes.string.isRequired,
};

AddBoardStep.defaultProps = { initialValues: null };

export default AddBoardStep;
