// Build flags, fixed at build time by vite.config.ts.

/**
 * False only in a release build (`pnpm package`) made without VITE_APPCHECK_DEBUG_TOKEN_RELEASE: such a build
 * can't pass App Check, so every cloud path is switched off and the UI says so.
 */
export const CLOUD_BUILD: boolean = import.meta.env.VITE_CLOUD_BUILD !== "false";

export const CLOUD_OFF_COPY = "Cloud second opinions are off in this build.";
