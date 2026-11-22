import { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } from '$app/env/private';

/** Escape a string for safe interpolation into an HTML email body/attribute. */
export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/**
 * Minimal transactional email. Uses SMTP via nodemailer when configured;
 * otherwise it no-ops (the caller still surfaces a copy-able link in the UI,
 * so invites work locally with no mail setup).
 *
 * Configure with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
 */
export function smtpConfigured(): boolean {
	return Boolean(SMTP_HOST);
}

async function getTransport() {
	const { createTransport } = await import('nodemailer');
	const port = Number(SMTP_PORT) || 587;
	return createTransport({
		host: SMTP_HOST,
		port,
		secure: port === 465,
		auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined
	});
}

interface InvitationEmail {
	to: string;
	inviteUrl: string;
	orgName: string;
	inviterName?: string;
	role: string;
}

export async function sendInvitationEmail(data: InvitationEmail): Promise<void> {
	if (!smtpConfigured()) {
		// No SMTP configured — the dashboard shows a copy-able link instead.
		console.log(`[email] SMTP not configured; invite link for ${data.to}: ${data.inviteUrl}`);
		return;
	}

	const inviter = data.inviterName ? `${data.inviterName} invited you` : 'You have been invited';
	try {
		const transport = await getTransport();
		await transport.sendMail({
			from: SMTP_FROM || SMTP_USER,
			to: data.to,
			subject: `Join ${data.orgName} on uprox`,
			text: `${inviter} to join ${data.orgName} on uprox as ${data.role}.\n\nAccept: ${data.inviteUrl}`,
			html: `<p>${escapeHtml(inviter)} to join <strong>${escapeHtml(data.orgName)}</strong> on uprox as <strong>${escapeHtml(data.role)}</strong>.</p>
<p><a href="${escapeHtml(data.inviteUrl)}">Accept invitation</a></p>
<p style="color:#888;font-size:12px">If you weren't expecting this, you can ignore this email.</p>`
		});
	} catch (err) {
		// Swallow so the caller (better-auth background task) doesn't crash.
		// The invite still exists in the DB and is reachable via the copy-link
		// in the members dashboard.
		const reason = err instanceof Error ? err.message : String(err);
		console.error(
			`[email] Failed to send invitation to ${data.to} (${reason}). Invite link: ${data.inviteUrl}`
		);
	}
}

interface NotificationEmail {
	to: string[];
	subject: string;
	/** the one-line headline, also the first line of the body */
	headline: string;
	/** optional detail under the headline, e.g. "Spend: $8.00 of $10.00" */
	detail?: string | null;
	/** absolute link to open, or null when ORIGIN isn't known */
	link?: string | null;
}

/**
 * Send one notification email to a list of recipients. Shares the graceful
 * degradation contract of {@link sendInvitationEmail}: no-ops (with a log line)
 * when SMTP isn't configured, so the in-app inbox stays the source of truth in
 * local and dev setups.
 */
export async function sendNotificationEmail(data: NotificationEmail): Promise<void> {
	const recipients = data.to.filter(Boolean);
	if (recipients.length === 0) return;

	if (!smtpConfigured()) {
		console.log(
			`[email] SMTP not configured; notification for ${recipients.join(', ')}: ${data.headline}`
		);
		return;
	}

	const detailText = data.detail ? `\n\n${data.detail}` : '';
	const linkText = data.link ? `\n\nOpen: ${data.link}` : '';
	const detailHtml = data.detail ? `<p>${escapeHtml(data.detail)}</p>` : '';
	const linkHtml = data.link ? `<p><a href="${escapeHtml(data.link)}">Open in uprox</a></p>` : '';

	try {
		const transport = await getTransport();
		await transport.sendMail({
			from: SMTP_FROM || SMTP_USER,
			to: recipients,
			subject: `[uprox] ${data.subject}`,
			text: `${data.headline}${detailText}${linkText}`,
			html: `<p><strong>${escapeHtml(data.headline)}</strong></p>${detailHtml}${linkHtml}`
		});
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.error(
			`[email] Failed to send notification to ${recipients.join(', ')} (${reason}): ${data.subject}`
		);
	}
}
