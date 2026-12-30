/** Activated a legacy account: free access to all community activities for life, and no Seeds. */
export const isLegacyMember = (profile: unknown): boolean =>
  !!(profile as { is_legacy_member?: boolean } | null | undefined)?.is_legacy_member;
