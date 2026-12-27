import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

/** Guest identity v0.1: the browser keeps a random secret token; the name is editable. */
export const upsert = mutation({
  args: { token: v.string(), name: v.string() },
  handler: async (ctx, { token, name }) => {
    if (token.length < 16) throw new Error("Bad token");
    const clean = name.trim().slice(0, 24) || "Guest";
    const g = await ctx.db
      .query("guests")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    if (g) {
      if (g.name !== clean) {
        await ctx.db.patch(g._id, { name: clean });
        const seats = await ctx.db.query("franchises").filter((q) => q.eq(q.field("ownerGuestId"), g._id)).collect();
        for (const s of seats) await ctx.db.patch(s._id, { ownerName: clean });
      }
      return g._id;
    }
    return ctx.db.insert("guests", { token, name: clean });
  },
});

export const me = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const g = await ctx.db
      .query("guests")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    return g ? { _id: g._id, name: g.name } : null;
  },
});
