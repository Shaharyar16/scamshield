// Shared error types. Kept in their own module so helpers (family, report, askFamily) don't import router.ts,
// which would make an import cycle once the router uses i18n (urduReply.ts).
export class PrivacyViolation extends Error {}
