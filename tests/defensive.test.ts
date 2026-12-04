import { describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import { HEADER, Observer, isLedgerContent, keyList, movedPath, readRecords, recordBlock, selected, snapshot, type Change } from '../src/ledger';
import Plugin from '../src/main';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import manifest from '../manifest.json';

const sample: Change = {
	time: '2026-10-13T09:00:00.000Z',
	path: 'Notes/A.md',
	key: 'status',
	old: { value: 'draft' },
	new: { value: 'done' },
};

describe('defensive edge cases', () => {
	it('readRecords parses CRLF and UTF-8 BOM ledger files', () => {
		const crlf = '\uFEFF' + (HEADER + recordBlock([sample])).replace(/\n/g, '\r\n');
		expect(isLedgerContent(crlf)).toBe(true);
		expect(readRecords(crlf)).toEqual([sample]);
		expect(readRecords('')).toEqual([]);
		expect(readRecords(null as never)).toEqual([]);
	});

	it('isLedgerContent rejects unrelated notes and non-strings', () => {
		expect(isLedgerContent('# Other note\n')).toBe(false);
		expect(isLedgerContent(null as never)).toBe(false);
	});

	it('Observer detects Date property changes and normalizes NaN/Infinity', () => {
		const obs = new Observer({ folder: 'Notes', keys: ['due', 'score'], ledger: 'History.md' });
		expect(obs.observe('Notes/A.md', { due: new Date('2026-10-13T00:00:00.000Z'), score: Number.NaN }, 't1')).toEqual([]);
		const changes = obs.observe('Notes/A.md', { due: new Date('2026-10-20T00:00:00.000Z'), score: 5 }, 't2');
		expect(changes).toEqual([
			{ time: 't2', path: 'Notes/A.md', key: 'due', old: { value: '2026-10-13T00:00:00.000Z' }, new: { value: '2026-10-20T00:00:00.000Z' } },
			{ time: 't2', path: 'Notes/A.md', key: 'score', old: { value: null }, new: { value: 5 } },
		]);
		expect(snapshot(null as never, ['due']).get('due')).toEqual({ missing: true });
	});

	it('keyList, movedPath, and selected handle CRLF, null, trailing slashes, and Windows backslashes', () => {
		expect(keyList(null as never)).toEqual([]);
		expect(keyList('status\r\ndue, status')).toEqual(['status', 'due']);
		expect(movedPath('Notes\\Sub\\A.md', 'Notes\\Sub', 'Archive\\Sub')).toBe('Archive/Sub/A.md');
		expect(selected('Notes\\A.md', { folder: 'Notes/', keys: ['status'], ledger: 'History.md' })).toBe(true);
		expect(selected('Notes\\History.md', { folder: 'Notes', keys: ['status'], ledger: 'Notes\\History.md' })).toBe(false);
	});

	it('normalizeSettings cleans Windows paths and rejects traversal or bare .md ledger', () => {
		expect(normalizeSettings({ folder: 'Notes\\Sub/', keys: 'status', ledger: 'Logs\\History.md' })).toEqual({
			folder: 'Notes/Sub',
			keys: 'status',
			ledger: 'Logs/History.md',
			profiles: [],
		});
		expect(normalizeSettings({ ledger: '../escape.md' }).ledger).toBe(DEFAULT_SETTINGS.ledger);
		expect(normalizeSettings({ ledger: '.md' }).ledger).toBe(DEFAULT_SETTINGS.ledger);
	});

	it('plugin appends to BOM + CRLF ledger and rejects drive-letter or bare .md watch paths', async () => {
		const bomCrlf = '\uFEFF' + HEADER.replace(/\n/g, '\r\n');
		const app = App.createConfigured__({ files: { 'Property history.md': bomCrlf } });
		const plugin = new Plugin(app as never, manifest as never);
		await plugin.append([sample]);
		expect(plugin.writer.error).toBeNull();
		expect(await plugin.history()).toEqual([sample]);

		await expect(plugin.applyWatch({ folder: 'Notes', keys: 'status', ledger: 'C:\\bad.md' })).rejects.toThrow();
		await expect(plugin.applyWatch({ folder: 'Notes', keys: 'status', ledger: '.md' })).rejects.toThrow();

		plugin.onunload();
		expect(plugin.ready).toBe(false);
		expect(plugin.pro).toBeNull();
	});
});
