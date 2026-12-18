const { validationResult } = require('express-validator');

module.exports = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const safeErrors = errors.array().map(({ value, ...error }) => error);
  return res.status(400).json({
    success: false,
    message: safeErrors[0].msg || 'Request validation failed.',
    errors: safeErrors
  });
};
