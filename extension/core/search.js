export function filterEntries(entries, query) {
    if (query.trim() === '')
        return entries;
    const needle = query.toLowerCase();
    return entries.filter(e => e.kind === 'text' && e.text.toLowerCase().includes(needle));
}
