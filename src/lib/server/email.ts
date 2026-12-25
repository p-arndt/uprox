import { ORG_NAME, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } from '$app/env/private';

/** The organization's name in mails. */
export function organizationName(): string {
	return ORG_NAME?.trim() || 'uprox';
}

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

/**
 * Returns whether the mail went out. The link is a credential, so failures are
 * logged without it; the members page shows it for copying.
 */
export async function sendInvitationEmail(data: InvitationEmail): Promise<boolean> {
	if (!smtpConfigured()) return false;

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
		return true;
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.error(`[email] Failed to send an invitation: ${reason}`);
		return false;
	}
}

interface PasswordResetEmail {
	to: string;
	/** a credential: never logged */
	url: string;
	orgName: string;
}

/** Returns whether the mail went out. The link is a credential, so failures are logged without it. */
export async function sendPasswordResetEmail(data: PasswordResetEmail): Promise<boolean> {
	if (!smtpConfigured()) return false;

	const text = `A link to set a new password for your uprox account in ${data.orgName} is below. It works for one hour.`;
	try {
		const transport = await getTransport();
		await transport.sendMail({
			from: SMTP_FROM || SMTP_USER,
			to: data.to,
			subject: 'Reset your uprox password',
			text: `${text}\n\n${data.url}\n\nIf you did not ask for this, ignore this email. Your password stays the same.`,
			html: `<p>${escapeHtml(text)}</p>
<p><a href="${escapeHtml(data.url)}">Set a new password</a></p>
<p style="color:#888;font-size:12px">If you did not ask for this, ignore this email. Your password stays the same.</p>`
		});
		return true;
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.error(`[email] Failed to send a password reset: ${reason}`);
		return false;
	}
}

interface BudgetAlertEmail {
	to: string[];
	orgName: string;
	/** what crossed the budget, e.g. "Project Chatbot" */
	subject: string;
	window: 'daily' | 'monthly';
	level: 'warn' | 'over';
	spentUsd: number;
	budgetUsd: number;
	pct: number;
	/** absolute link to the usage dashboard, or null when ORIGIN isn't known */
	usageUrl?: string | null;
}

/**
 * Tells the organization's admins that a budget has crossed its threshold.
 * Returns whether the mail went out, so the caller can try again.
 */
export async function sendBudgetAlertEmail(data: BudgetAlertEmail): Promise<boolean> {
	const recipients = data.to.filter(Boolean);
	if (recipients.length === 0 || !smtpConfigured()) return false;

	const money = (n: number) => `$${n.toFixed(2)}`;
	const headline =
		data.level === 'over'
			? `${data.subject} is over its ${data.window} budget`
			: `${data.subject} has reached ${data.pct}% of its ${data.window} budget`;

	const link = data.usageUrl ? `\n\nView usage: ${data.usageUrl}` : '';
	const linkHtml = data.usageUrl
		? `<p><a href="${escapeHtml(data.usageUrl)}">View usage dashboard</a></p>`
		: '';

	try {
		const transport = await getTransport();
		await transport.sendMail({
			from: SMTP_FROM || SMTP_USER,
			to: recipients,
			subject: `[uprox] ${headline}`,
			text: `${headline} in ${data.orgName}.\n\nSpend: ${money(data.spentUsd)} of ${money(data.budgetUsd)} (${data.pct}%).${link}`,
			html: `<p><strong>${escapeHtml(headline)}</strong> in ${escapeHtml(data.orgName)}.</p>
<p>Spend: <strong>${escapeHtml(money(data.spentUsd))}</strong> of ${escapeHtml(money(data.budgetUsd))} (${escapeHtml(String(data.pct))}%).</p>
${linkHtml}`
		});
		return true;
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.error(`[email] Failed to send a budget alert: ${reason}`);
		return false;
	}
}
