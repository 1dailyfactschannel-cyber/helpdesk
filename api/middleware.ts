import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { log } from "./lib/logger";
import { ApplicationError } from "./applicationError";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  // G9: a procedure that throws never reaches app.onError — the tRPC fetch
  // adapter catches it and returns its own 500 JSON, so the Hono error handler
  // is bypassed entirely. That left the most common real failure (a mutation
  // 500ing) with NO structured record in app.log on the server side; it only
  // appeared if the caller happened to log it in its own catch. This hook is the
  // missing server-side safety net. INTERNAL_SERVER_ERROR only: a thrown
  // TRPCError like UNAUTHORIZED is a deliberate business answer, not a crash,
  // and logging those would drown the file.
  errorFormatter({ shape, error }) {
    if (error.code === "INTERNAL_SERVER_ERROR") {
      log.error("trpc procedure failed", {
        path: shape.data?.path,
        code: error.code,
        error: error.message,
        stack: error.stack,
      });
    }
    return shape;
  },
});

export const createRouter = t.router;

const applicationErrorCodes = {
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  FORBIDDEN: "FORBIDDEN",
  VALIDATION_ERROR: "BAD_REQUEST",
  PRECONDITION_FAILED: "PRECONDITION_FAILED",
} as const;

function asApplicationError(error: unknown): ApplicationError | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (candidate.name === "ApplicationError" && typeof candidate.code === "string" && candidate.code in applicationErrorCodes && typeof candidate.message === "string") {
    return candidate as ApplicationError;
  }
  return candidate.cause ? asApplicationError(candidate.cause) : null;
}

export const publicQuery = t.procedure.use(async ({ next }) => {
  const mapError = (error: unknown) => {
    const applicationError = asApplicationError(error);
    if (applicationError) {
      return new TRPCError({ code: applicationErrorCodes[applicationError.code], message: applicationError.message, cause: error });
    }
    return error;
  };
  try {
    const result = await next();
    if (!result.ok) throw mapError(result.error);
    return result;
  } catch (error) {
    throw mapError(error);
  }
});
