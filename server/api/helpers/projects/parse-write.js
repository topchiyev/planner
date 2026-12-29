const Machine = require('machine');
const { idInput } = require('../../../utils/inputs');

// Validate only after checking project access. Action inputs would reject a
// malformed field before authorization and discard unrecognized legacy keys.
const retired = [
  'type',
  'ownerProjectManagerId',
  'owner_project_manager_id',
  'ownerProjectManager',
];
const invalid = (message, problems = [message]) => ({
  error: { code: 'E_MISSING_OR_INVALID_PARAMS', message, problems },
});

const validators = new Map();
const validator = (creating) => {
  if (!validators.has(creating)) {
    const inputs = {
      name: { type: 'string', isNotEmptyString: true, required: creating, maxLength: 128 },
      description: { type: 'string', isNotEmptyString: true, maxLength: 1024, allowNull: true },
    };
    if (!creating) {
      Object.assign(inputs, {
        backgroundImageId: { ...idInput, allowNull: true },
        backgroundType: {
          type: 'string',
          isIn: Object.values(Project.BackgroundTypes),
          allowNull: true,
        },
        backgroundGradient: { type: 'string', isIn: Project.BACKGROUND_GRADIENTS, allowNull: true },
        isHidden: { type: 'boolean' },
        isFavorite: { type: 'boolean' },
      });
    }
    const validate = Machine.build({
      friendlyName: 'Validate project write',
      sync: true,
      inputs,
      fn: (values, exits) => exits.success(values),
    });
    validators.set(creating, (params) => validate(_.pick(params, Object.keys(inputs))).now());
  }
  return validators.get(creating);
};

module.exports = {
  sync: true,
  inputs: {
    request: { type: 'ref', required: true },
    creating: { type: 'boolean', defaultsTo: false },
  },
  fn({ request, creating }) {
    const params = request.allParams();
    if (retired.some((key) => Object.hasOwn(params, key))) {
      return invalid(
        'Project visibility and ownership are no longer supported. Reload Planner or upgrade your client and remove these fields.',
      );
    }
    try {
      const values = validator(creating)(params);
      if (_.isEmpty(values)) return invalid('Provide at least one project field.');
      return { values };
    } catch (error) {
      if (error.code !== 'E_INVALID_ARGINS') throw error;
      return invalid('Invalid project fields.', error.problems);
    }
  },
};
