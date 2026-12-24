/**
 * First-run setup. uprox is invite-only: the first account comes from the
 * one-time /setup page and owns the organization, everyone else is invited or
 * signs in through SSO. Setup is complete once there is an owner.
 */
import { hasOwner } from '#lib/server/members.ts';

/** Latched, because the last owner cannot be removed and every request asks. */
let complete = false;

export async function isSetupComplete(): Promise<boolean> {
	if (!complete) complete = await hasOwner();
	return complete;
}
