const { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// Esegue lo script su una copia dei dati, con OP3 che risponde in due pagine: 2 righe, poi 1.
function run(data, months, { env = { OP3_TOKEN: 'test' }, rows = [2, 1] } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'ascolti-'));
    try {
        mkdirSync(join(root, 'scripts'));
        mkdirSync(join(root, 'data'));
        cpSync(join(__dirname, '../scripts/ascolti.mjs'), join(root, 'scripts/ascolti.mjs'));
        const file = join(root, 'data/ascolti.json');
        writeFileSync(file, JSON.stringify(data));
        writeFileSync(join(root, 'op3.mjs'), `
            globalThis.fetch = async url => {
                const query = new URL(url).searchParams;
                console.log(query.get('start'), query.get('end'));
                const second = query.has('continuationToken');
                return Response.json({
                    rows: Array(${JSON.stringify(rows)}[second ? 1 : 0]).fill({}),
                    ...(!second && { continuationToken: 'next' }),
                });
            };`);
        const { status, stdout, stderr } = spawnSync(process.execPath,
            ['--import', join(root, 'op3.mjs'), join(root, 'scripts/ascolti.mjs'), ...months],
            { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
        return { status, stdout, stderr, data: JSON.parse(readFileSync(file, 'utf8')) };
    } finally {
        rmSync(root, { recursive: true });
    }
}

test('adds a month in order, sums every OP3 page and crosses the year', () => {
    const later = { mese: '2026-01', op3: 5, spotify: 6, youtube: 7 };
    const result = run([later], ['2025-12']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /2025-12 2026-01/);
    assert.deepEqual(result.data, [{ mese: '2025-12', op3: 3, spotify: null, youtube: null }, later]);
});

test('updating a month keeps the values filled in by hand', () => {
    const result = run([{ mese: '2025-12', op3: 1, spotify: 6, youtube: 7 }], ['2025-12']);
    assert.deepEqual(result.data, [{ mese: '2025-12', op3: 3, spotify: 6, youtube: 7 }]);
});

test('without arguments it fetches every month missing up to the last one', () => {
    const now = new Date();
    const ago = months => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1)).toISOString().slice(0, 7);
    const row = mese => ({ mese, op3: 3, spotify: 1, youtube: 1 });
    assert.deepEqual(run([], []).data.map(({ mese }) => mese), [ago(1)]);
    assert.deepEqual(run([row(ago(3))], []).data.map(({ mese }) => mese), [ago(3), ago(2), ago(1)]);
    assert.deepEqual(run([row(ago(1))], []).data, [row(ago(1))]);
});

test('refuses bad months, empty answers and a missing token without touching the data', () => {
    const current = new Date().toISOString().slice(0, 7);
    for (const result of [
        run([], [current]),
        run([], ['2025-13']),
        run([], ['2025-12'], { rows: [0, 0] }),
        run([], ['2025-12'], { env: {} }),
    ]) {
        assert.notEqual(result.status, 0);
        assert.deepEqual(result.data, []);
    }
});
