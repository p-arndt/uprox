import { describe, expect, it } from 'vitest';
import { parseRequestFilter, requestFilterParams, requestLabel } from '#lib/request-view.ts';

const id = '0b6a1f34-2f0c-4a53-9f55-0a2a3c4d5e6f';

describe('parseRequestFilter', () => {
	it('round-trips a filter through the URL', () => {
		const filter = parseRequestFilter(
			new URLSearchParams(
				`q=+boom+&status=denied&range=7d&project=${id}&environment=staging&cursor=${id}`
			)
		);
		expect(filter).toMatchObject({ q: 'boom', projectId: id, cursor: id });
		expect(parseRequestFilter(requestFilterParams(filter))).toEqual(filter);
	});

	it('drops unknown values and ids that are not uuids', () => {
		const params = new URLSearchParams('status=nope&range=1y&team=1&token=x&cursor=abc');
		expect(requestFilterParams(parseRequestFilter(params)).toString()).toBe('');
	});
});

describe('requestLabel', () => {
	it('tells the text formats apart by route and falls back to the endpoint', () => {
		expect(requestLabel('generate', '/v1/messages')).toBe('Messages request');
		expect(requestLabel('generate', '/v1/messages/count_tokens')).toBe('Token count');
		expect(requestLabel('images', '/v1/images/edits')).toBe('Image request');
		expect(requestLabel('unknown', '/v1/x')).toBe('/v1/x');
	});
});
