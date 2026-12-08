import { createClerkClient } from '@clerk/backend';
import type { Authenticate } from './app';

/**
 * Verifies the Clerk session token sent as `Authorization: Bearer`. The workspace is the active organisation,
 * or the user's own id when they have none selected (a personal workspace).
 */
export function clerkAuth(secretKey: string, publishableKey: string, authorizedParties?: string[]): Authenticate {
  const clerk = createClerkClient({ secretKey, publishableKey });
  return async (req) => {
    try {
      const state = await clerk.authenticateRequest(req, { authorizedParties });
      if (!state.isAuthenticated) return null;
      const a = state.toAuth();
      return a.userId ? { orgId: a.orgId ?? a.userId, userId: a.userId } : null;
    } catch { return null; }
  };
}
