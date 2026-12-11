const crypto = require('node:crypto');
const { validateProfilePhoto } = require('./profile-photo.cjs');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createSupportRecords(db) {
    db.exec(
        'CREATE TABLE IF NOT EXISTS support_messages (id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, user_id INTEGER REFERENCES users(id), name TEXT NOT NULL, email TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL, photo TEXT NOT NULL, created_at TEXT NOT NULL)'
    );
    const rates = new Map();
    function create(body, user, client) {
        if (!body || typeof body.requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.requestId))
            throw fail('Invalid request. Reload the form and try again.');
        const clean = (value, max) =>
            typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
        const name = clean(body.name, 100),
            email = clean(body.email, 254),
            topic = clean(body.topic, 100),
            message = clean(body.message, 3000),
            photo = body.photo || '';
        if (
            !name ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            !['Product question', 'Build Your Own PC help', 'Order support'].includes(topic) ||
            !message
        )
            throw fail('Complete your name, email, topic and message.');
        if (!validateProfilePhoto(photo))
            throw fail('The attachment is invalid. Choose a smaller image and try again.');
        const previous = db
            .prepare('SELECT * FROM support_messages WHERE request_id=?')
            .get(body.requestId);
        if (previous) {
            if (
                previous.user_id !== (user?.id || null) ||
                previous.name !== name ||
                previous.email !== email ||
                previous.topic !== topic ||
                previous.message !== message ||
                previous.photo !== photo
            )
                throw fail(
                    'This request changed. Reload the form before sending a new message.',
                    409
                );
            return { id: previous.id, createdAt: previous.created_at };
        }
        const now = Date.now();
        for (const [key, value] of rates) if (value.until <= now) rates.delete(key);
        const rate = rates.get(client) || { count: 0, until: now + 600000 };
        if (rate.count >= 10 || rates.size >= 5000)
            throw fail('Too many messages. Please wait a few minutes before trying again.', 429);
        rate.count++;
        rates.set(client, rate);
        const id = 'MSG-' + crypto.randomBytes(8).toString('hex').toUpperCase(),
            createdAt = new Date().toISOString();
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('INSERT INTO support_messages VALUES(?,?,?,?,?,?,?,?,?)').run(
                id,
                body.requestId,
                user?.id || null,
                name,
                email,
                topic,
                message,
                photo,
                createdAt
            );
            db.prepare('INSERT INTO activity_records(user_id,action,created_at) VALUES(?,?,?)').run(
                user?.id || null,
                'support.submitted',
                createdAt
            );
            db.exec('COMMIT');
        } catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
        return { id, createdAt };
    }
    function attachment(id, user) {
        if (!user || !db.prepare('SELECT 1 FROM owner_accounts WHERE user_id=?').get(user.id))
            throw fail('Owner access required.', 403);
        const row = db.prepare('SELECT photo FROM support_messages WHERE id=?').get(id);
        if (!row?.photo) throw fail('Attachment not found.', 404);
        return Buffer.from(row.photo.slice(23), 'base64');
    }
    return { create, attachment };
}

module.exports = { createSupportRecords };
