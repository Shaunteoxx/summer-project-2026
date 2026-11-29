/**
 * Why a load failed: "busy" for a rate limit (429), "failed" for anything else.
 * Both are truthy, so a `failed` flag can hold the reason itself.
 */
export const failureReason = (err) => (err?.response?.status === 429 ? "busy" : "failed");
