/**
 * Single-source Content-Security-Policy builder (AMA-08).
 * - No `https:` wildcards in `connect-src` or `img-src`.
 * - No `'unsafe-inline'` in `script-src` (all scripts are bundled ES modules; zero inline scripts in index.html).
 * - Explicitly allowlists required Firebase Auth, Google Fonts, and configured Sepolia/EVM RPC origins.
 */

export interface CspOptions {
  isProduction: boolean;
  rpcUrl?: string;
}

function extractHttpsOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildCspHeader(options: CspOptions): string {
  const connectSources = [
    "'self'",
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://*.firebaseio.com',
    'https://www.googleapis.com',
    'https://apis.google.com',
    'https://ethereum-sepolia-rpc.publicnode.com',
    'https://rpc.sepolia.org',
  ];

  const customRpcOrigin = extractHttpsOrigin(options.rpcUrl);
  if (customRpcOrigin && !connectSources.includes(customRpcOrigin)) {
    connectSources.push(customRpcOrigin);
  }

  // Dev mode uses Vite client module requests on localhost/same-origin
  if (!options.isProduction) {
    connectSources.push('ws:', 'wss:');
  }

  const scriptSrc = options.isProduction
    ? "script-src 'self' https://apis.google.com https://www.gstatic.com"
    : "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.googleusercontent.com",
    "media-src 'self' blob:",
    `connect-src ${connectSources.join(' ')}`,
    "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  if (options.isProduction) {
    directives.push("frame-ancestors 'self'");
  }

  return directives.join('; ');
}

