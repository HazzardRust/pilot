'use strict';

// Bulk tiers, highest first: a line of at least `min` units gets `off` (a fraction) off its price.
const TIERS = [
  { min: 50, off: 0.2 },
  { min: 10, off: 0.1 },
];

/** The fraction off a line of `qty` units. */
function discountFor(qty) {
  const tier = TIERS.find((t) => qty > t.min);
  return tier ? tier.off : 0;
}

module.exports = { TIERS, discountFor };
