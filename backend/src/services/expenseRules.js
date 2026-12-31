/** Salary and agent commission are released by the owner; admin logs everything else. */
const { can } = require('../middleware/auth');
const { ApiError } = require('../utils/http');

const CATEGORY_CODES = ['general', 'food', 'utilities', 'salary', 'agent_commission'];
const OWNER_ONLY = ['salary', 'agent_commission'];

function assertCategoryAllowed(user, code) {
  if (OWNER_ONLY.includes(code) && !can(user, 'commissions.manage')) {
    throw ApiError.forbidden('Only the owner can record salary and agent commission.');
  }
}

module.exports = { CATEGORY_CODES, OWNER_ONLY, assertCategoryAllowed };
