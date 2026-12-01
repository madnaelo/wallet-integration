import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import * as esm from "zod";

const cjs = createRequire(import.meta.url)("zod") as typeof esm;

describe.each([["ESM", esm], ["CommonJS", cjs]] as const)("Zod 3 security backport (%s)", (_label, { z }) => {
  it.each(["max", "length", "setMax", "setSize"])("rejects oversized %s before child refinements", (kind) => {
    const parseChild = vi.fn(() => true);
    const child = z.string().refine(parseChild);
    const schema = kind === "max" ? z.array(child).max(2)
      : kind === "length" ? z.array(child).length(2)
      : kind === "setMax" ? z.set(child).max(2) : z.set(child).size(2);
    const values = Array.from({ length: 1000 }, (_, i) => String(i));
    const result = schema.safeParse(kind.startsWith("set") ? new Set(values) : values);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.code)).toEqual(["too_big"]);
    expect(parseChild).not.toHaveBeenCalled();
  });

  it("rejects oversized async arrays and sets without scheduling child work", async () => {
    const parseChild = vi.fn(async () => true);
    const child = z.string().refine(parseChild);
    expect((await z.array(child).max(1).safeParseAsync(["a", "b"])).success).toBe(false);
    expect((await z.set(child).max(1).safeParseAsync(new Set(["a", "b"]))).success).toBe(false);
    expect(parseChild).not.toHaveBeenCalled();
  });

  it("preserves valid parsing, child errors and lower-bound checks", () => {
    expect(z.array(z.number()).length(2).parse([1, 2])).toEqual([1, 2]);
    expect(z.set(z.number()).size(2).parse(new Set([1, 2]))).toEqual(new Set([1, 2]));
    expect(z.array(z.number()).max(2).safeParse(["invalid"]).success).toBe(false);
    expect(z.array(z.number()).min(2).safeParse([1]).success).toBe(false);
  });

  it("preserves wallet SDK record and discriminated-union APIs", () => {
    expect(z.record(z.number()).parse({ amount: 2 })).toEqual({ amount: 2 });
    expect(z.discriminatedUnion("type", [z.object({ type: z.literal("request"), id: z.number() }),
      z.object({ type: z.literal("response"), value: z.string() })]).parse({ type: "request", id: 1 }))
      .toEqual({ type: "request", id: 1 });
  });
});

it("loads the installed ABI schema used by Coinbase policies", async () => {
  const { Address } = await import("abitype/zod");
  expect(Address.parse("0x1111111111111111111111111111111111111111"))
    .toBe("0x1111111111111111111111111111111111111111");
});
