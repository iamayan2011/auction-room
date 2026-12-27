import { mutation } from "./_generated/server";

/** Server time for clock sync. A mutation, not a query: queries are cached. */
export const now = mutation({ args: {}, handler: async () => Date.now() });
