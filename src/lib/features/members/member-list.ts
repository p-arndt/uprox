/** Filters and order of the member list. They live in the URL. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { MemberView } from '#lib/server/members.ts';

export interface MemberFilter {
	q: string;
	/** role key, or '' for every role */
	role: string;
	withoutAccess: boolean;
	sort: 'name' | 'joined';
	dir: 'asc' | 'desc';
}

export function parseMemberFilter(params: ReadonlyURLSearchParams): MemberFilter {
	const sort = params.get('sort') === 'joined' ? 'joined' : 'name';
	const dir = params.get('dir');
	return {
		q: params.get('q')?.trim() ?? '',
		role: params.get('role') ?? '',
		withoutAccess: params.get('access') === 'none',
		sort,
		dir: dir === 'asc' || dir === 'desc' ? dir : sort === 'joined' ? 'desc' : 'asc'
	};
}

export const isFiltered = (f: MemberFilter) => f.q !== '' || f.role !== '' || f.withoutAccess;

export function visibleMembers(members: readonly MemberView[], filter: MemberFilter): MemberView[] {
	const q = filter.q.toLowerCase();
	const sign = filter.dir === 'asc' ? 1 : -1;
	return members
		.filter(
			(m) =>
				(!q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)) &&
				(!filter.role || m.bindings.some((b) => b.roleKey === filter.role)) &&
				(!filter.withoutAccess || m.bindings.length === 0)
		)
		.sort(
			(a, b) =>
				sign *
				(filter.sort === 'joined'
					? a.createdAt.getTime() - b.createdAt.getTime()
					: a.name.localeCompare(b.name))
		);
}

/** The only person holding the owner role on the organization, who therefore has to keep it. */
export function lastOwnerId(members: readonly MemberView[]): string | null {
	const owners = members.filter((m) =>
		m.bindings.some((b) => b.roleKey === 'owner' && b.scope.type === 'organization')
	);
	const [first, ...others] = owners;
	return first && others.length === 0 ? first.userId : null;
}
