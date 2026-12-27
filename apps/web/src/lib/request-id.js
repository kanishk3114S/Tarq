/** @returns {string} an id the api accepts and repeats in its logs and replies */
export const newRequestId = () => `req_${crypto.randomUUID().replaceAll('-', '')}`;
