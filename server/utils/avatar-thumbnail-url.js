module.exports = ({ uploadedFileId, extension }) =>
  `${sails.config.custom.baseUrl}/user-avatars/${uploadedFileId}/cover-180.${extension}`;
