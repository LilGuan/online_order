function createMissingProfileRefresh({ readCustomers, writeCustomers, getProfile, now = Date.now }) {
    let inFlight = null;
    const attempts = new Map();
    return function refresh() {
        if (inFlight) return inFlight;
        inFlight = (async () => {
            const ids = [...new Set(readCustomers().filter(customer =>
                /^U[a-f0-9]{32}$/i.test(customer.lineUserId || '') && !customer.name && !customer.displayName
                && !customer.lineBlockedAt && (!attempts.has(customer.lineUserId) || now() - attempts.get(customer.lineUserId) >= 300000)
            ).map(customer => customer.lineUserId))].slice(0, 8);
            const profiles = new Map();
            for (let offset = 0; offset < ids.length; offset += 2) {
                await Promise.all(ids.slice(offset, offset + 2).map(async userId => {
                    attempts.set(userId, now());
                    try {
                        const profile = await getProfile(userId);
                        const displayName = String(profile?.displayName || '').trim();
                        if (displayName) profiles.set(userId, displayName);
                    } catch (error) { console.warn('[LINE profile] Lookup failed:', error.response?.status || error.code || 'unknown'); }
                }));
            }
            const customers = readCustomers();
            let updated = 0;
            for (const customer of customers) {
                const displayName = profiles.get(customer.lineUserId);
                if (!displayName || customer.lineBlockedAt) continue;
                if (!customer.displayName) customer.displayName = displayName;
                if (!customer.name) customer.name = displayName;
                updated++;
            }
            if (updated) writeCustomers(customers);
            return { attempted: ids.length, updated, unavailable: ids.length - profiles.size };
        })().finally(() => { inFlight = null; });
        return inFlight;
    };
}

module.exports = { createMissingProfileRefresh };
