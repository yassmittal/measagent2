import type { AvatarListing, OwnAvatar } from './avatars.js';

/**
 * Imported as `@measagent/shared/admin`. Types, plus the two header names the
 * portal and the api must agree on; the `.js` import is type-only and erased.
 */

/**
 * How the portal's server proves to the api that it is the portal, so the api
 * may believe the visitor address it forwards. Without both, sign-in attempts
 * are counted against the portal's own address and share one budget.
 */
export const ADMIN_PORTAL_SECRET_HEADER = 'x-admin-portal-secret';
export const ADMIN_CLIENT_ADDRESS_HEADER = 'x-admin-client-address';

export interface AdminSignInRequest {
  username: string;
  password: string;
}

export interface AdminSessionResponse {
  sessionToken: string;
  sessionExpiresAt: string;
}

/** Everything a reviewer needs to decide on an avatar, the owner's email included. */
export interface AvatarForReview extends OwnAvatar {
  ownerEmail: string;
  listingReviewedAt: string | null;
}

export interface AvatarsForReviewQuery {
  listing: AvatarListing;
}

export interface AvatarsForReviewResponse {
  avatars: AvatarForReview[];
}

/** An admin lists or unlists an avatar. Nothing sets one back to pending. */
export interface ReviewAvatarRequest {
  listing: Exclude<AvatarListing, 'pending'>;
}

export interface ReviewAvatarResponse {
  avatar: AvatarForReview;
}
