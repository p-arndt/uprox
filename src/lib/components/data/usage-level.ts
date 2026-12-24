export interface UsageLevel {
	tone: 'normal' | 'attention' | 'alarm';
	/** whole percent of the limit; rounded down, so 100 means the limit is reached */
	percent: number;
	/** 0-1 positions on the drawn scale */
	fill: number;
	limitMark: number;
}

export function usageLevel(used: number, limit: number | null, warnAt = 0.8): UsageLevel {
	if (limit === null) return { tone: 'normal', percent: 0, fill: 0, limitMark: 1 };
	// A limit of zero blocks everything, so it counts as reached from the start.
	const share = limit > 0 ? used / limit : 1;
	const scale = Math.max(1, share);
	return {
		tone: share >= 1 ? 'alarm' : share >= warnAt ? 'attention' : 'normal',
		percent: Math.floor(share * 100),
		fill: share / scale,
		limitMark: 1 / scale
	};
}
