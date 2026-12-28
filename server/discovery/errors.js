class DiscoveryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = 'DiscoveryError';
  }
}

const check = (condition, status = 400, message = 'Invalid input') => {
  if (!condition) throw new DiscoveryError(status, message);
};

module.exports = { DiscoveryError, check };
