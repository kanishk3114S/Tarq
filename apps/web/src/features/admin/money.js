const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

/** Rupees, with the grouping people in India read. @param {number} amount */
export const rupees = (amount) => whole.format(amount);
