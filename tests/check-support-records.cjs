const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createStoreServer } = require('../server.cjs');
const { createStoreAssistant } = require('../store-assistant.cjs');
const { chromium } = require('./browser.cjs');
(async () => {
    let calls = 0;
    const fallback = createStoreAssistant({
        mode: 'auto',
        apiKey: 'test-only',
        fetchImpl: async () => {
            calls++;
            return Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
        },
    });
    const question = { messages: [{ role: 'user', content: 'laptops under 50000' }] };
    assert.equal((await fallback(question, 'test')).mode, 'local');
    assert.equal((await fallback(question, 'test')).mode, 'local');
    assert.equal(calls, 1, 'Quota cooldown avoids repeated AI requests');
    assert.match((await fallback(question, 'test')).reply, /Catalog matches/);
    const local = createStoreAssistant({
        mode: 'local',
        fetchImpl: () => {
            throw Error('No API call allowed');
        },
    });
    assert.match(
        (await local({ messages: [{ role: 'user', content: 'delivery options' }] }, 'test')).reply,
        /Philippine/
    );
    await assert.rejects(
        local({ messages: [{ role: 'system', content: 'x' }] }, 'test'),
        (e) => e.status === 400
    );
    const directory = fs.mkdtempSync(path.resolve('tmp/support-records-'));
    const filename = path.join(directory, 'store.sqlite');
    let server, origin, browser;
    async function start() {
        server = createStoreServer(filename, { chat: { mode: 'local' } });
        await new Promise((r) => server.listen(0, '127.0.0.1', r));
        origin = 'http://127.0.0.1:' + server.address().port;
    }
    await start();
    try {
        const send = async (body) => {
            const r = await fetch(origin + '/api/support', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            return { status: r.status, data: await r.json() };
        };
        const body = {
            requestId: crypto.randomUUID(),
            name: '<script>bad()</script>',
            email: 'support@example.com',
            topic: 'Order support',
            message: 'Please check my order.',
            photo: '',
        };
        const first = await send(body);
        assert.equal(first.status, 201);
        assert.equal((await send(body)).data.message.id, first.data.message.id);
        assert.equal((await send({ ...body, message: 'Changed' })).status, 409);
        assert.equal(
            (await send({ ...body, requestId: crypto.randomUUID(), email: 'invalid' })).status,
            400
        );
        assert.equal(
            (
                await send({
                    ...body,
                    requestId: crypto.randomUUID(),
                    photo: 'data:image/svg+xml;base64,AA==',
                })
            ).status,
            400
        );
        const cross = await fetch(origin + '/api/support', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: 'https://unrelated.example' },
            body: JSON.stringify(body),
        });
        assert.equal(cross.status, 403);
        assert.equal((await fetch(origin + '/messages')).status, 401);
        browser = await chromium.launch({ channel: 'msedge', headless: true });
        const p = await browser.newPage({ reducedMotion: 'reduce' });
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.route(/^https?:/, (r) =>
            new URL(r.request().url()).origin === origin ? r.continue() : r.abort()
        );
        await p.goto(origin + '/pages/contact.html');
        await p.click('#supportChatLauncher');
        await p.fill('#supportChatInput', 'laptops under 50k');
        await p.click('#supportChatForm button');
        await p.locator('.support-message[data-provider=local]').waitFor();
        await p.waitForFunction(() =>
            document.querySelector('[data-provider=local]').textContent.includes('Catalog matches')
        );
        await p.click('#supportChatClose');
        const png = await p.evaluate(() => {
            const c = document.createElement('canvas');
            c.width = c.height = 20;
            c.getContext('2d').fillRect(0, 0, 20, 20);
            return c.toDataURL('image/png').split(',')[1];
        });
        await p.fill('#name', 'Photo buyer');
        await p.fill('#email', 'photo@example.com');
        await p.fill('#message', 'A test attachment for support.');
        await p.setInputFiles('#supportPhoto', {
            name: 'test.png',
            mimeType: 'image/png',
            buffer: Buffer.from(png, 'base64'),
        });
        await p.locator('[data-support-form] button[type=submit]').click();
        await p.locator('.support-draft:visible').waitFor();
        let db = new DatabaseSync(filename);
        const photo = db
            .prepare('SELECT id,photo FROM support_messages WHERE email=?')
            .get('photo@example.com');
        assert.match(photo.photo, /^data:image\/jpeg;base64,/);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM support_messages').get().n, 2);
        assert.equal((await fetch(origin + '/api/support-attachment?id=' + photo.id)).status, 403);
        const account = await fetch(origin + '/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Owner',
                email: 'owner@example.com',
                password: 'test-password-123',
            }),
        });
        const cookie = account.headers.get('set-cookie').split(';')[0];
        const owner = db.prepare('SELECT id FROM users WHERE email=?').get('owner@example.com').id;
        db.prepare('INSERT INTO owner_accounts VALUES(?)').run(owner);
        const response = await fetch(origin + '/api/support-attachment?id=' + photo.id, {
            headers: { Cookie: cookie },
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), 'image/jpeg');
        assert.equal(Buffer.from(await response.arrayBuffer()).readUInt16BE(0), 0xffd8);
        const html = await (
            await fetch(origin + '/messages', { headers: { Cookie: cookie } })
        ).text();
        assert.ok(html.includes('&lt;script&gt;bad()'));
        assert.ok(!html.includes('<script>bad()'));
        const { execFileSync } = require('node:child_process');
        assert.match(
            execFileSync('python', ['backend/manage.py', '--database', filename, 'messages'], {
                encoding: 'utf8',
            }),
            /Photo buyer/
        );
        const ownerPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await ownerPage
            .context()
            .addCookies([{ name: 'bb_session', value: cookie.split('=')[1], url: origin }]);
        await ownerPage.goto(origin + '/messages');
        assert.equal(await ownerPage.locator('tbody tr').count(), 2);
        assert.ok(
            await ownerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
        );
        await ownerPage.screenshot({
            path: 'images/previews/support-messages-mobile.png',
            fullPage: true,
        });
        await ownerPage.close();
        await p.fill('#name', 'Retry buyer');
        await p.fill('#email', 'retry@example.com');
        await p.fill('#message', 'Keep my draft after a connection error.');
        await p.route('**/api/support', (r) => r.abort());
        await p.locator('[data-support-form] button[type=submit]').click();
        await p.waitForFunction(() =>
            document.querySelector('.support-form-status').textContent.includes('kept')
        );
        assert.equal(await p.inputValue('#message'), 'Keep my draft after a connection error.');
        assert.deepEqual(errors, []);
        db.close();
        await new Promise((r) => server.close(r));
        await start();
        db = new DatabaseSync(filename);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM support_messages').get().n, 2);
        db.close();
        console.log(
            'Passed persisted support messages/photos, retries, validation, owner-only attachment access, safe rendering, failed-submit retention, local chat and quota fallback without API credits.'
        );
    } finally {
        await browser?.close();
        await new Promise((r) => server.close(r));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
