// OAuth-Anbieter. truegames-id fragt nur die Nutzer-ID ab (Scope openid, identify oder keiner).
// Name und E-Mail werden nie angefordert; Discord liefert den Benutzernamen mit, er wird sofort verworfen.
import { fromB64url, fromUtf8 } from '../../src/shared/crypto.js';

export const PROVIDERS = {
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  },
  microsoft: {
    label: 'Microsoft',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid',
    issuerPattern: /^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]+\/v2\.0$/,
  },
  discord: {
    label: 'Discord',
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    scope: 'identify',
    user: 'https://discord.com/api/users/@me',
  },
  github: {
    label: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: '',
    user: 'https://api.github.com/user',
  },
};

/** Anbieter mit gesetzter Client-ID und Client-Secret (Secrets GOOGLE_ID, GOOGLE_SECRET usw.). */
export function enabledProviders(env) {
  const over = env.PROVIDER_OVERRIDES ? JSON.parse(env.PROVIDER_OVERRIDES) : {};
  const out = {};
  for (const [name, p] of Object.entries(PROVIDERS)) {
    const id = env[`${name.toUpperCase()}_ID`];
    const secret = env[`${name.toUpperCase()}_SECRET`];
    if (id && secret) out[name] = { ...p, ...(over[name] || {}), name, id, secret };
  }
  return out;
}

export function authorizeUrl(p, { redirectUri, state }) {
  const u = new URL(p.authorize);
  u.searchParams.set('client_id', p.id);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  if (p.scope) u.searchParams.set('scope', p.scope);
  u.searchParams.set('state', state);
  if (p.name === 'google' || p.name === 'microsoft') u.searchParams.set('prompt', 'select_account');
  return u.toString();
}

/** Code beim Anbieter einlösen. Liefert die Nutzer-ID (sub) als Text oder wirft. */
export async function fetchSubject(p, { code, redirectUri, fetchImpl = fetch }) {
  const body = new URLSearchParams({ client_id: p.id, client_secret: p.secret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  const res = await fetchImpl(p.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body });
  if (!res.ok) throw new Error('provider_token');
  const tok = await res.json();
  if (p.user) {
    if (!tok.access_token) throw new Error('provider_token');
    const u = await fetchImpl(p.user, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/json', 'user-agent': 'truegames-id' } });
    if (!u.ok) throw new Error('provider_user');
    const { id } = await u.json();
    if (id === undefined || id === null || String(id).length > 64) throw new Error('provider_user');
    return String(id);
  }
  // OpenID Connect: id_token direkt vom Token-Endpunkt über TLS; Signaturprüfung entfällt laut OIDC Core 3.1.3.7.
  if (typeof tok.id_token !== 'string') throw new Error('provider_token');
  const claims = JSON.parse(fromUtf8(fromB64url(tok.id_token.split('.')[1] || '')));
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(p.id)) throw new Error('provider_aud');
  const issOk = p.issuers ? p.issuers.includes(claims.iss) : p.issuerPattern ? p.issuerPattern.test(claims.iss) : true;
  if (!issOk) throw new Error('provider_iss');
  if (typeof claims.exp === 'number' && claims.exp * 1000 < Date.now()) throw new Error('provider_exp');
  if (!claims.sub || String(claims.sub).length > 255) throw new Error('provider_sub');
  return String(claims.sub);
}
