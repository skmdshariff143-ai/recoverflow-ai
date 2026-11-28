// `next start` runs with NODE_ENV=production, where /trigger needs the admin bearer token.
// Test-only value; playwright.config.ts passes the same one to the local server.
export const E2E_ADMIN_TRIGGER_SECRET = process.env.ADMIN_TRIGGER_SECRET || 'e2e-only-admin-trigger-secret-not-for-prod';
export const triggerAuthHeaders = { Authorization: `Bearer ${E2E_ADMIN_TRIGGER_SECRET}` };
