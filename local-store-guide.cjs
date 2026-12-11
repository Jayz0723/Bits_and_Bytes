// Catalog-backed suggestions. This is a rules-based fallback, not a language model.
function productReply(messages, catalog) {
    const userMessages = messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content.toLowerCase());
    const latest = userMessages.at(-1);
    if (/^(hi|hello|hey|kumusta|good morning)[!. ]*$/.test(latest))
        return 'Hello! What are you shopping for, and what is your budget in pesos? For example: gaming laptop under 50k.';
    if (/^(thanks|thank you|salamat)[!. ]*$/.test(latest))
        return 'You’re welcome! You can ask for cheaper options, specifications, or another product category.';
    const categories = [
        ['laptop', /\blaptops?\b/],
        ['desktop', /\b(desktops?|pcs?|computers?)\b/],
        ['monitor', /\bmonitors?\b/],
        ['keyboard', /\bkeyboards?\b/],
        ['mouse', /\b(mouse|mice)\b/],
        ['graphics', /\b(gpus?|graphics)\b/],
    ];
    const recent = [...userMessages].reverse();
    const category = recent
        .map((text) => categories.find(([, pattern]) => pattern.test(text))?.[0])
        .find(Boolean);
    const budgets = [
        ...userMessages
            .join(' ')
            .matchAll(
                /(?:under|below|budget(?: of| is)?|up to|maximum)\s*(?:php|₱)?\s*([0-9]+(?:[,.][0-9]+)*)(k)?\b/g
            ),
    ];
    const match = budgets.at(-1);
    const budget = match ? Number(match[1].replaceAll(',', '')) * (match[2] ? 1000 : 1) : Infinity;
    const brands = [...new Set(catalog.map((p) => p.brand).filter(Boolean))];
    const brand = recent
        .map((text) => brands.find((b) => text.includes(b.toLowerCase())))
        .find(Boolean);
    const ignores = new Set(
        'a an the for to is i my me you what which please under budget php with and can of have any show recommend help choose need want looking some this that are how much below laptop laptops pc desktop cheaper cheapest specs specifications compare better options more'.split(
            ' '
        )
    );
    const terms = [
        ...new Set(
            userMessages
                .slice(-2)
                .join(' ')
                .match(/[a-z0-9]+/g) || []
        ),
    ].filter((t) => t.length > 2 && !ignores.has(t) && !/^\d+k?$/.test(t));
    let candidates = catalog.filter(
        (p) =>
            (!category || `${p.name} ${p.type}`.toLowerCase().includes(category)) &&
            (!brand || p.brand === brand) &&
            p.price <= budget
    );
    const ranked = candidates.map((p) => ({
        p,
        score: terms.reduce(
            (n, t) => n + (`${p.name} ${p.specs} ${p.brand}`.toLowerCase().includes(t) ? 1 : 0),
            0
        ),
    }));
    const relevant = ranked.filter((x) => category || brand || x.score > 0);
    const cheap = /\b(cheap|cheaper|cheapest|affordable)\b/.test(latest);
    relevant.sort((a, b) =>
        cheap ? a.p.price - b.p.price : b.score - a.score || a.p.price - b.p.price
    );
    if (!relevant.length)
        return Number.isFinite(budget) || category || brand
            ? 'I found no catalog matches for those filters' +
                  (Number.isFinite(budget) ? ' within ₱' + budget.toLocaleString('en-PH') : '') +
                  '. Try a higher budget or name another category or brand. I won’t invent an available product.'
            : 'Tell me the product category, budget and intended use. Try “laptops under 50k”, then “cheaper options” or “specifications”. For account, delivery or warranty help, ask directly or send the Contact form.';
    const detailed = /\b(specs|specifications|compare|difference|details)\b/.test(latest);
    return (
        'Catalog matches (store-listed PHP prices; confirm the exact configuration and availability):\n' +
        relevant
            .slice(0, 3)
            .map(
                ({ p }) =>
                    p.name +
                    ' — ₱' +
                    p.price.toLocaleString('en-PH') +
                    (detailed
                        ? '\n' + (p.specs || 'Specifications not recorded for this model.')
                        : '')
            )
            .join('\n\n') +
        '\nOpen Shop and search the model name for color options and details. ' +
        (detailed
            ? 'These are catalog specifications, not measured performance results.'
            : 'Ask for specifications or cheaper options.')
    );
}

module.exports = { productReply };
