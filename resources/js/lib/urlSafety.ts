/**
 * Validates that an external URL uses an explicit http:// or https:// scheme.
 * Blocks javascript:, data:, vbscript:, file:, and malformed relative injection vectors.
 */
export function safeExternalHref(rawUrl?: string | null): string | null {
    if (!rawUrl || typeof rawUrl !== 'string') {
        return null;
    }

    const trimmed = rawUrl.trim();
    if (trimmed === '') {
        return null;
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.href;
        }
        return null;
    } catch {
        return null;
    }
}

export function isValidHttpUrl(rawUrl?: string | null): boolean {
    return safeExternalHref(rawUrl) !== null;
}
