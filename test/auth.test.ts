import { describe, expect, it } from "vitest";
import { signSession, verifySession, SESSION_TTL_SECONDS } from "../src/server/auth";

const secret = "s".repeat(48);
const id = "3f1c2a8e-1b2c-4d5e-8f90-123456789abc";

describe("session tokens", () => {
  it("accepts a fresh token for the same conversation", async () => {
    const { token } = await signSession(secret, id, 1000);
    expect(await verifySession(secret, token, id, 1001)).toBe(true);
  });

  it("rejects a token for another conversation", async () => {
    const { token } = await signSession(secret, id, 1000);
    expect(await verifySession(secret, token, "00000000-0000-4000-8000-000000000000", 1001)).toBe(false);
  });

  it("rejects an expired token", async () => {
    const { token } = await signSession(secret, id, 1000);
    expect(await verifySession(secret, token, id, 1001 + SESSION_TTL_SECONDS)).toBe(false);
  });

  it("rejects a tampered expiry or a token signed with another secret", async () => {
    const { token } = await signSession(secret, id, 1000);
    const [cid, exp, sig] = token.split(".");
    expect(await verifySession(secret, `${cid}.${Number(exp) + 999}.${sig}`, id, 1001)).toBe(false);
    const other = await signSession("x".repeat(48), id, 1000);
    expect(await verifySession(secret, other.token, id, 1001)).toBe(false);
  });

  it("rejects missing tokens and short secrets", async () => {
    expect(await verifySession(secret, null, id)).toBe(false);
    await expect(signSession("short", id)).rejects.toThrow();
  });
});
