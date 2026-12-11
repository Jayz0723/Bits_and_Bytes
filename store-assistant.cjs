const { productReply } = require('./local-store-guide.cjs');
// Deterministic store guidance keeps basic help available without API credits.
const { createChatService } = require('./chat-service.cjs');
const { loadShopRules } = require('./records-service.cjs');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createStoreAssistant(options = {}) {
    const remote = createChatService(options);
    const catalog = loadShopRules().catalog;
    const mode = options.mode || process.env.CHAT_MODE || 'auto';
    let retryAt = 0;
    const rates = new Map();
    function local(messages) {
        const latest = messages.at(-1).content.toLowerCase();
        const context = messages
            .filter((m) => m.role === 'user')
            .slice(-2)
            .map((m) => m.content)
            .join(' ')
            .toLowerCase();
        let answer;
        if (/\b(orders?|track|tracking)\b/.test(latest))
            answer =
                'Sign in, then open My account → My purchases or Tracking to see your saved order. I cannot confirm shipment or payment. For an issue, send the Contact form; the store receives it in its message records.';
        else if (/\b(delivery|shipping|ship|pickup|overseas)\b/.test(latest))
            answer =
                'Checkout offers Philippine delivery and supported overseas destinations with extra charges. Choose your country and service to see the exact store-configured fee before placing the order. The displayed pickup point is fictional; contact the store before travelling.';
        else if (/\b(refunds?|returns?|warranty)\b/.test(latest))
            answer =
                'For delivered orders with confirmed payment, open My account → My purchases → Return / Refund. Your request is saved for store review; it does not automatically issue a refund. Send the Contact form for warranty questions.';
        else if (/\b(payment|pay|gcash|maya|card|cod)\b/.test(latest))
            answer =
                'The site saves your payment preference but does not charge a card or verify bank or wallet transfers. Cash on Delivery is available for Philippine delivery. Other payments stay pending until the store confirms them. Never share card security codes, PINs or OTPs here.';
        else if (/\b(login|register|accounts?|address(?:es)?)\b/.test(latest))
            answer =
                'Use My account to register or sign in. Save addresses in your address book, then select one during checkout. Sign in to the same store server on another device to see your orders and addresses.';
        else if (/\b(contact|support|human|problem)\b/.test(latest))
            answer =
                'Open Contact, enter your name, email, topic and message, then choose Send message. The store receives the submission and you get a reference number. You can attach an optional photo.';
        else {
            answer = productReply(messages, catalog);
        }
        return { reply: 'Store guide (no AI):\n' + answer, mode: 'local' };
    }
    return async (body, client) => {
        if (
            !body ||
            !Array.isArray(body.messages) ||
            body.messages.length < 1 ||
            body.messages.length > 12
        )
            throw fail('Send between 1 and 12 chat messages.');
        let size = 0;
        body.messages.forEach((m, i) => {
            if (
                !m ||
                m.role !== (i % 2 ? 'assistant' : 'user') ||
                typeof m.content !== 'string' ||
                !m.content.trim() ||
                m.content.length > 2000
            )
                throw fail('Invalid chat message. Use up to 2,000 characters.');
            size += m.content.length;
        });
        if (size > 12000 || body.messages.at(-1).role !== 'user')
            throw fail('Start a shorter conversation.');
        const now = Date.now();
        for (const [key, r] of rates) if (r.until <= now) rates.delete(key);
        const rate = rates.get(client) || { count: 0, until: now + 600000 };
        if (rate.count >= 30 || rates.size >= 5000)
            throw fail('Please wait a few minutes before sending more messages.', 429);
        rate.count++;
        rates.set(client, rate);
        if (mode === 'local' || (mode === 'auto' && now < retryAt)) return local(body.messages);
        try {
            return { ...(await remote(body, client)), mode: 'ai' };
        } catch (error) {
            if (mode === 'auto' && error.status >= 500) {
                retryAt = Date.now() + 300000;
                return local(body.messages);
            }
            throw error;
        }
    };
}

module.exports = { createStoreAssistant };
