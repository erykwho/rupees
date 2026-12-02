import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

type StoredRecord = {
  id: string;
  userId: string;
  key: string;
  endpoint: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: Date;
  expiresAt: Date;
};

const records = new Map<string, StoredRecord>();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    idempotencyRecord: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: {
            userId_key_endpoint: {
              userId: string;
              key: string;
              endpoint: string;
            };
          };
        }) => {
          const { userId, key, endpoint } = where.userId_key_endpoint;
          return records.get(`${userId}::${key}::${endpoint}`) ?? null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Omit<StoredRecord, "id" | "createdAt"> }) => {
        const rec: StoredRecord = {
          id: `rec_${records.size + 1}`,
          createdAt: new Date(),
          ...data,
        };
        records.set(`${rec.userId}::${rec.key}::${rec.endpoint}`, rec);
        return rec;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        for (const [k, v] of records.entries()) {
          if (v.id === where.id) {
            records.delete(k);
          }
        }
      }),
    },
  },
}));

import {
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_REPLAY_HEADER,
  extractIdempotencyKey,
  withIdempotency,
} from "@/lib/idempotency";

describe("server-side withIdempotency deduplication & multi-tenant isolation", () => {
  beforeEach(() => {
    records.clear();
  });

  it("validates X-Idempotency-Key format strictly", () => {
    expect(
      extractIdempotencyKey(new Request("https://rupees.app/api/transactions"))
    ).toBeNull();
    expect(
      extractIdempotencyKey(
        new Request("https://rupees.app/api/transactions", {
          headers: { [IDEMPOTENCY_HEADER]: "short" },
        })
      )
    ).toBeNull();
    expect(
      extractIdempotencyKey(
        new Request("https://rupees.app/api/transactions", {
          headers: { [IDEMPOTENCY_HEADER]: "idem_valid-key_123456" },
        })
      )
    ).toBe("idem_valid-key_123456");
  });

  it("replays identical 2xx response without re-running handler and isolates across users", async () => {
    let executions = 0;
    const makeReq = () =>
      new Request("https://rupees.app/api/savings/movements", {
        method: "POST",
        headers: { [IDEMPOTENCY_HEADER]: "idem_abc123456789" },
      });

    const first = await withIdempotency({
      userId: "user-a",
      request: makeReq(),
      endpoint: "POST /api/savings/movements",
      handler: async () => {
        executions += 1;
        return NextResponse.json({ createdId: `mov_${executions}` }, { status: 201 });
      },
    });
    expect(first.status).toBe(201);
    expect(first.headers.get(IDEMPOTENCY_REPLAY_HEADER)).toBeNull();
    expect(await first.json()).toEqual({ createdId: "mov_1" });

    // Duplicate retry for same user -> replayed without running handler again
    const replay = await withIdempotency({
      userId: "user-a",
      request: makeReq(),
      endpoint: "POST /api/savings/movements",
      handler: async () => {
        executions += 1;
        return NextResponse.json({ createdId: `mov_${executions}` }, { status: 201 });
      },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get(IDEMPOTENCY_REPLAY_HEADER)).toBe("1");
    expect(await replay.json()).toEqual({ createdId: "mov_1" });
    expect(executions).toBe(1);

    // Different user using the exact same key -> NEVER receives user-a's response
    const userB = await withIdempotency({
      userId: "user-b",
      request: makeReq(),
      endpoint: "POST /api/savings/movements",
      handler: async () => {
        executions += 1;
        return NextResponse.json({ createdId: `mov_${executions}` }, { status: 201 });
      },
    });
    expect(userB.status).toBe(201);
    expect(userB.headers.get(IDEMPOTENCY_REPLAY_HEADER)).toBeNull();
    expect(await userB.json()).toEqual({ createdId: "mov_2" });
    expect(executions).toBe(2);
  });

  it("does not persist non-2xx responses", async () => {
    let executions = 0;
    const makeReq = () =>
      new Request("https://rupees.app/api/transactions", {
        method: "POST",
        headers: { [IDEMPOTENCY_HEADER]: "idem_err123456789" },
      });

    const errRes = await withIdempotency({
      userId: "user-a",
      request: makeReq(),
      endpoint: "POST /api/transactions",
      handler: async () => {
        executions += 1;
        return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
      },
    });
    expect(errRes.status).toBe(400);

    const okRes = await withIdempotency({
      userId: "user-a",
      request: makeReq(),
      endpoint: "POST /api/transactions",
      handler: async () => {
        executions += 1;
        return NextResponse.json({ ok: true }, { status: 201 });
      },
    });
    expect(okRes.status).toBe(201);
    expect(executions).toBe(2);
  });
});
