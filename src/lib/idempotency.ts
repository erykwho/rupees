import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const IDEMPOTENCY_HEADER = "x-idempotency-key";
export const IDEMPOTENCY_REPLAY_HEADER = "x-idempotency-replay";

const IDEMPOTENCY_KEY_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DEFAULT_TTL_DAYS = 7;

/**
 * Extracts and validates the optional X-Idempotency-Key header from a request.
 * Returns null when the header is missing or malformed.
 */
export function extractIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get(IDEMPOTENCY_HEADER)?.trim();
  if (!raw || !IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    return null;
  }
  return raw;
}

export interface IdempotencyExecutionResult<TBody = unknown> {
  status: number;
  body: TBody;
}

/**
 * Wraps a user-scoped mutation handler with optional idempotency keyed by
 * (userId, X-Idempotency-Key, endpoint).
 *
 * - When the header is absent, executes the handler directly (100% backward compatible).
 * - When the header matches an unexpired record for the same user and endpoint,
 *   replays the stored JSON response without re-running the mutation.
 * - Only 2xx responses are persisted to avoid caching transient errors.
 * - Gracefully falls back if the idempotency table is unavailable (e.g., unit tests
 *   mocking prisma without idempotencyRecord).
 */
export async function withIdempotency(params: {
  userId: string;
  request: Request;
  endpoint: string;
  ttlDays?: number;
  handler: () => Promise<NextResponse>;
}): Promise<NextResponse> {
  const { userId, request, endpoint, ttlDays = DEFAULT_TTL_DAYS, handler } = params;
  const key = extractIdempotencyKey(request);
  if (!key) {
    return handler();
  }

  const repo = (
    prisma as unknown as {
      idempotencyRecord?: typeof prisma.idempotencyRecord;
    }
  ).idempotencyRecord;

  if (!repo || typeof repo.findUnique !== "function") {
    return handler();
  }

  const now = new Date();
  try {
    const existing = await repo.findUnique({
      where: {
        userId_key_endpoint: { userId, key, endpoint },
      },
    });

    if (existing) {
      if (existing.expiresAt > now) {
        return NextResponse.json(existing.responseBody, {
          status: existing.responseStatus,
          headers: { [IDEMPOTENCY_REPLAY_HEADER]: "1" },
        });
      }
      // Expired key: delete so a fresh execution can take its place
      await repo
        .delete({
          where: { id: existing.id },
        })
        .catch(() => {});
    }
  } catch {
    // Do not block real mutations if the lookup fails unexpectedly
  }

  const response = await handler();

  if (response.status >= 200 && response.status < 300) {
    try {
      const cloned = response.clone();
      const body = (await cloned.json()) as Prisma.InputJsonValue;
      const expiresAt = new Date(
        now.getTime() + ttlDays * 24 * 60 * 60 * 1000
      );

      await repo.create({
        data: {
          userId,
          key,
          endpoint,
          responseStatus: response.status,
          responseBody: body,
          expiresAt,
        },
      });
    } catch (err: unknown) {
      // Handle concurrent duplicate request race (unique constraint P2002)
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code)
          : null;
      if (code === "P2002") {
        try {
          const replay = await repo.findUnique({
            where: {
              userId_key_endpoint: { userId, key, endpoint },
            },
          });
          if (replay) {
            return NextResponse.json(replay.responseBody, {
              status: replay.responseStatus,
              headers: { [IDEMPOTENCY_REPLAY_HEADER]: "1" },
            });
          }
        } catch {
          // Fall through to returning the freshly generated response
        }
      }
    }
  }

  return response;
}
